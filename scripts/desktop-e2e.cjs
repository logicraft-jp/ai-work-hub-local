"use strict";
const { _electron } = require("playwright");
const { expect } = require("@playwright/test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-desktop-");
const dir = path.join(root, "data");
const cwd = path.join(root, "project");
fs.mkdirSync(cwd);
const env = {
  ...process.env,
  AWH_LOCAL_DIR: dir,
  AWH_LOCAL_NO_SCAN: "1",
  AWH_CODEX_HOME: root + "/codex-home",
  AWH_CLAUDE_CONFIG_DIR: root + "/claude-config",
};
const executablePath = path.resolve(
  process.env.AWH_APP || "dist/AI Work Hub Local.app",
  "Contents/MacOS/AI Work Hub Local",
);
const db = require("../src/store.cjs").openStore(dir);
const discovery = require("../src/discovery.cjs");
db.action("folder", { name: "見本プロジェクト", path: cwd });
discovery.save(dir, { mode: "registered", paused: [] });
db.action("inventory", {
  provider: "claude",
  path: cwd,
  items: [{ id: "desktop-one", title: "送料を確認する" }],
});
let seq = 0;
function event(kind, turn = "turn-1") {
  db.ingest("claude", {
    cwd,
    session_id: "desktop-one",
    turn_id: turn,
    hook_event_name: kind,
    observation_id: "desktop-" + ++seq,
    timestamp: new Date(Date.now() + seq * 10).toISOString(),
  });
}
const session = () => db.snapshot().sessions[0];
db.action("addNext", {
  id: session().id,
  expectedRevision: session().noteRevision,
  text: "離島の送料を確認する",
});
db.action("task", {
  title: "注文メールの件名を直す",
  status: "doing",
  projectId: db.snapshot().projects[0].id,
});
async function run() {
  let app;
  const errors = [];
  const launch = async () => {
    app = await _electron.launch({ executablePath, env });
    await expect
      .poll(() => app.windows().some((p) => p.url().endsWith("index.html")), {
        timeout: 30000,
      })
      .toBe(true);
    const main = app.windows().find((p) => p.url().endsWith("index.html"));
    await main.locator("#desktopPanel").waitFor();
    // Capture the live Tray without adding a test-only IPC to the packaged app.
    await app.evaluate(({ Tray }) => {
      const bounds = Tray.prototype.getBounds;
      Tray.prototype.getBounds = function (...args) {
        globalThis.desktopTestTray = this;
        const setImage = this.setImage;
        this.setImage = function (image) {
          const pixels = image.toBitmap();
          let blue = false;
          for (let i = 0; i < pixels.length; i += 4) {
            if (pixels[i + 3] > 200 && pixels[i] > pixels[i + 2] + 100)
              blue = true;
          }
          globalThis.desktopTestIcon = {
            template: image.isTemplateImage(),
            blue,
          };
          return setImage.call(this, image);
        };
        Tray.prototype.getBounds = bounds;
        return bounds.apply(this, args);
      };
    });
    await main.locator("#desktopPanel").click();
    let panel;
    await expect
      .poll(async () => {
        panel = app.windows().find((p) => p.url().endsWith("#panel"));
        return !!panel;
      })
      .toBe(true);
    await panel.waitForLoadState("domcontentloaded");
    panel.on("pageerror", (e) => errors.push(e.message));
    return { main, panel };
  };
  const state = (panel) => panel.evaluate(() => window.desktop.call("state"));
  const call = (panel, op, args = {}) =>
    panel.evaluate(({ op, args }) => window.desktop.call(op, args), {
      op,
      args,
    });
  try {
    console.log(root);
    let { main, panel } = await launch();
    await expect(panel.locator("[data-op=running]")).toHaveCount(0);
    event("UserPromptSubmit");
    await expect.poll(async () => (await state(panel)).running).toBe(1);
    event("Stop");
    await expect
      .poll(async () =>
        (await state(panel)).rows.some(
          (r) => r.status === "observed" && r.kind === "unread",
        ),
      )
      .toBe(true);
    await expect
      .poll(() => app.evaluate(() => globalThis.desktopTestTray.getTitle()))
      .toBe("未読 1");
    assert.deepEqual(await app.evaluate(() => globalThis.desktopTestIcon), {
      template: false,
      blue: true,
    });
    const before = await state(panel);
    const reply = before.rows.find((r) => r.kind === "unread");
    assert.ok(reply);
    assert.ok(reply.next);
    await panel.locator("[data-op=pin]").click({ timeout: 8000 });
    await panel.locator("[data-op=toggleMini]").click({ timeout: 8000 });
    await expect
      .poll(() => app.windows().some((p) => p.url().endsWith("#mini")))
      .toBe(true);
    assert.equal((await state(panel)).focus.title, "離島の送料を確認する");
    await panel.screenshot({ path: path.join(root, "reply.png") });
    assert.equal(session().attention, true);
    event("UserPromptSubmit", "turn-2");
    event("Stop", "turn-2");
    await expect
      .poll(
        async () =>
          (await state(panel)).rows.find((r) => r.id === reply.id)
            .statusRevision,
      )
      .not.toBe(reply.statusRevision);
    await assert.rejects(
      call(panel, "markRead", {
        id: reply.id,
        statusRevision: reply.statusRevision,
      }),
      /更新されています/,
    );
    assert.equal(
      session().attention,
      true,
      "newer reply must remain unreviewed",
    );
    const current = (await state(panel)).rows.find((r) => r.kind === "unread");
    await call(panel, "markRead", {
      id: current.id,
      statusRevision: current.statusRevision,
    });
    assert.equal(
      session().attention,
      true,
      "reading must preserve unreviewed results",
    );
    assert.equal(session().unread, false);
    await expect
      .poll(() => app.evaluate(() => globalThis.desktopTestTray.getTitle()))
      .toBe("");
    assert.deepEqual(await app.evaluate(() => globalThis.desktopTestIcon), {
      template: true,
      blue: false,
    });
    db.action("markUnread", { id: current.id });
    await expect
      .poll(async () =>
        (await state(panel)).rows.some(
          (r) => r.id === current.id && r.kind === "unread",
        ),
      )
      .toBe(true);
    await expect
      .poll(() => app.evaluate(() => globalThis.desktopTestTray.getTitle()))
      .toBe("未読 1");
    await panel.locator("[data-op=markRead]").click({ timeout: 8000 });
    await expect.poll(() => session().unread).toBe(false);
    assert.equal(session().attention, true);
    const rejected = await main.evaluate(async () => {
      try {
        await window.hub.call("pin", { key: "arbitrary" });
        return false;
      } catch {
        return true;
      }
    });
    // Main IPC wraps failures, so a false result is checked below as well.
    if (!rejected)
      assert.equal(
        await main.evaluate(
          async () => (await window.hub.call("pin", { key: "arbitrary" })).ok,
        ),
        false,
      );
    await panel.screenshot({ path: path.join(root, "panel.png") });
    const mini = app.windows().find((p) => p.url().endsWith("#mini"));
    await mini.screenshot({ path: path.join(root, "mini.png") });

    await expect(mini.locator(".title").first()).toHaveText(
      "離島の送料を確認する",
    );
    await assert.rejects(
      call(mini, "markRead", {
        id: reply.id,
        statusRevision: reply.statusRevision,
      }),
      /拒否/,
    );
    await mini.locator("[data-op=fold]").click({ timeout: 4000 });
    await expect(mini.getByRole("button", { name: "展開" })).toBeVisible();
    await mini.screenshot({ path: path.join(root, "fold.png") });
    await mini.locator("[data-op=fold]").click({ timeout: 4000 });
    await expect(mini.locator(".title").first()).toBeVisible();
    await app.close();
    ({ main, panel } = await launch());
    assert.equal((await state(panel)).mini, true);
    assert.equal((await state(panel)).focus.title, "離島の送料を確認する");
    event("PermissionRequest", "turn-2");
    await expect
      .poll(async () =>
        (await state(panel)).rows.some((r) => r.status === "waiting"),
      )
      .toBe(true);
    await expect
      .poll(() => app.evaluate(() => globalThis.desktopTestTray.getTitle()))
      .toBe("未読 1");
    assert.equal(
      (await state(panel)).rows.find((r) => r.id === session().id).status,
      "waiting",
    );
    await panel.locator("[data-op=markRead]").click({ timeout: 8000 });
    await expect
      .poll(() => app.evaluate(() => globalThis.desktopTestTray.getTitle()))
      .toBe("承認待ち 1");
    discovery.save(dir, {
      mode: "registered",
      paused: [db.snapshot().projects[0].id],
    });
    await expect.poll(async () => (await state(panel)).rows.length).toBe(0);

    await expect.poll(async () => (await state(panel)).focus).toBeNull();
    const restoredMini = app.windows().find((p) => p.url().endsWith("#mini"));
    await expect(restoredMini.locator(".empty.title")).toHaveText(
      "戻る作業はありません",
    );
    await main.close();
    await app.evaluate(({ BrowserWindow }) => {
      const tray = globalThis.desktopTestTray;
      const panelWindow = BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().endsWith("#panel"),
      );
      panelWindow.hide();
      tray.emit("click", {}, tray.getBounds());
      if (!panelWindow.isVisible()) throw Error("メニューを開けません");
      tray.emit("click", {}, tray.getBounds());
      if (panelWindow.isVisible()) throw Error("メニューを閉じられません");
    });
    discovery.save(dir, { mode: "registered", paused: [] });
    await expect(restoredMini.locator(".miniItem .title").first()).toHaveText(
      "注文メールの件名を直す",
    );
    const openTray = async () => {
      await app.evaluate(({ BrowserWindow }) => {
        const panelWindow = BrowserWindow.getAllWindows().find((w) =>
          w.webContents.getURL().endsWith("#panel"),
        );
        panelWindow.hide();
        const tray = globalThis.desktopTestTray;
        tray.emit("click", {}, tray.getBounds());
      });
    };
    const firstId = session().id;
    db.action("markUnread", { id: firstId });
    await openTray();
    await panel
      .locator('button[data-op=openSession][data-id="' + firstId + '"]')
      .click();
    await expect
      .poll(() => app.windows().some((p) => p.url().endsWith("index.html")))
      .toBe(true);
    main = app.windows().find((p) => p.url().endsWith("index.html"));
    await expect(main.locator("main.detail article h1")).toHaveText(
      "送料を確認する",
    );
    await expect
      .poll(() => db.snapshot().sessions.find((s) => s.id === firstId).unread)
      .toBe(false);
    assert.equal(
      db.snapshot().sessions.find((s) => s.id === firstId).attention,
      true,
    );
    await main.screenshot({ path: path.join(root, "opened-session.png") });

    db.action("inventory", {
      provider: "claude",
      path: cwd,
      items: [{ id: "desktop-two", title: "別の作業を確認する" }],
    });
    const secondId = db
      .snapshot()
      .sessions.find((s) => s.nativeId === "desktop-two").id;
    db.action("markUnread", { id: secondId });
    db.action("markUnread", { id: firstId });
    await main.keyboard.press("Escape");
    await main.locator("#query").fill("別の作業");
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().endsWith("index.html"))
        .setSize(480, 600),
    );
    await openTray();
    const oldRow = (await state(panel)).rows.find((r) => r.id === firstId);
    event("UserPromptSubmit", "turn-3");
    await expect
      .poll(
        async () =>
          (await state(panel)).rows.find((r) => r.id === firstId)
            .statusRevision,
      )
      .not.toBe(oldRow.statusRevision);
    await assert.rejects(
      call(panel, "openSession", {
        id: firstId,
        statusRevision: oldRow.statusRevision,
      }),
      /更新されています/,
    );
    assert.equal(
      db.snapshot().sessions.find((s) => s.id === firstId).unread,
      true,
    );
    event("Stop", "turn-3");
    await expect
      .poll(
        async () =>
          (await state(panel)).rows.find((r) => r.id === firstId).status,
      )
      .toBe("observed");
    await expect(
      panel.locator('button[data-op=openSession][data-id="' + firstId + '"]'),
    ).toContainText("返答あり");
    await panel
      .locator('button[data-op=openSession][data-id="' + firstId + '"]')
      .click();
    await expect(main.locator("main.detail article h1")).toHaveText(
      "送料を確認する",
    );
    await expect
      .poll(() => db.snapshot().sessions.find((s) => s.id === firstId).unread)
      .toBe(false);
    assert.equal(
      db.snapshot().sessions.find((s) => s.id === firstId).attention,
      true,
    );
    assert.equal(
      db.snapshot().sessions.find((s) => s.id === secondId).unread,
      true,
    );
    await main.screenshot({ path: path.join(root, "opened-from-search.png") });
    await openTray();
    await expect(panel.locator("[data-op=running]")).toHaveCount(0);
    const runningIds = [
      "running-codex-one",
      "running-codex-two",
      "running-claude",
    ];
    for (const [index, nativeId] of runningIds.entries()) {
      const provider = index < 2 ? "codex" : "claude";
      db.action("inventory", {
        provider,
        path: cwd,
        items: [{ id: nativeId, title: "処理中の見本 " + (index + 1) }],
      });
      db.ingest(provider, {
        cwd,
        session_id: nativeId,
        turn_id: "running-turn",
        hook_event_name: "UserPromptSubmit",
        observation_id: "running-desktop-" + index,
      });
      if (index < 2) {
        const row = db.snapshot().sessions.find((s) => s.nativeId === nativeId);
        db.action("markRead", {
          id: row.id,
          statusRevision: row.statusRevision,
        });
      }
      if (index === 0) {
        await expect(panel.locator("[data-op=running]")).toContainText(
          "処理中 1件",
        );
        const unreadBefore = db
          .snapshot()
          .sessions.filter((s) => s.unread)
          .map((s) => s.id)
          .sort();
        await panel.locator("[data-op=running]").click();
        await expect(panel.locator("#runningList")).toBeVisible();
        await expect(panel.locator("#runningList")).toContainText(
          "処理中の見本 1",
        );
        await panel.locator("[data-op=running]").click();
        await expect(panel.locator("#runningList")).toBeHidden();
        assert.deepEqual(
          db
            .snapshot()
            .sessions.filter((s) => s.unread)
            .map((s) => s.id)
            .sort(),
          unreadBefore,
        );
      }
    }
    await expect(panel.locator("[data-op=running]")).toContainText(
      "処理中 3件",
    );
    await expect(panel.locator("[data-op=running]")).toContainText("Codex 2");
    await expect(panel.locator("[data-op=running]")).toContainText(
      "Claude Code 1",
    );
    const unreadBeforeExpand = db
      .snapshot()
      .sessions.filter((s) => s.unread)
      .map((s) => s.id)
      .sort();
    await panel.locator("[data-op=running]").click();
    await expect(panel.locator("#runningList")).toBeVisible();
    for (let index = 0; index < 3; index++)
      await expect(
        panel
          .locator("#runningList")
          .getByText("処理中の見本 " + (index + 1), { exact: true }),
      ).toHaveCount(1);
    await expect(
      panel.locator(".feed").getByText("処理中の見本 1", { exact: true }),
    ).toHaveCount(0);
    await expect(
      panel.locator(".feed").getByText("処理中の見本 3", { exact: true }),
    ).toHaveCount(1);
    assert.deepEqual(
      db
        .snapshot()
        .sessions.filter((s) => s.unread)
        .map((s) => s.id)
        .sort(),
      unreadBeforeExpand,
    );
    await panel.screenshot({ path: path.join(root, "running-expanded.png") });
    await panel.locator("[data-op=running]").click();
    await expect(panel.locator("#runningList")).toBeHidden();
    await panel.screenshot({ path: path.join(root, "running-collapsed.png") });
    await panel.locator("[data-op=running]").click();
    for (const [index, nativeId] of runningIds.entries()) {
      db.ingest(index < 2 ? "codex" : "claude", {
        cwd,
        session_id: nativeId,
        turn_id: "running-turn",
        hook_event_name: "Stop",
        observation_id: "stopped-" + index,
      });
    }
    await expect(panel.locator("[data-op=running]")).toHaveCount(0);
    await expect(panel.locator("#runningList")).toHaveCount(0);
    await expect(panel.locator("[data-op=seen]")).toHaveCount(0);
    assert.deepEqual(errors, []);
    console.log(
      "PASS desktop changes, observed revisions, fixed work, mini, restart, paused source, IPC and screenshots",
    );
  } finally {
    if (app) await app.close();
    db.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
