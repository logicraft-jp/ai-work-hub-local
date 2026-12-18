"use strict";
const { _electron } = require("playwright"),
  { expect } = require("@playwright/test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-unread-"),
  dir = root + "/data",
  cwd = root + "/project",
  executablePath = path.resolve(
    process.env.AWH_APP || "dist/AI Work Hub Local.app",
    "Contents/MacOS/AI Work Hub Local",
  ),
  env = {
    ...process.env,
    AWH_LOCAL_DIR: dir,
    AWH_LOCAL_NO_SCAN: "1",
    AWH_CODEX_HOME: root + "/codex-home",
    AWH_CLAUDE_CONFIG_DIR: root + "/claude-config",
  };
fs.mkdirSync(cwd);
const db = require("../src/store.cjs").openStore(dir);
db.action("folder", { name: "見本プロジェクト", path: cwd });
require("../src/discovery.cjs").save(dir, { mode: "registered", paused: [] });
for (const [id, title] of [
  ["unread-one", "商品一覧の見直し"],
  ["unread-two", "印刷レイアウトの確認"],
  ["history-only", "履歴だけの見本"],
]) {
  db.action("inventory", {
    provider: "codex",
    path: cwd,
    items: [{ id, title }],
  });
}
db.action("addNext", {
  id: session("unread-two").id,
  text: "印刷時の余白を確認する",
  expectedRevision: 0,
});
let sequence = 0;
function event(id, kind, turn = "turn-1") {
  db.ingest("codex", {
    cwd,
    session_id: id,
    turn_id: turn,
    hook_event_name: kind,
    timestamp: new Date(Date.now() + sequence++).toISOString(),
    observation_id: "unread-event-" + sequence,
  });
}
function session(id) {
  return db.snapshot().sessions.find((s) => s.nativeId === id);
}
event("unread-one", "UserPromptSubmit");
event("unread-one", "Stop");
event("unread-two", "UserPromptSubmit");
event("unread-two", "Stop");

