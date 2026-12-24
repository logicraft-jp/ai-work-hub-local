const {
  app,
  BrowserWindow,
  Notification,
  ipcMain,
  clipboard,
  dialog,
  shell,

  session,
  powerMonitor,
} = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  dir = require("./paths.cjs");
const { pathToFileURL } = require("node:url");
const invitations = require("./invite.cjs"),
  skills = require("./skill-install.cjs");
const resume = require("./resume.cjs");
const discovery = require("./discovery.cjs");
const entry = pathToFileURL(path.join(__dirname, "index.html")).href;
const channel = "jp.logicraft.aiworkhub.local:";
process.umask(0o077);
app.setName("AI Work Hub Local");
app.setPath("userData", path.join(dir, "window"));
app.commandLine.appendSwitch("disable-background-networking");
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let db,
    desktop,
    notifications,
    notificationTimer,
    diagnostics,
    inbox,
    projectFinder,
    win,
    scanning = false,
    watcher,
    last = new Map(),
    pending = new Set(),
    full = false,
    requested = false,
    timer,
    queued = false,
    generation = 0;
  function show() {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      return;
    }
    win = new BrowserWindow({
      width: 1280,
      height: 800,
      minWidth: 480,
      minHeight: 550,
      titleBarStyle: "hiddenInset",
      trafficLightPosition: { x: 16, y: 15 },
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        preload: path.join(__dirname, "preload.cjs"),
      },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.on("closed", () => {
      projectFinder.cancel();
      win = null;
    });
    win.on("focus", () => {
      const s = diagnostics.state();
      if (!s.busy && Date.now() - Date.parse(s.checkedAt) > 1500)
        void diagnostics.run();
    });
    win.loadURL(entry);
  }
  function showSession(target) {
    show();
    const contents = win.webContents;
    const deliver = () => contents.send(channel + "session", target);
    if (contents.isLoadingMainFrame())
      contents.once("did-finish-load", deliver);
    else deliver();
  }
  function changed() {
    desktop?.schedule();
    win?.webContents.send(channel + "changed");
  }
  async function scan(manual = false, eventOnly = false) {
    full ||= !eventOnly;
    requested ||= manual;
    if (process.env.AWH_LOCAL_NO_SCAN === "1") return;
    if (scanning) {
      queued = true;
      return;
    }
    manual = requested;
    requested = false;
    const dirty = full ? null : pending;
    full = false;
    pending = new Set();
    scanning = true;
    changed();
    const epoch = generation;
    try {
      const snapshot = db.snapshot(),
        root = discovery.rootFor(dir);
      if (root) {
        // Refresh existing records only on startup, wake and explicit rescan.
        // Hook notifications keep using the lightweight per-folder lookup.
        if (!dirty && root.mode === "registered" && snapshot.sessions.length) {
          const { signal } = historyController;
          try {
            await require("./history-sync.cjs").syncHistory(dir, db, {
              metadataOnly: true,
              signal,
            });
          } catch (error) {
            if (signal.aborted) return;
            console.warn("セッションの種別とタイトルを再取得できませんでした");
          }
          if (epoch !== generation) return;
          changed();
        }
        const { plan, matched } = require("./observed.cjs");
        for (const t of plan(snapshot, dirty, manual)) {
          if (epoch !== generation) return;
          const input = { provider: t.provider, path: t.path };
          try {
            if (
              !discovery.includesFolder(
                root,
                t.path,
                snapshot.projects,
                snapshot.excludedPaths,
              ) ||
              fs.realpathSync(t.path) !== t.path
            )
              continue;
            const rows = await require("./collect.cjs").list(
              t.provider,
              t.path,
            );
            if (epoch === generation)
              db.action("inventory", { ...input, items: matched(t, rows) });
          } catch {
            try {
              if (epoch === generation)
                db.action("inventory", { ...input, items: [], error: true });
            } catch {}
          }
        }
        return;
      }
      for (const project of snapshot.projects) {
        if (!project.path) continue;
        await Promise.all(
          ["codex", "claude"].map(async (provider) => {
            const input = { provider, path: project.path };
            try {
              const items = await require("./collect.cjs").list(
                provider,
                project.path,
              );
              if (epoch === generation)
                db.action("inventory", { ...input, items });
            } catch {
              if (epoch === generation)
                db.action("inventory", { ...input, items: [], error: true });
            }
          }),
        );
      }
    } catch {
      dialog.showErrorBox(
        "一覧照合",
        "保存先の空き容量と権限を確認してください。",
      );
    } finally {
      scanning = false;
      changed();
      if (queued) {
        queued = false;
        setImmediate(() => scan(false, true));
      }
    }
  }
  let previousStamp;
  function monitor() {
    try {
      const stamp = fs.statSync(db.filename, { bigint: true }).mtimeNs;
      if (stamp === previousStamp) return;
      previousStamp = stamp;
      const sessions = db.snapshot().sessions;
      const next = new Map();
      for (const s of sessions) {
        next.set(s.id, s.lastObservedAt);
        if (s.lastObservedAt && last.get(s.id) !== s.lastObservedAt)
          pending.add(require("./observed.cjs").key(s));
      }
      last = next;
      if (pending.size && process.env.AWH_LOCAL_NO_SCAN !== "1") {
        clearTimeout(timer);
        timer = setTimeout(() => scan(false, true), 800);
      }
      changed();
    } catch {
      changed();
    }
  }
  let historyController = new AbortController(),
    historyQueue = Promise.resolve(),
    historyStatus = null,
    jobs = 0;
  function cancelHistory() {
    historyController.abort();
    historyController = new AbortController();
    historyStatus = null;
    jobs = 0;
  }
  function backfill(ids, days = 0) {
    if (ids?.length === 0 || discovery.rootFor(dir)?.mode !== "registered")
      return;
    const { signal } = historyController;
    jobs++;
    changed();
    historyQueue = historyQueue.then(async () => {
      if (signal.aborted) return;
      try {
        const result = await require("./history-sync.cjs").syncHistory(
          dir,
          db,
          { ids, days, signal },
        );
        if (!signal.aborted) historyStatus = { ids, days, ...result };
      } catch {
        if (!signal.aborted) historyStatus = { ids, days, error: true };
      } finally {
        if (!signal.aborted) {
          jobs--;
          changed();
        }
      }
    });
  }
  function promptSource(id) {
    const config = discovery.rootFor(dir);
    if (config?.mode !== "registered") return null;
    const source = db.promptSource(id);
    return source && !config.paused.includes(source.sourceProjectId)
      ? source
      : null;
  }
  async function request(op, a) {
    switch (op) {
      case "notificationStatus":
      case "requestNotifications": {
        try {
          const permission = require("./notification-permission.node");
          return await (op === "notificationStatus"
            ? permission.status()
            : permission.request());
        } catch {
          return "unknown";
        }
      }
      case "openNotificationSettings":
        try {
          await shell.openExternal(
            "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=jp.logicraft.aiworkhub.local",
          );
          return true;
        } catch {
          return false;
        }
      case "lastPrompt": {
        if (typeof a?.id !== "string" || !a.id || Object.keys(a).length !== 1)
          throw Error("INVALID_SESSION");
        const epoch = generation;
        try {
          const source = promptSource(a.id);
          if (!source) return null;
          const text =
            source.provider === "codex"
              ? await require("./collect.cjs").codexLastPrompt(source)
              : await require("./claude-prompt.cjs").claudeLastPrompt(source);
          if (epoch !== generation || !text) return null;
          const current = promptSource(a.id);
          return current &&
            current.provider === source.provider &&
            current.nativeId === source.nativeId &&
            current.folder === source.folder &&
            current.sourceProjectId === source.sourceProjectId
            ? text
            : null;
        } catch {
          return null;
        }
      }
      case "desktopPanel":
        return desktop.toggle();
      case "state": {
        const snap = db.snapshot();
        const discoveryRoot = discovery.rootFor(dir);
        const active = resume.activeProjects(snap, discoveryRoot);
        for (const s of snap.sessions)
          s.desktopProvider = active.has(s.sourceProjectId ?? s.projectId)
            ? resume.desktopProvider(s)
            : null;
        return {
          ...snap,
          invite: inbox.first(snap.projects),
          invitesEnabled: invitations.enabled(dir),
          skills: {
            codex: skills.status("codex"),
            claude: skills.status("claude"),
          },
          setup: diagnostics.state(),
          discoveryRoot,
          dir,
          scanning,
          historyStatus,
          historyBusy: jobs > 0,
          login: app.isPackaged && app.getLoginItemSettings().openAtLogin,
          packaged: app.isPackaged,
        };
      }
      case "installSkill":
        if (!app.isPackaged || !["codex", "claude"].includes(a.provider))
          throw Error();
        return skills.install(a.provider);
      case "toggleInvites":
        if (typeof a.enabled !== "boolean") throw Error();
        invitations.setEnabled(dir, a.enabled);
        if (!a.enabled) inbox.clear();
        changed();
        return;
      case "backfill":
        if (
          jobs ||
          ![0, 7, 30, 90].includes(a.days) ||
          (a.id !== null && !db.snapshot().projects.some((p) => p.id === a.id))
        )
          throw Error();
        backfill(a.id === null ? null : [a.id], a.days);
        return;
      case "decideInvite": {
        const root = await inbox.decide(a.id, a.choice);
        if (root) {
          backfill(
            db
              .snapshot()
              .projects.filter((p) => p.path === root)
              .map((p) => p.id),
          );
          void diagnostics.run();
        }
        return;
      }
      case "searchProjects":
        return projectFinder.search(a);
      case "cancelSearch":
        projectFinder.cancel();
        return;
      case "hideProjects":
        return projectFinder.hide(a.ids);
      case "resetHidden":
        projectFinder.reset();
        return;
      case "registerProjects": {
        const result = projectFinder.register(a);
        void diagnostics.run();
        changed();
        return result;
      }
      case "diagnose":
        await diagnostics.run();
        return;
      case "finish":
        diagnostics.finish();
        return;
      case "openCodex":
        if (await shell.openPath("/Applications/ChatGPT.app")) throw Error();
        return;
      case "showConfig": {
        const { file } = diagnostics.context(a.provider);
        if (!fs.existsSync(file)) throw Error();
        shell.showItemInFolder(file);
        return;
      }
      case "install": {
        if (!app.isPackaged) throw Error();
        return diagnostics.install(a.provider, async (p, file) => {
          const result = await dialog.showMessageBox(win, {
            type: "question",
            buttons: ["キャンセル", "連携を設定"],
            defaultId: 1,
            cancelId: 0,
            message:
              (p === "codex" ? "Codex" : "Claude Code") + " と連携しますか？",
            detail:
              "開始・入力・応答完了・終了の通知をユーザー設定に追加します。登録したフォルダのセッション情報だけをこの Mac に記録し、会話本文は保存しません。既存の設定はバックアップします。\n\n" +
              file,
          });
          return result.response === 1;
        });
      }
      case "unlinkProject": {
        const project = db.snapshot().projects.find((p) => p.id === a.id);
        if (!project) throw Error("PROJECT_NOT_FOUND");
        const choice = await dialog.showMessageBox(win, {
          type: "warning",
          buttons: ["キャンセル", "連携解除"],
          defaultId: 0,
          cancelId: 0,
          message: `「${project.name}」の連携を解除しますか？`,
          detail: [
            project.path,
            "このフォルダから収集したセッション（移動済みのものを含む）、メモ、関連タスク、履歴をアプリのデータベースから削除します。この操作は取り消せません。",
            "他のプロジェクトから移したセッションは元の所属に戻ります。",
            "プロジェクトフォルダ内のファイルや AI 側の履歴、既存のバックアップは変更しません。",
          ].join("\n\n"),
        });
        if (choice.response !== 1) return { unlinked: false };
        const result = db.action("unlinkProject", { id: project.id });
        generation++;
        cancelHistory();
        projectFinder.cancel();
        void diagnostics.run();
        changed();
        return result;
      }
      case "toggleProject": {
        const lock = path.join(dir, ".skill-settings.lock");
        fs.mkdirSync(lock, { mode: 0o700 });
        try {
          const config = discovery.rootFor(dir);
          if (
            config?.mode !== "registered" ||
            !db.snapshot().projects.some((p) => p.id === a.id)
          )
            throw Error();
          config.paused = config.paused.includes(a.id)
            ? config.paused.filter((id) => id !== a.id)
            : [...config.paused, a.id];
          discovery.save(dir, config);
        } finally {
          fs.rmdirSync(lock);
        }
        generation++;
        void diagnostics.run();
        changed();
        return;
      }
      case "scan":
        void scan(true);
        return;
      case "login":
        if (app.isPackaged)
          app.setLoginItemSettings({ openAtLogin: !!a.enabled });
        return;
      case "reveal":
        await shell.openPath(dir);
        return;
      case "folder": {
        const pick = await dialog.showOpenDialog(win, {
          properties: ["openDirectory", "multiSelections"],
          message:
            "新規プロジェクトは過去のセッションも取得します。会話本文は保存しません。",
        });
        if (pick.canceled) return;
        const known = new Set(db.snapshot().projects.map((p) => p.id));
        const added = db.action("folders", { paths: pick.filePaths });
        backfill(added.map((p) => p.id).filter((id) => !known.has(id)));
        void diagnostics.run();
        if (!discovery.rootFor(dir)) void scan();
        return true;
      }
      case "restore": {
        const pick = await dialog.showOpenDialog(win, {
          defaultPath: path.join(dir, "backups"),
          properties: ["openFile"],
        });
        if (pick.canceled) return;
        if (
          (
            await dialog.showMessageBox(win, {
              type: "warning",
              message:
                "収集を停止済みですか？ 現在のデータを選んだバックアップで置き換えます。",
              buttons: ["キャンセル", "復元する"],
              cancelId: 0,
              defaultId: 0,
            })
          ).response !== 1
        )
          return;
        generation++;
        cancelHistory();
        projectFinder.cancel();
        inbox.clear();
        db.action("restore", { path: pick.filePaths[0] });
        notifications.reset();
        void diagnostics.run();
        return true;
      }
      case "check": {
        const reports = [];
        for (const project of db.snapshot().projects) {
          for (const provider of ["codex", "claude"]) {
            const files =
              provider === "codex"
                ? [".codex/hooks.json"]
                : [".claude/settings.json", ".claude/settings.local.json"];
            const paths = files.map((file) => path.join(project.path, file));
            if (discovery.rootFor(dir))
              paths.unshift(
                path.join(
                  require("node:os").homedir(),
                  provider === "codex"
                    ? ".codex/hooks.json"
                    : ".claude/settings.json",
                ),
              );
            const summary = require("./check-hooks.cjs").inspect(paths);
            reports.push({ provider, name: project.name, ...summary });
          }
        }
        return reports;
      }
      case "openDesktop":
        return resume.openDesktop(
          db.snapshot(),
          discovery.rootFor(dir),
          a,
          shell,
        );
      case "open":
        return resume.openConversation(
          db.snapshot().sessions.find((s) => s.id === a.id),
          dir,
          shell,
        );
      case "copyTitle": {
        const label = require("./session-label.js");
        const { sessions, tasks } = db.snapshot();
        if (
          typeof a.text !== "string" ||
          !a.text ||
          !(
            tasks.some((t) => t.title === a.text) ||
            sessions.some((s) => label(s) === a.text)
          )
        )
          throw Error();
        clipboard.writeText(a.text);
        return;
      }
      case "undoMove":
      case "copyNext": {
        const snap = db.snapshot();
        const item = a.completed
          ? snap.completedNext.find((x) => x.id === a.itemId)
          : snap.sessions
              .find((s) => s.id === a.id)
              ?.nextItems.find((x) => x.id === a.itemId);
        if (!item) throw Error();
        clipboard.writeText(item.text);
        return;
      }
      case "addNext":
      case "editNext":
      case "deleteNext":
      case "completeNext":
      case "reopenNext":
      case "note":
      case "task":
      case "linkTasks":
      case "deleteTask":
      case "reorderTasks":
      case "move":
      case "renameSession":
      case "markRead":
      case "markUnread":
      case "review":
      case "backup":
        return db.action(op, a);
      default:
        throw Error();
    }
  }
  app
    .whenReady()
    .then(() => {
      session.defaultSession.setPermissionRequestHandler((w, p, done) =>
        done(false),
      );
      session.defaultSession.webRequest.onBeforeRequest((details, done) =>
        done({ cancel: !details.url.startsWith("file://") }),
      );
      db = require("./store.cjs").openStore(dir);
      notifications =
        require("./status-notifications.cjs").createStatusNotifications({
          db,
          dir,
          Notification,
          showSession,
        });
      notificationTimer = setInterval(() => {
        try {
          notifications.poll();
        } catch {}
      }, 500);
      inbox = invitations.inbox(dir, db, changed);
      projectFinder = require("./project-search.cjs").projectSearch(dir, db);
      diagnostics = require("./setup.cjs").setup(dir, db, changed);
      ipcMain.handle(channel + "request", async (e, op, args) => {
        if (
          e.sender !== win?.webContents ||
          e.senderFrame !== win.webContents.mainFrame ||
          e.senderFrame.url !== entry
        )
          throw Error("拒否");
        try {
          return { ok: true, value: await request(op, args) };
        } catch {
          return { ok: false };
        }
      });
      show();
      desktop = require("./desktop-controller.cjs").createDesktop({
        dir,
        db,
        show,
        showSession,
        changed,
      });
      void diagnostics.run();
      watcher = fs.watch(dir, (_event, file) => {
        if (!file || file === "hub.sqlite") monitor();
        if (file === "discovery.json") {
          generation++;
          void diagnostics.run();
          changed();
        }
      });
      watcher.on("error", () =>
        dialog.showErrorBox(
          "変更通知が停止しました",
          "再起動するか、連携状況から手動で照合してください。",
        ),
      );
      monitor();
      void scan();
      powerMonitor.on("resume", () => {
        void diagnostics.run();
        monitor();
        void scan();
      });
      app.on("activate", show);
      app.on("second-instance", show);
    })
    .catch(() => {
      dialog.showErrorBox(
        "起動できません",
        "AI Work Hub Local の保存先と SQLite の状態を確認してください。",
      );
      app.quit();
    });
  app.on("window-all-closed", () => {});
  app.on("before-quit", () => desktop?.dispose());
  app.on("will-quit", () => {
    generation++;
    cancelHistory();
    inbox?.close();
    projectFinder?.cancel();
    watcher?.close();
    clearTimeout(timer);
    clearInterval(notificationTimer);
    notifications?.dispose();
    db?.close();
  });
}
