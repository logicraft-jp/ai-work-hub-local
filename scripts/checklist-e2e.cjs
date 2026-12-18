"use strict";
const { _electron } = require("playwright"),
  { expect } = require("@playwright/test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-checklist-"),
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
db.action("inventory", {
  provider: "codex",
  path: cwd,
  items: [
    { id: "sample-first", title: "商品一覧の表示改善" },
    { id: "sample-second", title: "請求書の余白調整" },
  ],
});
const first = db.snapshot().sessions.find((s) => s.nativeId === "sample-first"),
  second = db.snapshot().sessions.find((s) => s.nativeId === "sample-second"),
  free = "余白と文字サイズの判断理由を残す。",
  one = "一覧の列順を確認する\n\n価格列を右寄せし、画面幅も確認する。",
  two = "狭い画面の余白を確認する",
  other = "請求書の印刷表示を確認する";
db.action("note", {
  id: second.id,
  free: "請求書の見本を確認済み。",
  expectedRevision: second.noteRevision,
});
db.action("addNext", {
  id: second.id,
  text: other,
  expectedRevision: second.noteRevision + 1,
});
let app, p;
const errors = [];
const current = () => db.snapshot().sessions.find((s) => s.id === first.id);
async function start() {
  app = await _electron.launch({ executablePath, env });
  await app.evaluate(({ clipboard }) => {
    globalThis.awhCopied = [];
    clipboard.writeText = (text) => globalThis.awhCopied.push(text);
  });
  p = await app.firstWindow();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.context().setOffline(true);
  await p.locator("aside").waitFor();
}
async function run() {
  console.log(root);
  try {
    await start();
    await p.locator("aside [data-id=all]").click();
    await p.locator('.session[data-id="' + first.id + '"]').click();
    await p.locator("main.detail").waitFor();
    await expect(p.locator("article h1")).toHaveText("商品一覧の表示改善");
    await p.fill("#free", free);
    await p.locator("[data-action=save]").click();
    await expect.poll(() => current().notes.free).toBe(free);
    const confirm = async () => {
      await p.locator("[data-action=confirmMemo]").click();
      await expect(p.locator("#memoDialog")).toBeHidden();
    };
    const add = async (text) => {
      await p.locator("article [data-action=addNext]").click();
      await p.fill("#memoText", text);
      await confirm();
    };
    await p.locator("article [data-action=addNext]").click();
    await p.fill("#memoText", "保存しない項目");
    await p.locator("[data-action=cancelMemo]").click();
    assert.equal(current().nextItems.length, 0);
    await add(one);
    await add(two);
    await expect(p.locator("article input[data-complete]")).toHaveCount(2);
    assert.deepEqual(
      current().nextItems.map((i) => i.text),
      [one, two],
    );
    const item = p.locator("article .memoEntry").filter({ hasText: one });
    await item.locator("[data-action=copyNext]").click();
    await expect
      .poll(() => app.evaluate(() => globalThis.awhCopied.at(-1)))
      .toBe(one);
    await item.locator("[data-action=editNext]").click();
    await expect(p.locator("#memoText")).toHaveValue(one);
    await p.fill("#memoText", "取消する編集");
    await p.locator("[data-action=cancelMemo]").click();
    assert.equal(current().nextItems[0].text, one);
    await item.locator("[data-action=editNext]").click();
    const edited = one + "\n確認結果を記録する。";
    await p.fill("#memoText", edited);
    await confirm();
    assert.equal(current().nextItems[0].text, edited);
    await add("削除対象\nこの説明も同じ項目");
    const remove = p
      .locator("article .memoEntry")
      .filter({ hasText: "削除対象" });
    await remove.locator("[data-action=deleteNext]").click();
    await p.locator("[data-action=cancelMemo]").click();
    assert.equal(current().nextItems.length, 3);
    await remove.locator("[data-action=deleteNext]").click();
    await confirm();
    assert.equal(current().nextItems.length, 2);
    await p.locator("article input[data-complete]").first().click();
    await expect.poll(() => db.snapshot().completedNext.length).toBe(1);
    await expect(p.locator("article input[data-complete]")).toHaveCount(1);
    assert.equal(current().notes.free, free);
    assert(!current().notes.next.includes(one));
    assert(current().notes.next.includes(two));
    await p.locator("article [data-action=showCompleted]").click();
    await expect(p.locator("#completed")).toBeVisible();
    await expect(p.locator("#completed [data-action=reopenNext]")).toHaveCount(
      1,
    );
    await expect(p.locator("#completed")).toContainText(edited);
    await p.locator("#completed [data-action=copyNext]").click();
    await expect
      .poll(() => app.evaluate(() => globalThis.awhCopied.at(-1)))
      .toBe(edited);
    await p.keyboard.press("Escape");
    await expect(p.locator("#completed")).toBeHidden();
    await p.locator("aside [data-id=next]").click();
    await expect(p.locator(".list input[data-complete]")).toHaveCount(2);
    await p.locator(".list input[data-complete]").first().click();
    await expect(p.locator(".list input[data-complete]")).toHaveCount(1);
    await p.locator(".list input[data-complete]").first().click();
    await expect(p.locator(".list input[data-complete]")).toHaveCount(0);
    await expect.poll(() => db.snapshot().completedNext.length).toBe(3);
    await p.locator(".list [data-action=addNext]").click();
    await p.fill("#memoText", "複数行の指示\n\n2つ目の段落");
    await p.locator("[data-action=confirmMemo]").click();
    await expect(p.locator("#memoError")).toContainText("保存先");
    await p.selectOption("#memoTarget", first.id);
    await expect(p.locator("#memoError")).toHaveText("");
    await p.locator("#memoDialog").screenshot({ path: root + "/add.png" });
    await confirm();
    await expect(p.locator(".list .memoEntry")).toHaveCount(1);
    await p.locator(".list [data-action=copyNext]").click();
    await expect
      .poll(() => app.evaluate(() => globalThis.awhCopied.at(-1)))
      .toBe("複数行の指示\n\n2つ目の段落");
    await p.locator(".list [data-action=deleteNext]").click();
    await confirm();
    await expect(p.locator(".list .memoEntry")).toHaveCount(0);
    assert.equal(current().notes.free, free);
    await p.locator(".list [data-action=showCompleted]").click();
    await expect(p.locator("#completed [data-action=reopenNext]")).toHaveCount(
      3,
    );
    await p.screenshot({ path: root + "/completed-wide.png" });
    await p.keyboard.press("Escape");
    await app.close();
    app = null;
    await start();
    await p.locator("aside [data-id=next]").click();
    await expect(p.locator(".list input[data-complete]")).toHaveCount(0);
    await p.locator(".list [data-action=showCompleted]").click();
    await expect(p.locator("#completed [data-action=reopenNext]")).toHaveCount(
      3,
    );
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(480, 550),
    );
    await p.waitForFunction(() => innerWidth === 480);
    assert(
      await p
        .locator("#completed")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
    await p.screenshot({ path: root + "/completed-small.png" });
    await p
      .locator("#completed .completedRow")
      .filter({ hasText: edited })
      .locator("[data-action=reopenNext]")
      .click();
    await expect.poll(() => db.snapshot().completedNext.length).toBe(2);
    if (await p.locator("#completed").isVisible())
      await p.keyboard.press("Escape");
    await expect(p.locator(".list input[data-complete]")).toHaveCount(1);
    assert.equal(current().notes.free, free);
    assert.equal(current().nextItems.length, 1);
    assert.equal(current().nextItems[0].text, edited);
    assert.equal(db.snapshot().sessions.length, 2);
    assert.deepEqual(errors, []);
    console.log(
      "PASS multiline add/edit/delete dialogs, cancel, pending/completed copy, completed hiding, scoped/global history, restart, reopen, free memo, offline, narrow",
    );
  } finally {
    if (app) await app.close();
    db.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
