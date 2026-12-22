"use strict";
const { _electron } = require("playwright");
const { expect } = require("@playwright/test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-panel-");
const dir = path.join(root, "data");
const env = {
  ...process.env,
  AWH_LOCAL_DIR: dir,
  AWH_LOCAL_NO_SCAN: "1",
  AWH_CODEX_HOME: root + "/codex",
  AWH_CLAUDE_CONFIG_DIR: root + "/claude",
};
const executablePath = path.resolve(
  process.env.AWH_APP || "dist/AI Work Hub Local.app",
  "Contents/MacOS/AI Work Hub Local",
);
const db = require("../src/store.cjs").openStore(dir);
const projects = [];
for (const [index, name] of ["ストア", "予約サイト", "管理画面"].entries()) {
  const cwd = path.join(root, "project-" + index);
  fs.mkdirSync(cwd);
  db.action("folder", { name, path: cwd });
  projects.push(db.snapshot().projects.find((p) => p.path === cwd));
}
require("../src/discovery.cjs").save(dir, { mode: "registered", paused: [] });
function task(index, title, status) {
  db.action("task", { projectId: projects[index].id, title, status });
}
task(0, "注文メールを確認する", "doing");
task(0, "送料を直す", "todo");

async function run() {
  let app;
  const errors = [];
  try {
    console.log(root);
    app = await _electron.launch({ executablePath, env });
    await expect
      .poll(() => app.windows().some((p) => p.url().endsWith("index.html")), {
        timeout: 30000,
      })
      .toBe(true);
    const main = app.windows().find((p) => p.url().endsWith("index.html"));
    await main.locator("#desktopPanel").click();
    await expect
      .poll(() => app.windows().some((p) => p.url().endsWith("#panel")))
      .toBe(true);
    const panel = app.windows().find((p) => p.url().endsWith("#panel"));
    await panel.waitForLoadState("domcontentloaded");
    panel.on("pageerror", (e) => errors.push(e.message));
    const state = () => panel.evaluate(() => window.desktop.call("state"));
    const group = (name) =>
      panel.locator(".returnGroup").filter({
        has: panel
          .locator('button[data-op="project"]')
          .filter({ hasText: name }),
      });
    const head = (name) => group(name).locator('button[data-op="project"]');
    const order = () =>
      panel.locator(".returnGroup .projectHead strong").allTextContents();

    await expect(panel.locator(".returnGroup")).toHaveCount(1);
    await expect(head("ストア")).toHaveAttribute("aria-expanded", "true");
    await expect(head("ストア")).toContainText("2");
    await expect(group("ストア").locator('[data-op="workPin"]')).toHaveCount(2);
    await panel.screenshot({ path: path.join(root, "panel-single.png") });

    task(1, "予約画面を試す", "doing");
    task(1, "案内文を修正する", "todo");
    await panel.evaluate(() => window.desktop.call("pin", { key: null }));
    await expect(panel.locator(".returnGroup")).toHaveCount(2);
    await expect(head("予約サイト")).toHaveAttribute("aria-expanded", "false");
    await expect(head("予約サイト")).toContainText("予約画面を試す");
    await expect(
      group("予約サイト").locator('[data-op="workPin"]'),
    ).toHaveCount(0);
    const initialOrder = await order();
    const initialPin = (await state()).pin;
    await panel.screenshot({ path: path.join(root, "panel-multiple.png") });
    await head("予約サイト").click();
    await expect(head("予約サイト")).toHaveAttribute("aria-expanded", "true");
    await expect(head("ストア")).toHaveAttribute("aria-expanded", "false");
    assert.deepEqual(await order(), initialOrder);
    assert.equal((await state()).pin, initialPin);
    await panel.screenshot({ path: path.join(root, "panel-switched.png") });
    await state();
    await expect(head("予約サイト")).toHaveAttribute("aria-expanded", "true");

    await panel.locator('[data-op="switchProject"]').click();
    const dialog = panel.locator("dialog[open]");
    const search = dialog.locator('input[type="search"]');
    await expect(dialog).toBeVisible();
    await panel.screenshot({ path: path.join(root, "search.png") });
    await search.fill("管理");
    const emptyProject = dialog
      .locator("button[data-project-id]")
      .filter({ hasText: "管理画面" });
    await expect(dialog.locator("button[data-project-id]")).toHaveCount(1);
    await emptyProject.click();
    await expect(dialog).toBeHidden();
    await expect(
      panel.getByText("戻る作業はありません", { exact: true }),
    ).toBeVisible();
    assert.equal((await state()).pin, initialPin);
    await panel.screenshot({
      path: path.join(root, "panel-empty-project.png"),
    });

    await panel.locator('[data-op="switchProject"]').click();
    await search.fill("予約");
    await dialog
      .locator("button[data-project-id]")
      .filter({ hasText: "予約サイト" })
      .click();
    await expect(head("予約サイト")).toHaveAttribute("aria-expanded", "true");
    const work = group("予約サイト")
      .locator('[data-op="workPin"]')
      .filter({ hasText: "予約画面を試す" });
    await work.click();
    await expect(work).toHaveAttribute("aria-pressed", "true");
    const key = (await state()).choices.find(
      (c) => c.title === "予約画面を試す",
    ).key;
    assert.equal((await state()).pin, key);
    await head("ストア").click();
    assert.equal((await state()).pin, key);
    await head("予約サイト").click();
    await work.click();
    await expect(work).toHaveAttribute("aria-pressed", "false");
    assert.equal((await state()).pin, null);
    for (let i = 0; i < 12; i++) task(0, "長い作業名".repeat(10) + i, "todo");
    await panel.evaluate(() => window.desktop.call("pin", { key: null }));
    await expect(head("ストア")).toContainText("14件");
    await panel.locator('[data-op="switchProject"]').click();
    await search.fill("該当なし");
    await expect(
      dialog.getByText("該当するプロジェクトはありません"),
    ).toBeVisible();
    await search.fill("ストア");
    await search.press("Enter");
    await expect(head("ストア")).toHaveAttribute("aria-expanded", "true");
    await expect(
      group("ストア").locator('[data-op="workPin"]').first(),
    ).toBeInViewport();
    const more = panel.locator('[data-op="moreWork"]');
    await expect(more).toContainText("あと12件を表示");
    await expect(head("予約サイト")).toBeInViewport();
    await panel.screenshot({ path: path.join(root, "compact.png") });
    await more.click();
    await expect(group("ストア").locator('[data-op="workPin"]')).toHaveCount(
      14,
    );
    await expect(panel.locator("footer")).toBeInViewport({ ratio: 1 });
    assert.ok(
      await panel
        .locator(".returnList")
        .evaluate(
          (e) =>
            e.scrollHeight > e.clientHeight && e.scrollWidth === e.clientWidth,
        ),
    );
    await panel.screenshot({ path: path.join(root, "scroll.png") });
    await more.click();
    await expect(group("ストア").locator('[data-op="workPin"]')).toHaveCount(2);
    await expect(head("予約サイト")).toBeInViewport();
    const cwd = projects[0].path;
    for (let i = 1; i <= 8; i++) {
      const id = "panel-session-" + i;
      db.action("inventory", {
        provider: "claude",
        path: cwd,
        items: [{ id, title: "注文履歴の絞り込みを確認 " + i }],
      });
      db.ingest("claude", {
        cwd,
        session_id: id,
        turn_id: "turn",
        hook_event_name: "UserPromptSubmit",
        observation_id: "start-" + i,
      });
      const row = db.snapshot().sessions.find((s) => s.nativeId === id);
      db.action("addNext", {
        id: row.id,
        expectedRevision: row.noteRevision,
        text: "表示条件を確認する".repeat(5),
      });
    }
    await panel.evaluate(() => window.desktop.call("pin", { key: null }));
    const unread = panel.locator(".unread .item");
    await expect(unread).toHaveCount(8);
    await panel.screenshot({ path: path.join(root, "five-unread.png") });
    await expect(unread.nth(4)).toBeInViewport({ ratio: 1 });
    await expect(panel.locator("footer")).toBeInViewport({ ratio: 1 });
    await expect(panel.locator(".returnList")).toBeInViewport();
    await unread.last().scrollIntoViewIfNeeded();
    await expect(unread.last()).toBeInViewport({ ratio: 1 });
    assert.deepEqual(errors, []);
    console.log(
      "PASS panel single and multiple projects, stable order, selection without pin changes, search, empty registered project, pin and unpin, screenshots",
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
