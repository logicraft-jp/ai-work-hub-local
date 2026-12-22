"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { claudeLastPrompt } = require("../src/claude-prompt.cjs");
test("real SDK reads latest user text from anonymous history", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "awh-prompt-"));
  const cwd = fs.realpathSync(root),
    config = path.join(root, "config");
  const id = "11111111-1111-4111-8111-111111111111";
  const project = path.join(
    config,
    "projects",
    cwd.replace(/[^a-zA-Z0-9]/g, "-"),
  );
  fs.mkdirSync(project, { recursive: true });
  const rows = [
    "first",
    "last",
    "<task-notification>automatic</task-notification>",
  ].map((text, i) => ({
    type: "user",
    uuid: `00000000-0000-4000-8000-00000000000${i}`,
    parentUuid: i ? `00000000-0000-4000-8000-00000000000${i - 1}` : null,
    sessionId: id,
    cwd,
    timestamp: new Date(1700000000000 + i * 1000).toISOString(),
    message: { role: "user", content: text },
  }));
  fs.writeFileSync(
    path.join(project, id + ".jsonl"),
    rows.map((x) => JSON.stringify(x)).join("\n") + "\n",
  );
  try {
    assert.equal(
      await claudeLastPrompt({ folder: cwd, nativeId: id }, { config }),
      "last",
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("rejects cwd mismatch and ignores tool messages", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "awh-prompt-")),
    cwd = fs.realpathSync(root),
    sdk = path.join(root, "sdk.mjs");
  const session = {
    folder: cwd,
    nativeId: "11111111-1111-4111-8111-111111111111",
  };
  try {
    fs.writeFileSync(
      sdk,
      `export async function getSessionInfo(){return {cwd:'/'};} export async function getSessionMessages(){throw Error();}`,
    );
    await assert.rejects(
      claudeLastPrompt(session, { sdk, config: root }),
      /UNAVAILABLE/,
    );
    fs.writeFileSync(
      sdk,
      `export async function getSessionInfo(){return {cwd:${JSON.stringify(cwd)}};} export async function getSessionMessages(){return [{type:'user',session_id:${JSON.stringify(session.nativeId)},message:{role:'user',content:[{type:'tool_result',content:'private'}]}}];}`,
    );
    assert.equal(await claudeLastPrompt(session, { sdk, config: root }), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
