"use strict";
const { _electron } = require("playwright"),
  { expect } = require("@playwright/test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-tasks-"),
  dir = root + "/data",
  cwd = root + "/project";
fs.mkdirSync(cwd);
const db = require("../src/store.cjs").openStore(dir);
db.action("folder", { name: "見本プロジェクト", path: cwd });
require("../src/discovery.cjs").save(dir, { mode: "registered", paused: [] });
db.action("inventory", {
  provider: "codex",
  path: cwd,
  items: [{ id: "task-sample", title: "見本セッション" }],
});
const session = db.snapshot().sessions[0],
  multiline = "確認項目\n\n次の手順";
let app, p;
const errors = [];
async function start() {
  app = await _electron.launch({
    executablePath: path.resolve(
      process.env.AWH_APP || "dist/AI Work Hub Local.app",
      "Contents/MacOS/AI Work Hub Local",
    ),
    env: {
      ...process.env,
      AWH_LOCAL_DIR: dir,
      AWH_LOCAL_NO_SCAN: "1",
      AWH_CODEX_HOME: root + "/codex-home",
      AWH_CLAUDE_CONFIG_DIR: root + "/claude-config",
    },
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
    await p.locator("aside [data-id=tasks]").click();
    await p.fill("#newTask", " \n ");
    await p.locator("[data-action=addTask]").click();
    assert.equal(db.snapshot().tasks.length, 0);
    await p.fill("#newTask", "確認項目");
    await p.locator("#newTask").press("Enter");
    await expect(p.locator("#newTask")).toHaveValue("確認項目\n");
    assert.equal(db.snapshot().tasks.length, 0);
    await p.fill("#newTask", multiline);
    await p.locator("#newTask").press("Meta+Enter");
    await expect.poll(() => db.snapshot().tasks.length).toBe(1);
    assert.equal(db.snapshot().tasks[0].title, multiline);
    await expect(p.locator(".task")).toContainText(multiline);
    await expect(p.locator(".taskTitle")).toHaveCSS("white-space", "pre-wrap");
    await p.locator("aside [data-id=all]").click();
    await p.locator('.session[data-id="' + session.id + '"]').click();
    await p.locator("main.detail").waitFor();
    await p.fill("#newTask", "関連タスク\n手順2");
    await p.locator("[data-action=addTask]").click();
    await expect.poll(() => db.snapshot().tasks.length).toBe(2);
    assert.equal(
      db.snapshot().tasks.find((t) => t.sessionId === session.id).title,
      "関連タスク\n手順2",
    );
    const edit = p.locator(".task [data-action=editTask]");
    const field = p.locator("#taskEditText");
    const save = p.locator("[data-action=saveTask]");
    const error = p.locator("#taskEditError");
    await p.locator("[data-progress]").selectOption("doing");
    const linked = () =>
      db.snapshot().tasks.find((t) => t.sessionId === session.id);
    await expect.poll(() => linked().status).toBe("doing");
    const before = linked();
    await edit.click();
    await expect(field).toHaveValue(before.title);
    await field.fill("取消テスト");
    await p.keyboard.press("Escape");
    await expect(edit).toBeFocused();
    assert.deepEqual(linked(), before);
    await edit.click();
    await field.fill("  \n ");
    await save.click();
    await expect(error).not.toBeEmpty();
    assert.deepEqual(linked(), before);
    const changed = "関連タスクを修正\n次の手順";
    await field.fill(changed);
    await field.press("Meta+Enter");
    await expect(edit).toBeFocused();
    assert.deepEqual(
      { ...linked() },
      {
        ...before,
        title: changed,
        revision: before.revision + 1,
      },
    );
    const remove = p.locator(".task [data-action=deleteTask]");
    await remove.click();
    await expect(p.locator("#taskDeleteDialog")).toContainText("関連タスク");
    await p.screenshot({ path: root + "/confirm.png" });
    await p.keyboard.press("Escape");
    await expect(remove).toBeFocused();
    assert.equal(db.snapshot().tasks.length, 2);
    await remove.click();
    await p.locator("[data-action=confirmDeleteTask]").click();
    await expect.poll(() => db.snapshot().tasks.length).toBe(1);
    await expect(p.locator(".task")).toHaveCount(0);
    await p.locator("aside [data-id=tasks]").click();
    const kept = db.snapshot().tasks[0];
    const rejected = await p.evaluate(
      async (t) =>
        window.hub.call("deleteTask", {
          id: t.id,
          expectedRevision: t.revision - 1,
        }),
      kept,
    );
    assert.equal(rejected.ok, false);
    assert.equal(db.snapshot().tasks.length, 1);
    await p.setViewportSize({ width: 480, height: 700 });
    await expect(p.locator(".task [data-action=deleteTask]")).toBeVisible();
    await p.screenshot({ path: root + "/tasks-narrow.png" });
    await edit.click();
    await expect(field).toHaveValue(multiline);
    await field.fill("編集中の内容");
    const concurrent = await p.evaluate(
      (t) =>
        window.hub.call("task", {
          id: t.id,
          expectedRevision: t.revision,
          title: "別の更新",
        }),
      kept,
    );
    assert.equal(concurrent.ok, true);
    await save.click();
    await expect(error).not.toBeEmpty();
    await expect(field).toHaveValue("編集中の内容");
    assert.equal(db.snapshot().tasks[0].title, "別の更新");
    await p.locator("[data-action=cancelEditTask]").click();
    await expect(p.locator(".taskTitle")).toHaveText("別の更新");
    await edit.click();
    const revised = "見出しを修正\n\n確認する内容";
    await field.fill(revised);
    await p.screenshot({ path: root + "/edit.png" });
    await save.click();
    await expect(edit).toBeFocused();
    await expect(p.locator(".taskTitle")).toHaveText(revised);
    await app.close();
    app = null;
    await start();
    await p.locator("aside [data-id=tasks]").click();
    await expect(p.locator(".task")).toHaveCount(1);
    assert.equal(db.snapshot().tasks[0].title, revised);
    await p.locator(".task [data-action=deleteTask]").click();
    await p.locator("[data-action=confirmDeleteTask]").click();
    await expect(p.locator(".task")).toHaveCount(0);
    assert.deepEqual(errors, []);
    console.log(
      "PASS task edit, multiline, blank, scoped add, cancel/focus, delete, revision conflict, narrow, restart",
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
