"use strict";
const { _electron } = require("playwright");
const { expect } = require("@playwright/test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-prompt-");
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
const id = "11111111-2222-4333-8444-555555555555";
const claudeId = "11111111-1111-4111-8111-111111111111";
const folder = cwd;
const claudeFolder = path.join(
  env.AWH_CLAUDE_CONFIG_DIR,
  "projects",
  cwd.replace(/[^a-zA-Z0-9]/g, "-"),
);
fs.mkdirSync(claudeFolder, { recursive: true });
const history = path.join(claudeFolder, claudeId + ".jsonl");
function writeClaude(text) {
  const messages = [
    "以前の指示",
    text,
    "<task-notification>自動通知</task-notification>",
  ].map((content, i) => ({
    type: "user",
    uuid: `00000000-0000-4000-8000-00000000000${i}`,
    parentUuid: i ? `00000000-0000-4000-8000-00000000000${i - 1}` : null,
    sessionId: claudeId,
    cwd,
    timestamp: new Date(1700000000000 + i * 1000).toISOString(),
    message: { role: "user", content },
  }));
  fs.writeFileSync(history, messages.map(JSON.stringify).join("\n") + "\n");
}
const prompt = "表の書式を確認して\n<img src=x> & 長文" + "例".repeat(220);
writeClaude(prompt);
fs.mkdirSync(path.join(env.AWH_CODEX_HOME, "sessions/2026/12/22"), {
  recursive: true,
});
const rows = [
  {
    timestamp: "2026-12-22T00:00:00Z",
    type: "session_meta",
    payload: {
      id,
      timestamp: "2026-12-22T00:00:00Z",
      cwd: folder,
      originator: "codex_cli_rs",
      cli_version: "0.179.0",
      source: "cli",
      model_provider: "openai",
    },
  },
  {
    timestamp: "2026-12-22T00:00:01Z",
    type: "event_msg",
    payload: {
      type: "task_started",
      turn_id: "turn1",
      model_context_window: 100000,
      collaboration_mode_kind: "default",
    },
  },
  {
    timestamp: "2026-12-22T00:00:01Z",
    type: "response_item",
    payload: {
      type: "message",
      role: "user",
      content: [{ type: "input_text", text: "匿名の最後の依頼" }],
    },
  },
  {
    timestamp: "2026-12-22T00:00:01Z",
    type: "event_msg",
    payload: {
      type: "user_message",
      message: "匿名の最後の依頼",
      images: [],
      local_images: [],
      text_elements: [],
    },
  },
];
fs.writeFileSync(
  path.join(
    env.AWH_CODEX_HOME,
    "sessions/2026/12/22/rollout-2026-12-22T00-00-00-" + id + ".jsonl",
  ),
  rows.map(JSON.stringify).join("\n") + "\n",
);
for (const [provider, nativeId, title] of [
  ["codex", id, "文章の校正"],
  ["claude", claudeId, "表の確認"],
]) {
  db.action("inventory", {
    provider,
    path: cwd,
    items: [{ id: nativeId, title, updatedAt: Date.now() }],
  });
}
async function run() {
  const app = await _electron.launch({ executablePath, env });
  try {
    const find = () =>
      app.windows().find((p) => p.url().endsWith("index.html"));
    await expect.poll(() => !!find()).toBe(true);
    const page = find();
    page.setDefaultTimeout(7000);
    await page.locator('[data-id="all"]').click();
    page.on("pageerror", (e) => console.log(e.message));
    const select = (title) =>
      page.locator(".row .session").filter({ hasText: title }).click();
    const read = (args) =>
      page.evaluate((a) => window.hub.call("lastPrompt", a), args);
    const snap = db.snapshot(),
      project = snap.projects[0].id;
    const sid = snap.sessions.find((s) => s.provider === "claude").id;
    assert.deepEqual(await read({ id: sid, folder: cwd }), { ok: false });
    assert.equal((await read({ id: "missing" })).value, null);
    await select("表の確認");
    await expect(page.locator(".promptPreview")).toBeVisible({
      timeout: 12000,
    });
    await page.locator(".promptPreview").click();
    await expect(page.locator(".promptBody")).toHaveText(prompt);
    await expect(page.locator("#lastPrompt img")).toHaveCount(0);
    await page.screenshot({ path: root + "/prompt.png" });
    await select("文章の校正");
    await expect(page.locator(".promptBody")).toHaveText("匿名の最後の依頼", {
      timeout: 15000,
    });
    await select("表の確認");
    await expect(page.locator(".promptPreview")).toBeVisible();
    writeClaude("送信後の最新の指示");
    db.ingest("claude", {
      cwd,
      session_id: claudeId,
      hook_event_name: "UserPromptSubmit",
      turn_id: "turn-2",
      timestamp: new Date().toISOString(),
    });
    await expect(page.locator(".promptBody")).toHaveText("送信後の最新の指示", {
      timeout: 10000,
    });
    fs.unlinkSync(history);
    await page.locator('[data-action="reloadPrompt"]').click();
    await expect(page.locator(".promptEmpty")).toBeVisible();
    writeClaude(prompt);
    await page.locator('[data-action="reloadPrompt"]').click();
    await expect(page.locator(".promptPreview")).toBeVisible();
    await page.evaluate(
      (id) => window.hub.call("toggleProject", { id }),
      project,
    );
    await expect(page.locator("#lastPrompt")).toHaveCount(0);
    assert.equal((await read({ id: sid })).value, null);
    assert(
      !fs.readFileSync(db.filename).includes(Buffer.from("表の書式を確認して")),
    );
    console.log("PASS prompt", root);
  } finally {
    await app.close();
    db.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
