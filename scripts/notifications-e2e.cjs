"use strict";
const { _electron } = require("playwright");
const { expect } = require("@playwright/test");
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-notification-e2e-");
const dir = root + "/data",
  cwd = root + "/project";
fs.mkdirSync(cwd);
const db = require("../src/store.cjs").openStore(dir);
const project = db.action("folder", { name: "見本プロジェクト", path: cwd });
require("../src/discovery.cjs").save(dir, { mode: "registered", paused: [] });
let sequence = 0;
function event(provider, kind, extra = {}) {
  return db.ingest(provider, {
    cwd,
    session_id: provider + "-one",
    turn_id: "turn-1",
    hook_event_name: kind,
    observation_id: "event-" + sequence++,
    ...extra,
  });
}
event("codex", "UserPromptSubmit");
async function run() {
  const app = await _electron.launch({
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
  try {
    const page = await app.firstWindow();
    await page.locator("aside").waitFor();
    await app.evaluate(({ Notification }) => {
      global.notificationTest = [];
      Notification.isSupported = () => true;
      Notification.prototype.show = function () {
        global.notificationTest.push(this);
      };
      Notification.prototype.close = function () {};
    });
    const bodies = () =>
      app.evaluate(() => global.notificationTest.map((n) => n.body));
    assert.deepEqual(await bodies(), []);
    event("codex", "PermissionRequest");
    event("codex", "Stop");
    event("codex", "SessionEnd");
    event("claude", "UserPromptSubmit");
    event("claude", "Stop");
    event("claude", "SessionEnd");
    await expect
      .poll(bodies)
      .toEqual([
        "Codex · 承認待ち",
        "Codex · 応答完了",
        "Codex · 終了",
        "Claude Code · 処理中",
        "Claude Code · 応答完了",
        "Claude Code · 終了",
      ]);
    await app.evaluate(() => global.notificationTest[3].emit("click"));
    await expect(page.locator(".row.current .session")).toHaveCount(1);
    await expect(page.locator(".row.current .session")).toContainText(
      "Claude Code",
    );
    require("../src/discovery.cjs").save(dir, {
      mode: "registered",
      paused: [project.id],
    });
    event("codex", "UserPromptSubmit", { turn_id: "turn-2" });
    await page.waitForTimeout(750);
    assert.equal((await bodies()).length, 6);
    console.log(
      "PASS notification capture, short transitions, startup suppression, click and pause",
    );
  } finally {
    await app.close();
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
