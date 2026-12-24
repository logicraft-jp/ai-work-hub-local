"use strict";
const { _electron } = require("playwright");
const { expect } = require("@playwright/test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-mini-");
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
task(1, "予約画面を試す", "doing");
task(1, "案内文を修正する", "todo");
task(2, "集計表を確認する", "todo");
db.action("inventory", {
  provider: "claude",
  path: projects[0].path,
  items: [{ id: "mini-note", title: "配送の見直し" }],
});
const session = db.snapshot().sessions[0];
db.action("addNext", {
  id: session.id,
  expectedRevision: session.noteRevision,
  text: "離島の条件を調べる",
});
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
    let main = app.windows().find((p) => p.url().endsWith("index.html"));
    main.on("pageerror", (e) => errors.push(e.message));
    await main.locator("#desktopPanel").click();
    await expect
      .poll(() => app.windows().some((p) => p.url().endsWith("#panel")))
      .toBe(true);
    const panel = app.windows().find((p) => p.url().endsWith("#panel"));
    await panel.waitForLoadState("domcontentloaded");
    await panel.evaluate(() => window.desktop.call("mini", { enabled: true }));
    await expect
      .poll(() => app.windows().some((p) => p.url().endsWith("#mini")))
      .toBe(true);
    const mini = app.windows().find((p) => p.url().endsWith("#mini"));
    await mini.waitForLoadState("domcontentloaded");
    mini.on("pageerror", (e) => errors.push(e.message));
    await app.evaluate(({ shell }) => {
      globalThis.miniExternalUrls = [];
      shell.openExternal = async (url) => globalThis.miniExternalUrls.push(url);
    });
    const state = () => mini.evaluate(() => window.desktop.call("state"));
    const initial = await state();
    assert.equal(initial.groups.length, 3);
    assert.equal(
      initial.groups.reduce((n, g) => n + g.items.length, 0),
      6,
    );
    await expect(mini.locator(".miniCount")).toHaveText("3プロジェクト · 6件");
    await expect(mini.locator(".miniGroup")).toHaveCount(3);
    for (const [index, group] of initial.groups.entries()) {
      const el = mini.locator(".miniGroup").nth(index);
      await expect(el.locator(".projectHead")).toContainText(group.project);
      await expect(el.locator(".title")).toHaveCount(
        index === 0 ? group.items.length : 1,
      );
      if (group.items.length > 1)
        await expect(el.locator("[data-op=group]")).toHaveAttribute(
          "aria-expanded",
          String(index === 0),
        );
    }
    const todoOnly = initial.groups.find((g) => g.projectId === projects[2].id);
    assert.ok(todoOnly);
    assert.equal(todoOnly.items[0].title, "集計表を確認する");
    await mini.screenshot({ path: path.join(root, "mini-initial.png") });

    const multiIndex = initial.groups.findIndex(
      (g, i) => i > 0 && g.items.length > 1,
    );
    assert.ok(multiIndex > 0);
    const group = mini.locator(".miniGroup").nth(multiIndex);
    await group.locator("[data-op=group]").click();
    await expect(group.locator(".title")).toHaveCount(
      initial.groups[multiIndex].items.length,
    );
    await group.locator("[data-op=group]").click();
    await expect(group.locator(".title")).toHaveCount(1);
    await group.locator("[data-op=group]").click();
    await mini.evaluate(() => window.desktop.call("state"));
    await expect(group.locator("[data-op=group]")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await mini.screenshot({ path: path.join(root, "mini-groups-open.png") });
    await mini.locator("[data-op=fold]").click();
    await expect(mini.locator(".miniGroup")).toHaveCount(0);
    await mini.screenshot({ path: path.join(root, "mini-folded.png") });
    await mini.locator("[data-op=fold]").click();
    await expect(mini.locator(".miniGroup")).toHaveCount(3);
    await expect(group.locator("[data-op=group]")).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    const pin = todoOnly.items[0];
    await mini.locator(".picker select").selectOption(pin.key);
    await expect.poll(async () => (await state()).focus.key).toBe(pin.key);
    await expect(mini.locator(".miniGroup")).toHaveCount(3);
    for (const name of ["ストア", "予約サイト", "管理画面"])
      await expect(
        mini.locator(".projectHead").filter({ hasText: name }),
      ).toHaveCount(1);
    assert.equal(
      (await state()).groups.reduce((n, g) => n + g.items.length, 0),
      6,
    );
    await mini.screenshot({ path: path.join(root, "mini-pinned.png") });
    await assert.rejects(
      mini.evaluate(() =>
        window.desktop.call("fold", { folded: false, height: -1 }),
      ),
      /拒否/,
    );
    await assert.rejects(
      panel.evaluate(() => window.desktop.call("fold", { folded: true })),
      /拒否/,
    );
    for (let i = 0; i < 18; i++) task(0, "配送先を確認する " + i, "todo");
    await mini.evaluate(() => window.desktop.call("pin", { key: null }));
    await expect(mini.locator(".miniCount")).toHaveText("3プロジェクト · 24件");
    await expect.poll(() => mini.evaluate(() => innerHeight)).toBe(480);
    const list = mini.locator(".miniList");
    await list.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    assert.ok(await list.evaluate((el) => el.scrollTop > 0));
    await expect(mini.locator("header")).toBeInViewport();
    await expect(mini.locator(".miniGroup").last()).toBeInViewport();
    await mini.locator(".picker select").selectOption(pin.key);
    await expect.poll(async () => (await state()).pin).toBe(pin.key);
    const status = mini.getByRole("combobox", { name: pin.title + "の状態" });
    const change = (page, args) =>
      page.evaluate((data) => window.desktop.call("taskStatus", data), args);
    const args = { key: pin.key, revision: pin.revision, status: "done" };
    await assert.rejects(change(panel, args), /拒否/);
    await assert.rejects(change(mini, { ...args, status: "invalid" }), /拒否/);
    const note = initial.choices.find((item) => item.key.startsWith("next:"));
    await assert.rejects(
      change(mini, { ...args, key: note.key }),
      /更新されています/,
    );
    await status.selectOption("doing");
    await expect.poll(async () => (await state()).focus.status).toBe("doing");
    await assert.rejects(change(mini, args), /更新されています/);
    await expect(status).toHaveAttribute("data-kind", "進行中");
    await status.selectOption("todo");
    await expect(status).toHaveAttribute("data-kind", "未着手");
    await status.selectOption("done");
    await expect(status).toHaveCount(0);
    assert.equal((await state()).pin, null);
    const last = db.snapshot().tasks.at(-1);
    assert.equal(last.title, pin.title);
    assert.equal(last.status, "done");
    // Opening a related work item uses the Hub detail, including read sessions.
    db.action("inventory", {
      provider: "codex",
      path: projects[0].path,
      items: [
        { id: "11111111-1111-4111-8111-111111111111", title: "配送条件の整理" },
        { id: "mini-other", title: "別の確認作業" },
      ],
    });
    const target = db
      .snapshot()
      .sessions.find((s) => s.title === "配送条件の整理");
    const other = db
      .snapshot()
      .sessions.find((s) => s.nativeId === "mini-other");
    const linkedId = db.action("task", {
      projectId: projects[0].id,
      sessionId: target.id,
      title: "配送条件をまとめる",
      status: "doing",
    }).id;
    const linkedKey = "task:" + linkedId;
    const openArgs = { key: linkedKey, id: target.id };
    const openWork = (page, args) =>
      page.evaluate(
        (data) => window.desktop.call("openWorkSession", data),
        args,
      );
    await mini.evaluate(
      (key) => window.desktop.call("pin", { key }),
      linkedKey,
    );
    const linkedButton = mini.locator(
      '[data-op=openWorkSession][data-key="' + linkedKey + '"]',
    );
    await expect(linkedButton).toHaveText(/配送条件をまとめる/);
    await expect(
      mini.locator(`[data-open-desktop="${target.id}"]`),
    ).toBeVisible();
    await expect(
      mini.locator(".miniItem .title").filter({ hasText: "送料を直す" }),
    ).toBeVisible();
    await expect(
      mini
        .locator(".miniItem")
        .filter({ hasText: "送料を直す" })
        .locator("[data-op=openWorkSession]"),
    ).toHaveCount(0);
    await assert.rejects(openWork(panel, openArgs), /拒否/);
    await assert.rejects(openWork(mini, { ...openArgs, key: "task:missing" }));
    await assert.rejects(openWork(mini, { ...openArgs, id: other.id }));
    const unlinked = (await state()).choices.find(
      (c) => c.title === "送料を直す",
    );
    await assert.rejects(openWork(mini, { key: unlinked.key, id: target.id }));

    const beforeTask = db.snapshot().tasks.find((t) => t.id === linkedId);
    db.action("markUnread", { id: target.id });
    db.action("markUnread", { id: other.id });
    await main.locator('nav [data-id="all"]').click();
    await main.locator("#query").fill("見つからない検索");
    await main.locator("#filter").selectOption("claude");
    await linkedButton.click();
    await expect(main.locator("main.detail article h1")).toHaveText(
      "配送条件の整理",
    );
    await expect(main.locator("#query")).toHaveValue("");
    await expect(main.locator("#filter")).toHaveValue("");
    await expect(main.locator("main.detail article h1")).toBeFocused();
    await expect
      .poll(() => db.snapshot().sessions.find((s) => s.id === target.id).unread)
      .toBe(false);
    assert.equal(
      db.snapshot().sessions.find((s) => s.id === other.id).unread,
      true,
    );
    assert.equal((await state()).pin, linkedKey);
    assert.deepEqual(
      db.snapshot().tasks.find((t) => t.id === linkedId),
      beforeTask,
    );
    await main.screenshot({ path: path.join(root, "mini-detail-normal.png") });
    await mini.screenshot({ path: path.join(root, "mini-detail-links.png") });

    // Keyboard activation also opens a next memo whose session is already read.
    const noteButton = mini.locator(
      '[data-op=openWorkSession][data-key="' + note.key + '"]',
    );
    await expect(noteButton).toHaveText(/離島の条件を調べる/);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().endsWith("index.html"))
        .setSize(480, 600),
    );
    await main.locator('[data-action="back"]').click();
    await expect(main.locator("main.detail article h1")).toHaveCount(0);
    await noteButton.focus();
    await noteButton.press("Enter");
    await expect(main.locator("main.detail article h1")).toHaveText(
      "配送の見直し",
    );
    await expect(main.locator("main.detail article h1")).toBeFocused();
    await main.screenshot({ path: path.join(root, "mini-detail-narrow.png") });
    await main.locator('[data-action="back"]').click();
    await expect(main.locator(".listhead h1")).toContainText("すべて");

    await main.close();
    await linkedButton.click();
    await expect
      .poll(() => app.windows().some((p) => p.url().endsWith("index.html")))
      .toBe(true);
    main = app.windows().find((p) => p.url().endsWith("index.html"));
    main.on("pageerror", (e) => errors.push(e.message));
    await expect(main.locator("main.detail article h1")).toHaveText(
      "配送条件の整理",
    );
    await expect(main.locator("main.detail article h1")).toBeFocused();
    assert.equal((await state()).pin, linkedKey);
    assert.deepEqual(
      db.snapshot().tasks.find((t) => t.id === linkedId),
      beforeTask,
    );
    assert.deepEqual(await app.evaluate(() => globalThis.miniExternalUrls), []);

    // A stale association must never open the session formerly linked to a task.
    db.action("task", {
      id: linkedId,
      expectedRevision: beforeTask.revision,
      projectId: projects[0].id,
      sessionId: other.id,
    });
    await assert.rejects(openWork(mini, openArgs));
    assert.deepEqual(errors, []);
    console.log(
      "PASS grouped mini, task status, Hub detail links, read isolation, keyboard, recreated main, IPC rejection and screenshots",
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
