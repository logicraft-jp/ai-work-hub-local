"use strict";
const { _electron } = require("playwright"),
  { expect } = require("@playwright/test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-grouping-"),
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
for (const folder of [cwd, cwd + "/first", cwd + "/second"])
  fs.mkdirSync(folder, { recursive: true });
const db = require("../src/store.cjs").openStore(dir),
  title = "一覧の表示を確認する",
  sharedId = "claude-shared-session",
  folders = [cwd, cwd + "/first", cwd + "/second"],
  codexIds = ["samehead-11111111", "samehead-22222222"];
db.action("folder", { name: "見本プロジェクト", path: cwd });
require("../src/discovery.cjs").save(dir, { mode: "registered", paused: [] });
for (const [index, folder] of folders.entries()) {
  db.action("inventory", {
    provider: "claude",
    path: folder,
    items: [{ id: sharedId, ...(index === 0 ? { title } : {}) }],
  });
}
db.action("inventory", {
  provider: "claude",
  path: cwd,
  items: [{ id: "claude-separate-session", title }],
});
db.action("inventory", {
  provider: "codex",
  path: cwd,
  items: codexIds.map((id, index) => ({
    id,
    updatedAt: Date.UTC(2026, 11, 1, 10, index),
  })),
});
db.action("inventory", {
  provider: "codex",
  path: cwd,
  items: [
    { id: "parent", title: "親の作業", kind: "normal" },
    { id: "child", title: "子の調査", kind: "subagent", parentId: "parent" },
    {
      id: "grandchild",
      title: "孫の確認",
      kind: "subagent",
      parentId: "child",
    },
    {
      id: "orphan",
      title: "親が未取得の作業",
      kind: "subagent",
      parentId: "missing-parent",
    },
    { id: "command", title: "単発コマンド", kind: "exec" },
  ],
});
const member = db.snapshot().sessions.find((s) => s.nativeId === sharedId);
const session = (id) => db.snapshot().sessions.find((s) => s.nativeId === id);
assert.equal(
  db.snapshot().sessions.length,
  9,
  "ingestion must store each conversation once",
);
db.action("note", {
  id: member.id,
  expectedRevision: member.noteRevision,
  free: "フォルダを移動しても保持するメモ",
});
const before = db.snapshot();
async function run() {
  console.log(root);
  const app = await _electron.launch({ executablePath, env }),
    errors = [];
  try {
    const p = await app.firstWindow();
    p.setDefaultTimeout(8000);
    p.on("pageerror", (error) => errors.push(error.message));
    await p.context().setOffline(true);
    await p.locator("aside").waitFor();
    await p.locator("aside [data-action=nav][data-id=all]").click();
    await expect(p.locator(".session")).toHaveCount(6);
    // A separate conversation with the same title must stay separate.
    await expect(
      p.locator(".session b").filter({ hasText: title }),
    ).toHaveCount(2);
    const row = (id) => p.locator('.session[data-id="' + session(id).id + '"]');
    for (const id of codexIds) {
      await expect(row(id).locator("b")).toContainText("project");
      await expect(row(id).locator("b")).toContainText("2026");
      await expect(row(id).locator("b")).not.toContainText(id.slice(-8));
    }
    const toggle = (id) =>
      p.locator(
        '[data-action=toggleChildren][data-id="' + session(id).id + '"]',
      );
    await expect(row("child")).toHaveCount(0);
    await expect(row("grandchild")).toHaveCount(0);
    await expect(row("orphan")).toBeVisible();
    await expect(row("command")).toHaveCount(0);
    await toggle("parent").click();
    await expect(row("child")).toBeVisible();
    await toggle("child").click();
    await expect(row("grandchild")).toBeVisible();
    await toggle("parent").click();
    await expect(row("child")).toHaveCount(0);
    await p.locator("#query").fill("孫の確認");
    await expect(row("grandchild")).toBeVisible();
    await p.locator("#query").fill("");
    await expect(row("grandchild")).toHaveCount(0);
    await p.locator("#showExec").check();
    await expect(row("command")).toBeVisible();
    await p.reload();
    await p.locator("aside").waitFor();
    await p.locator("aside [data-action=nav][data-id=all]").click();
    await expect(p.locator("#showExec")).toBeChecked();
    await expect(row("command")).toBeVisible();
    await p.locator("#showExec").uncheck();
    await expect(row("command")).toHaveCount(0);
    await p.locator('.session[data-id="' + member.id + '"]').click();
    await expect(p.locator("#free")).toHaveValue(
      "フォルダを移動しても保持するメモ",
    );
    await expect(p.locator("article h1")).toHaveText(title);
    await p.screenshot({ path: root + "/unified.png" });
    assert.deepEqual(
      db.snapshot(),
      before,
      "viewing must preserve unified records and notes",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS unified ingestion, same-title separation, folder and date fallback, nested children, orphan visibility, search, exec toggle and preference persistence, unified notes, unchanged database, offline",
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
