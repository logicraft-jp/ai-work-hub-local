"use strict";
const { _electron } = require("playwright"),
  { expect } = require("@playwright/test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-task-order-"),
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
const session = db.snapshot().sessions[0];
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

const a = db.action("task", {
  title: "関連 A",
  sessionId: session.id,
  projectId: session.projectId,
}).id;
const b = db.action("task", {
  title: "関連 B",
  sessionId: session.id,
  projectId: session.projectId,
}).id;
const other = db.action("task", { title: "独立タスク" }).id;
const c = db.action("task", {
  title: "関連 C",
  sessionId: session.id,
  projectId: session.projectId,
}).id;
const order = () => db.snapshot().tasks.map((t) => t.id);
const row = (id) => p.locator('.task[data-task-id="' + id + '"]');
const grip = (id) => row(id).locator("button.taskGrip");
async function drag(from, to, after = false, cancel = false) {
  // A change notification may replace the rows before the pointer goes down.
  await expect(async () => {
    await grip(from).scrollIntoViewIfNeeded();
    await row(to).scrollIntoViewIfNeeded();
  }).toPass({ timeout: 4000 });
  const [source, target] = await p.evaluate(
    ([from, to]) => [
      document
        .getElementById("grip-" + from)
        .getBoundingClientRect()
        .toJSON(),
      document
        .getElementById("grip-" + to)
        .closest(".task")
        .getBoundingClientRect()
        .toJSON(),
    ],
    [from, to],
  );
  await p.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await p.mouse.down();
  await p.mouse.move(
    target.x + target.width / 2,
    target.y + target.height * (after ? 0.8 : 0.2),
    { steps: 12 },
  );
  await expect(row(to)).toHaveClass(after ? /dropAfter/ : /dropBefore/);
  if (cancel) {
    await p.screenshot({ path: root + "/drag.png" });
    await p.keyboard.press("Escape");
  }
  await p.mouse.up();
}
async function run() {
  console.log(root);
  try {
    await start();
    await p.locator("aside [data-id=tasks]").click();
    assert.deepEqual(order(), [c, other, b, a]);
    await drag(a, c);
    await expect.poll(order).toEqual([a, c, other, b]);
    await expect(p.locator(".task").first()).toHaveAttribute("data-task-id", a);
    await drag(b, a, false, true);
    assert.deepEqual(order(), [a, c, other, b]);
    await drag(a, b, true);
    await expect.poll(order).toEqual([c, other, b, a]);
    await expect(p.locator(".task").last()).toHaveAttribute("data-task-id", a);
    await drag(a, c);
    await expect(p.locator(".task").first()).toHaveAttribute("data-task-id", a);
    await grip(a).focus();
    await p.keyboard.press("ArrowDown");
    await expect.poll(order).toEqual([c, a, other, b]);
    await expect(grip(a)).toBeFocused();
    const old = order();
    const rejected = await p.evaluate(
      (ids) =>
        window.hub.call("reorderTasks", {
          sessionId: null,
          expectedIds: [...ids].reverse(),
          ids,
        }),
      old,
    );
    assert.equal(rejected.ok, false);
    assert.deepEqual(order(), old);
    await p.locator("aside [data-id=all]").click();
    await p.locator('.session[data-id="' + session.id + '"]').click();
    await p.locator("main.detail").waitFor();
    await drag(b, c);
    await expect.poll(order).toEqual([b, c, other, a]);
    await expect(p.locator(".task")).toHaveCount(3);
    await p.setViewportSize({ width: 480, height: 700 });
    await grip(a).scrollIntoViewIfNeeded();
    await expect(grip(a)).toBeVisible();
    await p.screenshot({ path: root + "/related-narrow.png" });
    await grip(a).press("ArrowUp");
    await expect.poll(order).toEqual([b, a, other, c]);
    await expect(p.locator(".task").last()).toHaveAttribute("data-task-id", c);
    await expect(grip(a)).toBeFocused();
    await grip(a).press("ArrowDown");
    await expect.poll(order).toEqual([b, c, other, a]);
    await row(b).locator("select").selectOption("done");
    await expect.poll(order).toEqual([c, other, a, b]);
    await expect(p.locator(".task").last()).toHaveAttribute("data-task-id", b);
    await expect(row(b).locator(".done")).toBeVisible();
    await grip(b).scrollIntoViewIfNeeded();
    await p.screenshot({ path: root + "/completed-related.png" });
    await app.close();
    app = null;
    await start();
    await p.locator("aside [data-id=tasks]").click();
    await expect.poll(order).toEqual([c, other, a, b]);
    await expect(p.locator(".task")).toHaveCount(4);
    await expect(row(b).locator("select")).toHaveValue("done");
    await row(other).locator("select").selectOption("done");
    await expect.poll(order).toEqual([c, a, b, other]);
    await expect(p.locator(".task").last()).toHaveAttribute(
      "data-task-id",
      other,
    );
    await p.screenshot({ path: root + "/completed-list.png" });
    const visible = await p
      .locator(".task")
      .evaluateAll((rows) => rows.map((r) => r.dataset.taskId));
    assert.deepEqual(visible, order());
    assert.deepEqual(errors, []);
    console.log(
      "PASS task drag, cancel, keyboard, focus, scoped order, completion, conflict, narrow, restart",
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
