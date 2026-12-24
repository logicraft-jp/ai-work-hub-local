"use strict";
const { _electron } = require("playwright"),
  { expect } = require("@playwright/test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-task-links-"),
  dir = root + "/data",
  db = require("../src/store.cjs").openStore(dir);
const projects = ["A", "B"].map((name) => {
  const folder = root + "/project-" + name;
  fs.mkdirSync(folder);
  return db.action("folder", { name: "Project " + name, path: folder });
});
require("../src/discovery.cjs").save(dir, { mode: "registered", paused: [] });
for (const [i, project] of projects.entries())
  db.action("inventory", {
    provider: "codex",
    path: project.path,
    items: [
      {
        id: "task-link-" + i,
        title: i ? "別プロジェクトの作業" : "認証機能の実装",
      },
    ],
  });
const sessions = projects.map((project) =>
  db.snapshot().sessions.find((session) => session.projectId === project.id),
);
const createTask = (title, projectId = null, sessionId = null) =>
  db.action("task", { title, projectId, sessionId }).id;
const api = createTask("APIの仕様を確認する", projects[0].id),
  tests = createTask("テスト項目を整理する", projects[0].id),
  unassigned = createTask("デザインの見直し"),
  other = createTask("別プロジェクトの確認", projects[1].id),
  linked = createTask("認証エラーの調査", projects[0].id, sessions[0].id);
