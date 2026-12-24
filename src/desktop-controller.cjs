"use strict";
const {
  Tray,
  clipboard,
  shell,
  nativeImage,
  BrowserWindow,
  ipcMain,
  screen,
  app,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const { pathToFileURL } = require("node:url");
const { projectDesktop } = require("./desktop-state.cjs");
const { openDesktop } = require("./resume.cjs");
const { rootFor } = require("./discovery.cjs");
const channel = "jp.logicraft.aiworkhub.local:desktop";
const page = pathToFileURL(path.join(__dirname, "desktop.html")).href;

// Monochrome stacked layers, rendered by macOS as a template.
function trayImage(unread) {
  const size = 36,
    pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = Math.abs(x - 17.5);
      const distance = Math.min(
        Math.abs(Math.abs(y - 10) - 7 + dx / 2),
        Math.abs(y - 24 + dx / 2),
        Math.abs(y - 31 + dx / 2),
      );
      if (dx <= 15)
        pixels[(y * size + x) * 4 + 3] = Math.round(
          255 * Math.min(1, Math.max(0, 2.15 - distance)),
        );
    }
  if (unread) {
    // Electron bitmap pixels are premultiplied BGRA on macOS.
    for (let i = 0; i < pixels.length; i += 4) {
      const a = pixels[i + 3] / 255;
      pixels[i] = Math.round(255 * a);
      pixels[i + 1] = Math.round(133 * a);
      pixels[i + 2] = Math.round(24 * a);
    }
  }
  const img = nativeImage.createFromBitmap(pixels, {
    width: size,
    height: size,
    scaleFactor: 2,
  });
  img.setTemplateImage(!unread);
  return img;
}
function createDesktop({ dir, db, show, showSession, changed }) {
  const file = path.join(dir, "desktop.json");
  let prefs = {},
    timer,
    disposed = false;
  const windows = new Map();
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    prefs = {
      mini: saved.mini === true,
      pin: typeof saved.pin === "string" ? saved.pin : null,
    };
    if (Object.hasOwn(saved, "baseline")) save({});
  } catch (error) {
    if (error.code !== "ENOENT")
      console.warn("常駐表示の設定を読み込めませんでした");
  }
  function save(patch) {
    const next = { ...prefs, ...patch };
    const tmp = file + "." + randomUUID();
    try {
      fs.writeFileSync(tmp, JSON.stringify(next), { mode: 0o600, flag: "wx" });
      fs.renameSync(tmp, file);
      prefs = next;
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
  const read = () => projectDesktop(db.snapshot(), rootFor(dir), prefs);
  let panelHeight = 540;
  function position(w, kind, anchor) {
    const mini = kind === "mini";
    const area = (
      anchor?.width
        ? screen.getDisplayMatching(anchor)
        : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    ).workArea;
    const width = Math.min(area.width, mini ? 356 : 380),
      height = Math.min(area.height, mini ? 108 : panelHeight);
    const x =
      mini || !anchor?.width
        ? area.x + area.width - width - 16
        : Math.round(anchor.x + (anchor.width - width) / 2);
    w.setBounds({
      x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
      y:
        area.y +
        Math.max(
          0,
          Math.min(area.height - height, mini ? area.height - height - 24 : 4),
        ),
      width,
      height,
    });
  }
  function windowFor(kind, anchor) {
    if (windows.has(kind)) return windows.get(kind);
    const w = new BrowserWindow({
      frame: false,
      show: false,
      alwaysOnTop: true,
      resizable: false,
      fullscreenable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        preload: path.join(__dirname, "desktop-preload.cjs"),
      },
    });
    windows.set(kind, w);
    position(w, kind, anchor);
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("will-navigate", (e) => e.preventDefault());
    w.on("closed", () => windows.delete(kind));
    w.on("close", (e) => {
      if (disposed) return;
      e.preventDefault();
      if (kind === "mini") {
        try {
          save({ mini: false });
          schedule();
        } catch {
          return;
        }
      }
      w.hide();
    });
    if (kind === "panel") w.on("blur", () => w.hide());
    w.loadURL(page + "#" + kind);
    return w;
  }
  function syncMini() {
    if (!prefs.mini) {
      windows.get("mini")?.hide();
      return;
    }
    const mini = windowFor("mini");
    if (!mini.isVisible()) mini.showInactive();
  }
  function toggle(anchor) {
    const w = windowFor("panel", anchor);
    if (w.isVisible()) return w.hide();
    position(w, "panel", anchor);
    w.webContents.send(channel + ":changed");
    w.show();
    w.focus();
  }
  const normalImage = trayImage(false),
    unreadImage = trayImage(true);
  const tray = new Tray(normalImage);
  let highlighted = false;
  tray.on("click", (_e, bounds) => toggle(bounds));
  tray.on("right-click", (_e, bounds) => toggle(bounds));
  function update() {
    if (disposed) return;
    try {
      const { state, title } = read();
      panelHeight = state.unread >= 3 ? 740 : 540;
      // Grow in place for incoming replies. Shrink only on the next open.
      const panel = windows.get("panel");
      if (panel?.isVisible()) {
        const bounds = panel.getBounds();
        const area = screen.getDisplayMatching(bounds).workArea;
        const height = Math.min(panelHeight, area.y + area.height - bounds.y);
        if (height > bounds.height) panel.setBounds({ ...bounds, height });
      }
      if (prefs.pin && !state.pin) save({ pin: null });
      if (highlighted !== Boolean(state.unread)) {
        tray.setImage(state.unread ? unreadImage : normalImage);
        highlighted = Boolean(state.unread);
      }
      tray.setTitle(title, { fontType: "monospacedDigit" });
      tray.setToolTip("AI Work Hub　" + (title || "未読なし"));
      syncMini();
    } catch {
      tray.setTitle("!");
      tray.setToolTip("AI Work Hub の更新に失敗しました");
    }
    for (const w of windows.values())
      if (w.isVisible()) w.webContents.send(channel + ":changed");
  }
  function schedule() {
    if (disposed || timer) return;
    timer = setTimeout(() => {
      timer = null;
      update();
    }, 80);
  }
  ipcMain.handle(channel, (e, op, args = {}) => {
    const kind = [...windows].find(([, w]) => w.webContents === e.sender)?.[0];
    if (
      !kind ||
      e.senderFrame !== e.sender.mainFrame ||
      e.senderFrame.url !== page + "#" + kind
    )
      throw Error("拒否");
    if (op === "fold") {
      const { folded, height = 108 } = args;
      if (
        kind !== "mini" ||
        typeof folded !== "boolean" ||
        !Number.isSafeInteger(height) ||
        height < 1
      )
        throw Error("拒否");
      resizeMini(folded ? 40 : Math.max(80, height));
      return;
    }
    const snapshot = db.snapshot();
    const config = rootFor(dir);
    const { state } = projectDesktop(snapshot, config, prefs);
    if (
      kind === "mini" &&
      ![
        "state",
        "pin",
        "mini",
        "show",
        "taskStatus",
        "copyTitle",
        "openWorkSession",
        "openDesktop",
      ].includes(op)
    )
      throw Error("拒否");
    switch (op) {
      case "openDesktop":
        if (
          !state.choices.some((item) => item.sessionId === args.id) &&
          !(kind === "panel" && state.rows.some((row) => row.id === args.id))
        )
          throw Error("対象外です");
        return openDesktop(snapshot, config, args, shell);
      case "copyTitle": {
        const { text } = args;
        if (
          typeof text !== "string" ||
          !text ||
          !(
            state.choices.some((item) => item.sessionTitle === text) ||
            (kind === "panel" && state.rows.some((row) => row.title === text))
          )
        )
          throw Error("対象外です");
        clipboard.writeText(text);
        return;
      }
      case "state":
        break;
      case "taskStatus": {
        const { key, revision, status } = args;
        if (kind !== "mini" || !["todo", "doing", "done"].includes(status))
          throw Error("拒否");
        const task = state.choices.find(
          (c) => c.key === key && c.key.startsWith("task:"),
        );
        if (!task || task.revision !== revision)
          throw Error("更新されています");
        db.action("task", {
          id: key.slice(5),
          expectedRevision: revision,
          status,
        });
        changed();
        break;
      }
      case "pin":
        if (args.key !== null && !state.choices.some((c) => c.key === args.key))
          throw Error("対象がありません");
        save({ pin: args.key });
        break;
      case "mini":
        if (typeof args.enabled !== "boolean") throw Error("設定が無効です");
        save({ mini: args.enabled });
        syncMini();
        break;
      case "openWorkSession": {
        if (kind !== "mini") throw Error("拒否");
        const work = state.choices.find((item) => item.key === args.key);
        if (!work?.sessionId || work.sessionId !== args.id)
          throw Error("対象外です");
        const session = snapshot.sessions.find((s) => s.id === work.sessionId);
        showSession({
          id: session.id,
          statusRevision: session.statusRevision,
          view: "all",
        });
        break;
      }
      case "openSession":
      case "markRead": {
        const row = state.rows.find(
          (r) => r.id === args.id && r.kind === "unread",
        );
        if (!row || row.statusRevision !== args.statusRevision)
          throw Error("更新されています");

        if (op === "openSession") {
          windows.get("panel")?.hide();
          showSession({ id: row.id, statusRevision: row.statusRevision });
          break;
        }
        db.action("markRead", {
          id: row.id,
          statusRevision: row.statusRevision,
        });
        changed();
        break;
      }
      case "show":
        windows.get("panel")?.hide();
        show();
        break;
      case "close":
        windows.get("panel")?.hide();
        break;
      case "quit":
        setImmediate(() => app.quit());
        break;
      default:
        throw Error("拒否");
    }
    if (op !== "state") schedule();
    return op === "state" ? state : read().state;
  });
  let miniHeight = 108;
  function resizeMini(requested) {
    miniHeight = requested;
    const w = windows.get("mini");
    const b = w.getBounds();
    const area = screen.getDisplayMatching(b).workArea;
    const height = Math.min(requested, 480, area.height);
    // Keep the nearest edge stationary, including on a secondary display.
    const bottom = area.y + area.height;
    const y =
      b.y - area.y > bottom - b.y - b.height ? b.y + b.height - height : b.y;
    const top = Math.max(area.y, Math.min(y, bottom - height));
    if (height !== b.height || top !== b.y)
      w.setBounds({ ...b, height, y: top });
  }
  function fit() {
    const w = windows.get("mini");
    if (
      w &&
      !screen.getAllDisplays().some(({ workArea: a }) => {
        const b = w.getBounds();
        return (
          b.x >= a.x &&
          b.y >= a.y &&
          b.x + b.width <= a.x + a.width &&
          b.y + b.height <= a.y + a.height
        );
      })
    )
      position(w, "mini");
    if (w) resizeMini(miniHeight);
  }
  screen.on("display-removed", fit);
  screen.on("display-metrics-changed", fit);
  update();
  return {
    schedule,
    toggle: () => toggle(tray.getBounds()),
    dispose() {
      disposed = true;
      clearTimeout(timer);
      ipcMain.removeHandler(channel);
      screen.off("display-removed", fit);
      screen.off("display-metrics-changed", fit);
      tray.destroy();
      for (const w of windows.values()) w.destroy();
    },
  };
}
module.exports = { createDesktop };
