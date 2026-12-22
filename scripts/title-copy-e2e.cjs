"use strict";
const { _electron } = require("playwright");
const { expect } = require("@playwright/test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-title-copy-");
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
const taskTitle =
  '配送先の "住所" & <備考> を確認する\n' + "長いタイトル".repeat(10);
db.action("task", {
  title: taskTitle,
  sessionId: session().id,
  status: "doing",
  projectId: db.snapshot().projects[0].id,
});
db.action("task", {
  title: "単独タスク",
  status: "todo",
  projectId: db.snapshot().projects[0].id,
});
event("UserPromptSubmit");
event("Stop");

async function run() {
  console.log(root);
  const app = await _electron.launch({ executablePath, env });
  async function screen(suffix) {
    const find = () =>
      app.windows().find((page) => page.url().endsWith(suffix));
    await expect.poll(() => !!find()).toBe(true);
    const page = find();
    page.setDefaultTimeout(6000);
    await page.waitForLoadState("domcontentloaded");
    return page;
  }
  async function copy(page, selector, expected) {
    const button = page.locator(selector);
    await app.evaluate(() => {
      globalThis.copiedText = null;
    });
    await button.click();
    await expect(button).toHaveClass(/copied/);
    assert.equal(await app.evaluate(() => globalThis.copiedText), expected);
  }
  try {
    // Exercise both IPC handlers without changing the system clipboard.
    await app.evaluate(({ clipboard }) => {
      clipboard.writeText = (text) => {
        globalThis.copiedText = text;
      };
    });
    const main = await screen("index.html");
    assert.equal(
      (
        await main.evaluate(() =>
          window.hub.call("copyTitle", { text: "対象外" }),
        )
      ).ok,
      false,
    );
    const row = main.locator(".row .titleCopy");
    await main.mouse.move(0, 0);
    await expect(row).toHaveCSS("opacity", "0");
    await main.locator(".row").hover();
    await expect(row).toHaveCSS("opacity", "1");
    await copy(main, ".row .titleCopy", "送料を確認する");
    await expect(main.locator(".detailTitle .titleCopy")).toHaveCSS(
      "opacity",
      "1",
    );
    await copy(main, ".detailTitle .titleCopy", "送料を確認する");
    await main.screenshot({ path: root + "/main.png" });
    await main.locator(".task .titleCopy").focus();
    await expect(main.locator(".task .titleCopy")).toHaveCSS("opacity", "1");
    await copy(main, ".task .titleCopy", taskTitle);
    await expect(main.locator(".task .titleCopy")).not.toHaveClass(/copied/);
    await main.locator("#desktopPanel").click();
    const panel = await screen("#panel");
    const state = () => panel.evaluate(() => window.desktop.call("state"));
    const before = await state();
    await copy(panel, ".unread .titleCopy", "送料を確認する");
    await copy(
      panel,
      ".copyWorkRow:first-of-type .titleCopy",
      "送料を確認する",
    );
    await copy(
      panel,
      '.copyWorkRow:has(.kind:text-is("次回メモ")) .titleCopy',
      "送料を確認する",
    );
    const standalone = panel
      .locator(".copyWorkRow")
      .filter({ hasText: "単独タスク" });
    await expect(standalone).toBeVisible();
    await expect(standalone.locator(".titleCopy")).toHaveCount(0);
    assert.equal((await state()).pin, before.pin);
    assert.equal((await state()).rows[0].kind, "unread");
    await panel.screenshot({ path: root + "/panel.png" });
    await panel.locator("[data-op=toggleMini]").click();
    const mini = await screen("#mini");
    await copy(mini, ".miniGroup > .miniItem .titleCopy", "送料を確認する");
    await copy(mini, ".miniItem:has(span.kind) .titleCopy", "送料を確認する");
    const solo = mini.locator(".miniItem").filter({ hasText: "単独タスク" });
    await expect(solo).toBeVisible();
    await expect(solo.locator(".titleCopy")).toHaveCount(0);
    assert.equal(
      db.snapshot().tasks.find((t) => t.sessionId === session().id).status,
      "doing",
    );
    await mini.screenshot({ path: root + "/mini.png" });
    await assert.rejects(
      mini.evaluate(() =>
        window.desktop.call("copyTitle", { text: "離島の送料を確認する" }),
      ),
      /対象外/,
    );
    await app.evaluate(({ clipboard }) => {
      clipboard.writeText = () => {
        throw Error("denied");
      };
    });
    await mini.locator(".titleCopy").first().click();
    await expect(mini.locator("#titleCopyStatus")).toHaveText(
      "コピーできませんでした",
    );
    await expect(mini.locator(".titleCopy").first()).not.toHaveClass(/copied/);
    console.log(
      "PASS title copy, full text, hover, focus, feedback, unread and pin",
    );
  } finally {
    await app.close();
    db.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
