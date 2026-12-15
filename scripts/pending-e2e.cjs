"use strict";
const { _electron } = require("playwright"),
  { expect } = require("@playwright/test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-pending-"),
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
let sequence = 0;
function event(provider, id, kind) {
  db.ingest(provider, {
    cwd,
    session_id: id,
    turn_id: "turn-1",
    hook_event_name: kind,
    timestamp: new Date(Date.now() + sequence++).toISOString(),
    observation_id: "pending-event-" + sequence,
  });
}
function session(id) {
  return db.snapshot().sessions.find((s) => s.nativeId === id);
}
for (const id of ["old-running", "old-stopped", "with-note"]) {
  event("codex", id, "UserPromptSubmit");
}
event("codex", "old-stopped", "Stop");
event("codex", "with-note", "Stop");
db.action("note", {
  id: session("with-note").id,
  expectedRevision: 0,
  free: "利用者が残したメモ",
});
event("claude", "claude-hook", "UserPromptSubmit");
event("claude", "claude-hook", "Stop");
db.action("inventory", {
  provider: "codex",
  path: cwd,
  items: [{ id: "history-session", title: "履歴の会話", archived: false }],
});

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
    const nav = (id) =>
        p.locator('aside [data-action=nav][data-id="' + id + '"]'),
      row = (id) => p.locator('.session[data-id="' + session(id).id + '"]'),
      running = p.locator("header [data-action=runningAI][data-id=codex]");
    await nav("all").click();
    await expect(p.locator("#showPendingCodex")).not.toBeChecked();
    await expect(row("old-running")).toHaveCount(0);
    await expect(row("old-stopped")).toHaveCount(0);
    await expect(row("with-note")).toBeVisible();
    await expect(row("claude-hook")).toBeVisible();
    await expect(row("history-session")).toBeVisible();
    await expect(running).toHaveCount(0);
    await expect(p.locator(".session")).toHaveCount(3);
    await expect(nav("review").locator("small")).toHaveText("2");
    await expect(nav("unread").locator("small")).toHaveText("2");

    event("codex", "new-running", "UserPromptSubmit");
    event("codex", "new-stopped", "UserPromptSubmit");
    event("codex", "new-stopped", "Stop");
    await p.reload();
    await nav("all").click();
    await expect(p.locator(".session")).toHaveCount(3);
    await expect(running).toHaveCount(0);
    await p.locator("#query").fill("project");
    for (const id of [
      "old-running",
      "old-stopped",
      "new-running",
      "new-stopped",
    ])
      await expect(row(id)).toHaveCount(0);
    await p.locator("#query").fill("");
    await p.locator("#showPendingCodex").check();
    await expect(p.locator(".session")).toHaveCount(7);
    await expect(running).toContainText("2");
    await expect(nav("review").locator("small")).toHaveText("4");
    await expect(nav("unread").locator("small")).toHaveText("6");
    for (const id of [
      "old-running",
      "old-stopped",
      "new-running",
      "new-stopped",
    ])
      await expect(row(id)).toBeVisible();
    await p.locator("#showPendingCodex").uncheck();
    await expect(p.locator(".session")).toHaveCount(3);
    await expect(running).toHaveCount(0);

    // An inventory response can confirm a session without a title or date.
    db.action("inventory", {
      provider: "codex",
      path: cwd,
      items: [{ id: "new-running", archived: false }],
    });
    await p.reload();
    await nav("all").click();
    await expect(row("new-running")).toBeVisible();
    await expect(row("new-stopped")).toHaveCount(0);
    await expect(running).toContainText("1");
    await expect(p.locator(".session")).toHaveCount(4);
    await row("with-note").click();
    await expect(p.locator("#free")).toHaveValue("利用者が残したメモ");
    await p.screenshot({ path: root + "/pending.png" });
    assert.equal(
      db.snapshot().sessions.length,
      7,
      "hidden records must remain stored",
    );
    assert.equal(session("old-stopped").resultRevision, 1);
    assert.equal(session("new-stopped").resultRevision, 1);
    assert.deepEqual(errors, []);
    console.log(
      "PASS existing and new hook-only Codex hidden from lists, search, unread and running counts; optional display; later history confirmation; note and Claude preservation; stored records preserved; offline",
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