async function run() {
  console.log(root);
  let app;
  const errors = [];
  async function launch() {
    app = await _electron.launch({ executablePath, env });
    const p = await app.firstWindow();
    p.setDefaultTimeout(8000);
    p.on("pageerror", (error) => errors.push(error.message));
    await p.context().setOffline(true);
    await p.locator("aside").waitFor();
    return p;
  }
  try {
    let p = await launch();
    const nav = (id) =>
      p.locator('aside [data-action=nav][data-id="' + id + '"]');
    const row = (id) => p.locator('.session[data-id="' + session(id).id + '"]');
    await expect(nav("unread").locator("small")).toHaveText("2");
    // 起動時の自動選択と再描画では既読にしない。
    await expect(p.locator(".session .unreadBadge")).toHaveCount(2);
    await expect(p.locator(".session .unreadDot")).toHaveCount(2);
    await expect(row("history-only").locator(".unreadBadge")).toHaveCount(0);
    await nav("next").click();
    await expect(row("unread-two").locator(".unreadDot")).toBeVisible();
    await nav("unread").click();
    await expect(p.locator(".session")).toHaveCount(2);
    await expect(nav("review").locator("small")).toHaveText("2");
    await p.screenshot({ path: root + "/wide.png" });
    await row("unread-one").click();
    await expect(nav("unread").locator("small")).toHaveText("1");
    await expect(row("unread-one")).toBeVisible();
    await expect(row("unread-one").locator(".unreadBadge")).toHaveCount(0);
    await expect(row("unread-one").locator(".unreadDot")).toHaveCount(0);
    await expect(p.locator("article h1")).toHaveText("商品一覧の見直し");
    await expect(p.locator("article [data-action=review]")).toHaveCount(1);
    await expect(nav("review").locator("small")).toHaveText("2");
    assert.equal(session("unread-one").unread, false);
    assert.equal(session("unread-one").attention, true);
    // A status change while the detail is open needs its own acknowledgement.
    event("unread-one", "UserPromptSubmit", "turn-2");
    await expect(nav("unread").locator("small")).toHaveText("2");
    await expect(row("unread-one").locator(".unreadBadge")).toBeVisible();
    await expect(row("unread-one").locator(".unreadDot")).toBeVisible();
    const invalid = await p.evaluate(
      (id) => window.hub.call("markRead", { id, statusRevision: -1 }),
      session("unread-one").id,
    );
    assert.equal(invalid.ok, false);
    assert.equal(session("unread-one").unread, true);
    await p.locator("article [data-action=markRead]").click();
    await expect(nav("unread").locator("small")).toHaveText("1");
    await nav("all").click();
    await expect(row("history-only")).toBeVisible();
    await expect(row("history-only").locator(".unreadBadge")).toHaveCount(0);
    await expect(row("history-only").locator(".unreadDot")).toHaveCount(0);
    await expect(row("unread-one").locator(".unreadDot")).toHaveCount(0);
    await expect(row("unread-two").locator(".unreadDot")).toBeVisible();
    await p.screenshot({ path: root + "/mixed.png" });

    // A collapsed child reports its own unread count without marking its parent.
    db.action("inventory", {
      provider: "codex",
      path: cwd,
      items: [
        { id: "read-parent", title: "親の作業", kind: "normal" },
        {
          id: "unread-child",
          title: "子の調査",
          kind: "subagent",
          parentId: "read-parent",
        },
      ],
    });
    event("unread-child", "UserPromptSubmit");
    event("unread-child", "Stop");
    const childToggle = p.locator(
      '[data-action=toggleChildren][data-id="' +
        session("read-parent").id +
        '"]',
    );
    await expect(childToggle).toContainText("未読 1件");
    await expect(row("read-parent").locator(".unreadDot")).toHaveCount(0);
    await expect(row("unread-child")).toHaveCount(0);
    await childToggle.click();
    await expect(row("unread-child").locator(".unreadDot")).toBeVisible();
    await row("unread-child").click();
    await expect(row("unread-child").locator(".unreadDot")).toHaveCount(0);
    await expect(childToggle).not.toContainText("未読 1件");
    assert.equal(session("unread-child").unread, false);
    await nav("unread").click();
    await expect(row("unread-one")).toHaveCount(0);
    await expect(row("unread-two")).toBeVisible();

    // アプリを閉じても既読・未読を保存する。
    await app.close();
    app = null;
    p = await launch();
    await expect(nav("unread").locator("small")).toHaveText("1");
    await nav("unread").click();
    await expect(p.locator(".session")).toHaveCount(1);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(480, 550),
    );
    await p.waitForFunction(() => innerWidth === 480);
    const unreadBox = await row("unread-two")
      .locator(".unreadBadge")
      .boundingBox();
    assert(
      unreadBox && unreadBox.x >= 0 && unreadBox.x + unreadBox.width <= 480,
    );
    const dotBox = await row("unread-two").locator(".unreadDot").boundingBox();
    assert(dotBox && dotBox.x >= 0 && dotBox.x + dotBox.width <= 480);
    await p.screenshot({ path: root + "/small.png" });
    await p.locator("body").evaluate((body) => {
      document.activeElement?.blur();
      body.focus();
    });
    await p.keyboard.press("Enter");
    await expect(p.locator("article h1")).toHaveText("印刷レイアウトの確認");
    await expect(nav("unread").locator("small")).toHaveText("0");
    assert.equal(session("unread-two").unread, false);
    await p.keyboard.press("Escape");
    await p.locator("#menu").click();
    await nav("all").click();
    await p.locator("#menu").click();
    await nav("unread").click();
    await expect(p.locator(".session")).toHaveCount(0);
    await expect(
      p.locator(".empty").filter({ hasText: "未読" }).first(),
    ).toBeVisible();
    // Restore a read session through the row menu without opening it.
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(1280, 800),
    );
    await p.waitForFunction(() => innerWidth === 1280);
    await nav("all").click();
    await row("unread-one").click();
    await expect(p.locator("article h1")).toHaveText("商品一覧の見直し");
    const selectedTitle = await p.locator("article h1").innerText();
    const contextMenu = () => p.locator("#sessionMenu");
    const restoreUnread = () =>
      contextMenu().getByRole("button", { name: "未読に戻す", exact: true });
    await row("history-only").click({ button: "right" });
    await expect(restoreUnread()).toBeVisible();
    await expect(restoreUnread()).toBeEnabled();
    await expect(restoreUnread()).toBeFocused();
    await expect(p.locator("article h1")).toHaveText(selectedTitle);
    assert.equal(session("history-only").unread, false);
    await p.screenshot({ path: root + "/menu-wide.png" });
    await p.keyboard.press("Escape");
    await expect(contextMenu()).toBeHidden();
    assert.equal(session("history-only").unread, false);
    await row("history-only").click({ button: "right" });
    // Click the modal backdrop above a different row, without activating it.
    const outside = await row("unread-two").boundingBox();
    await p.mouse.click(outside.x + 20, outside.y + 10);
    await expect(p.locator("article h1")).toHaveText(selectedTitle);
    await expect(contextMenu()).toBeHidden();
    assert.equal(session("history-only").unread, false);
    const otherUnread = db
      .snapshot()
      .sessions.filter((s) => s.nativeId !== "history-only" && s.unread)
      .map((s) => s.id);
    await row("history-only").click({ button: "right" });
    await restoreUnread().click();
    await expect(contextMenu()).toBeHidden();
    await expect(row("history-only").locator(".unreadDot")).toBeVisible();
    await expect(nav("unread").locator("small")).toHaveText("1");
    await expect(p.locator("article h1")).toHaveText(selectedTitle);
    assert.equal(session("history-only").status, "unknown");
    assert.deepEqual(
      db
        .snapshot()
        .sessions.filter((s) => s.nativeId !== "history-only" && s.unread)
        .map((s) => s.id),
      otherUnread,
    );
    await row("history-only").click({ button: "right" });
    await expect(restoreUnread()).toBeDisabled();
    await p.keyboard.press("Escape");
    await app.close();
    app = null;
    p = await launch();
    await expect(nav("unread").locator("small")).toHaveText("1");
    await nav("unread").click();
    await expect(row("history-only").locator(".unreadDot")).toBeVisible();
    await row("history-only").click();
    await expect(nav("unread").locator("small")).toHaveText("0");
    assert.equal(session("history-only").unread, false);
    await nav("all").click();
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(480, 550),
    );
    await p.waitForFunction(() => innerWidth === 480);
    const targetBox = await row("unread-two").boundingBox();
    assert(targetBox);
    await row("unread-two").click({
      button: "right",
      position: { x: targetBox.width - 2, y: 10 },
    });
    await expect(restoreUnread()).toBeVisible();
    const menuBox = await contextMenu().boundingBox();
    assert(
      menuBox &&
        menuBox.x >= 0 &&
        menuBox.y >= 0 &&
        menuBox.x + menuBox.width <= 480 &&
        menuBox.y + menuBox.height <= 550,
    );
    await p.screenshot({ path: root + "/menu-small.png" });
    await restoreUnread().click();
    await expect(row("unread-two").locator(".unreadDot")).toBeVisible();
    await row("unread-two").click();
    await expect(nav("unread").locator("small")).toHaveText("0");
    assert.equal(session("unread-two").unread, false);
    // Double-click restores unread without selecting the target at either width.
    for (const width of [1280, 480]) {
      await app.evaluate(
        ({ BrowserWindow }, width) =>
          BrowserWindow.getAllWindows()[0].setSize(
            width,
            width === 480 ? 550 : 800,
          ),
        width,
      );
      await p.waitForFunction((width) => innerWidth === width, width);
      if (await p.locator("main.detail").count())
        await p.keyboard.press("Escape");
      if (width === 480) await p.locator("#menu").click();
      await nav("all").click();
      await row("unread-one").click();
      await expect(p.locator("article h1")).toHaveText("商品一覧の見直し");
      await p.keyboard.press("Escape");
      const selectedId = await p
        .locator(".row.current .session")
        .getAttribute("data-id");
      const attentionBefore = session("history-only").attention;
      await row("history-only").dblclick();
      await expect.poll(() => session("history-only").unread).toBe(true);
      await expect(p.locator(".row.current .session")).toHaveAttribute(
        "data-id",
        selectedId,
      );
      const revision = session("history-only").statusRevision;
      await row("history-only").dblclick();
      await expect(row("history-only").locator(".unreadDot")).toBeVisible();
      assert.equal(session("history-only").statusRevision, revision);
      assert.equal(session("history-only").attention, attentionBefore);
      await p.screenshot({ path: root + "/double-click-" + width + ".png" });
      await row("history-only").click();
      await expect.poll(() => session("history-only").unread).toBe(false);
      await expect(p.locator("article h1")).toHaveText("履歴だけの見本");
      await p.keyboard.press("Escape");

      if (width === 480) await p.locator("#menu").click();
      await nav("next").click();
      const memoSelection = (await p
        .locator(".memoGroup.current .session")
        .count())
        ? await p.locator(".memoGroup.current .session").getAttribute("data-id")
        : null;
      await row("unread-two").dblclick();
      await expect.poll(() => session("unread-two").unread).toBe(true);
      if (memoSelection)
        await expect(p.locator(".memoGroup.current .session")).toHaveAttribute(
          "data-id",
          memoSelection,
        );
      else await expect(p.locator(".memoGroup.current")).toHaveCount(0);
      const memoRevision = session("unread-two").statusRevision;
      await row("unread-two").dblclick();
      await expect(row("unread-two").locator(".unreadDot")).toBeVisible();
      assert.equal(session("unread-two").statusRevision, memoRevision);
      await row("unread-two").click();
      await expect.poll(() => session("unread-two").unread).toBe(false);
      await p.keyboard.press("Escape");
    }
    const bad = await p.evaluate(() =>
      window.hub.call("markUnread", { id: "missing-id" }),
    );
    assert.equal(bad.ok, false);
    assert.deepEqual(errors, []);
    console.log(
      "PASS double-click unread restoration on session and memo rows, context menu unread restoration, cancellation, target isolation, disabled unread item, persisted manual unread, bounded menus, unread counts, row dots and mixed list, collapsed child count, child acknowledgement, initial selection, history exclusion, click and Enter acknowledgement, independent review, retained detail, restart, empty state, offline, wide and 480px screenshots",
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