db.action("task", { id: linked, expectedRevision: 1, status: "doing" });
const task = (id) => db.snapshot().tasks.find((item) => item.id === id),
  order = () => db.snapshot().tasks.map((item) => item.id);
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
  p.on("pageerror", (error) => errors.push(error.message));

  await p.context().setOffline(true);
  await p.setViewportSize({ width: 1280, height: 900 });
  await p.locator("aside").waitFor();
}
const row = (id) => p.locator('.task[data-task-id="' + id + '"]');
async function tasksView() {
  await p.locator("aside [data-id=tasks]").click();
}
async function screenshot(name) {
  if (!process.env.TASK_SHOTS) return;
  fs.mkdirSync(process.env.TASK_SHOTS, { recursive: true });
  await p.screenshot({
    path: path.join(process.env.TASK_SHOTS, name + ".png"),
  });
}
async function run() {
  console.log(root);
  try {
    await start();
    await tasksView();
    await p.locator("#taskProjectFilter").selectOption(projects[0].id);
    await expect(p.locator("#newTaskProject")).toHaveValue(projects[0].id);
    await expect(p.locator(".task")).toHaveCount(3);
    await expect(row(other)).toHaveCount(0);
    await expect(row(unassigned)).toHaveCount(0);
    await p.locator("#newTask").fill("ログイン画面の修正");
    await screenshot("01-task-list");
    await row(linked).locator(".taskGrip").press("ArrowDown");
    await expect.poll(order).toEqual([tests, other, unassigned, linked, api]);
    await row(linked).locator(".taskGrip").press("ArrowUp");
    await expect.poll(order).toEqual([linked, other, unassigned, tests, api]);
    await p.locator("[data-action=addTask]").click();
    await expect.poll(() => db.snapshot().tasks.length).toBe(6);
    const added = db
      .snapshot()
      .tasks.find((item) => item.title === "ログイン画面の修正");
    assert.equal(added.projectId, projects[0].id);
    assert.equal(added.sessionId, null);
    await p.locator("#newTaskSession").selectOption(sessions[0].id);
    await p.locator("#newTask").fill("関連先を指定して登録");
    await p.locator("[data-action=addTask]").click();
    await expect.poll(() => db.snapshot().tasks.length).toBe(7);
    const scoped = db
      .snapshot()
      .tasks.find((item) => item.title === "関連先を指定して登録");
    assert.equal(scoped.sessionId, sessions[0].id);
    assert.equal(scoped.projectId, projects[0].id);

    await p.locator("#taskStatusFilter").selectOption("doing");
    await expect(p.locator(".task")).toHaveCount(1);
    await expect(row(linked)).toBeVisible();
    await p.locator("#taskStatusFilter").selectOption("");
    await p.locator("#taskSessionFilter").selectOption("none");
    await expect(row(scoped.id)).toHaveCount(0);
    await expect(row(api)).toBeVisible();
    await p.locator("#taskSessionFilter").selectOption(sessions[0].id);
    await expect(p.locator(".task")).toHaveCount(2);
    await p.locator("#taskSessionFilter").selectOption("");

    const before = task(api),
      beforeOrder = order();
    await row(api).locator("[data-action=editTask]").click();
    await expect(p.locator("#taskEditProject")).toHaveValue(projects[0].id);
    await p.locator("#taskSessionSearch").fill("認証");
    await expect(
      p.locator('input[name=taskSession][value="' + sessions[1].id + '"]'),
    ).toHaveCount(0);
    await p
      .locator('input[name=taskSession][value="' + sessions[0].id + '"]')
      .check();
    await screenshot("02-task-edit");
    await p.locator("[data-action=saveTask]").click();
    await expect.poll(() => task(api).sessionId).toBe(sessions[0].id);
    assert.equal(task(api).status, before.status);
    assert.deepEqual(order(), beforeOrder);
    await row(api).locator("[data-action=editTask]").click();
    await p.locator('input[name=taskSession][value=""]').check();
    await p.locator("[data-action=saveTask]").click();
    await expect.poll(() => task(api).sessionId).toBe(null);
    assert.equal(task(api).projectId, projects[0].id);

    await p.locator("#taskProjectFilter").selectOption("none");
    await expect(p.locator(".task")).toHaveCount(1);
    await expect(row(unassigned)).toBeVisible();
    await p.locator("aside [data-id=all]").click();
    await p.locator('.session[data-id="' + sessions[0].id + '"]').click();
    await p.locator("main.detail").waitFor();
    await p.locator("[data-action=linkTasks]").click();
    const modal = p.locator("#linkTaskDialog");
    const checkbox = (id) =>
      modal.locator('input[type=checkbox][value="' + id + '"]');
    await expect(checkbox(api)).toBeVisible();
    await expect(checkbox(tests)).toBeVisible();
    await expect(checkbox(unassigned)).toBeVisible();
    await expect(checkbox(other)).toHaveCount(0);
    await expect(checkbox(linked)).toHaveCount(0);
    await p.locator("#linkTaskSearch").fill("API");
    await expect(checkbox(api)).toBeVisible();
    await expect(checkbox(tests)).toHaveCount(0);
    await p.locator("#linkTaskSearch").fill("");
    await checkbox(api).check();
    await checkbox(tests).check();
    await screenshot("03-session-link");
    const beforeBulkOrder = order();
    await p.locator("[data-action=confirmLinkTasks]").click();
    await expect(modal).not.toBeVisible();
    await expect
      .poll(() => [task(api).sessionId, task(tests).sessionId])
      .toEqual([sessions[0].id, sessions[0].id]);
    assert.deepEqual(order(), beforeBulkOrder);
    await expect(row(api)).toBeVisible();
    await expect(row(tests)).toBeVisible();

    await p.locator("[data-action=linkTasks]").click();
    await checkbox(unassigned).check();
    await p.locator("[data-action=confirmLinkTasks]").click();
    await expect.poll(() => task(unassigned).sessionId).toBe(sessions[0].id);
    assert.equal(task(unassigned).projectId, projects[0].id);

    // A rejected batch must not apply its otherwise valid first item.
    const original = task(added.id);
    const rejected = await p.evaluate(
      (args) => window.hub.call("linkTasks", args),
      {
        sessionId: sessions[0].id,
        projectId: projects[0].id,
        tasks: [
          { id: original.id, expectedRevision: original.revision },
          { id: other, expectedRevision: task(other).revision },
        ],
      },
    );
    assert.equal(rejected.ok, false);
    assert.deepEqual(task(original.id), original);
    const conflict = await p.evaluate(
      (args) => window.hub.call("linkTasks", args),
      {
        sessionId: sessions[0].id,
        projectId: projects[0].id,
        tasks: [{ id: original.id, expectedRevision: original.revision - 1 }],
      },
    );
    assert.equal(conflict.ok, false);
    assert.deepEqual(task(original.id), original);
    await app.close();
    app = null;
    await start();
    await tasksView();
    await p.locator("#taskProjectFilter").selectOption(projects[0].id);
    await expect(row(api)).toBeVisible();
    assert.equal(task(api).sessionId, sessions[0].id);
    assert.equal(task(unassigned).projectId, projects[0].id);
    await p.locator('aside [data-id="' + projects[1].id + '"]').click();
    await tasksView();
    await expect(p.locator("#newTaskProject")).toHaveValue(projects[1].id);
    await row(other).locator("[data-action=attachTask]").click();
    await expect(p.locator("#taskSessionSearch")).toBeFocused();
    await p.keyboard.press("Escape");
    await p.locator("#taskProjectFilter").selectOption(projects[0].id);
    await row(api).locator("[data-action=editTask]").click();
    await p.locator("#taskEditProject").selectOption(projects[1].id);
    await p
      .locator('input[name=taskSession][value="' + sessions[1].id + '"]')
      .check();
    // Exercise both choices without opening a native macOS alert.
    await p.evaluate(() => {
      window.confirm = () => false;
    });
    await p.locator("[data-action=saveTask]").click();
    await expect(p.locator("#taskEditDialog")).toBeVisible();
    assert.equal(task(api).sessionId, sessions[0].id);
    await p.evaluate(() => {
      window.confirm = () => true;
    });
    await p.locator("[data-action=saveTask]").click();
    await expect.poll(() => task(api).sessionId).toBe(sessions[1].id);
    assert.equal(task(api).projectId, projects[1].id);
    await expect(row(api)).toHaveCount(0);
    assert.deepEqual(errors, []);
    console.log(
      "PASS task project/session filters, scoped add, searchable link/edit/unlink, bulk association, atomic IPC rejection, order/status retention, restart",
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
