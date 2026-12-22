"use strict";
const { execFile } = require("node:child_process");
const { realpathSync, statSync } = require("node:fs");
const { homedir } = require("node:os");
const { join, isAbsolute } = require("node:path");
const { pathToFileURL } = require("node:url");
// The SDK runs in a separate, network-denied process. Only the selected
// text crosses stdout. Never forward SDK errors or other messages to the UI.
async function readPrompt() {
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const { sdk, cwd, id } = JSON.parse(input);
  const api = await import(sdk);
  const info = await api.getSessionInfo(id, { dir: cwd });
  if (!info?.cwd || realpathSync(info.cwd) !== cwd) throw Error();
  const rows = await api.getSessionMessages(id, { dir: cwd });
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (
      row.type !== "user" ||
      row.session_id !== id ||
      row.parent_tool_use_id ||
      row.parent_agent_id ||
      row.message?.role !== "user"
    )
      continue;
    const content = row.message.content;
    let text;
    if (typeof content === "string") text = content;
    else if (Array.isArray(content)) {
      if (content.some((x) => x.type === "tool_result")) continue;
      text = content
        .filter((x) => x.type === "text" && typeof x.text === "string")
        .map((x) => x.text)
        .join("\n");
    }
    if (typeof text !== "string" || !text.trim()) continue;
    if (
      /^\s*<(?:local-command-[\w-]+|command-name|system-reminder|task-notification|teammate-message|tool-result|notification|session-start-hook)(?:\s|>)/i.test(
        text,
      )
    )
      continue;
    return Buffer.byteLength(text) <= 1024 * 1024 ? text : null;
  }
  return null;
}
if (require.main === module) {
  readPrompt()
    .then((text) => process.stdout.write(JSON.stringify(text)))
    .catch(() => {
      process.exitCode = 1;
    });
}
exports.claudeLastPrompt = async (session, options = {}) => {
  if (
    !session ||
    !isAbsolute(session.folder || "") ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
      session.nativeId || "",
    )
  )
    throw Error("CLAUDE_PROMPT_SCOPE_INVALID");
  const cwd = realpathSync(session.folder);
  if (!statSync(cwd).isDirectory()) throw Error("CLAUDE_PROMPT_SCOPE_INVALID");
  const sdk = options.sdk || require.resolve("@anthropic-ai/claude-agent-sdk");
  const config =
    options.config ||
    process.env.AWH_CLAUDE_CONFIG_DIR ||
    (process.env.AWH_LOCAL_DIR
      ? join(process.env.AWH_LOCAL_DIR, "claude-config")
      : join(homedir(), ".claude"));
  return new Promise((resolve, reject) => {
    const child = execFile(
      "/usr/bin/sandbox-exec",
      [
        "-p",
        "(version 1)(allow default)(deny network*)",
        options.node || process.env.AWH_NODE_EXECUTABLE || process.execPath,
        __filename,
      ],
      {
        cwd,
        timeout: options.timeout || 30000,
        maxBuffer: 2 * 1024 * 1024,
        env: {
          PATH: "/usr/bin:/bin",
          HOME: homedir(),
          ELECTRON_RUN_AS_NODE: "1",
          CLAUDE_CONFIG_DIR: config,
          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        },
      },
      (error, stdout) => {
        if (error) return reject(Error("CLAUDE_PROMPT_UNAVAILABLE"));
        try {
          const value = JSON.parse(stdout);
          if (value !== null && typeof value !== "string") throw Error();
          resolve(value);
        } catch {
          reject(Error("CLAUDE_PROMPT_INVALID_RESPONSE"));
        }
      },
    );
    child.stdin.on("error", () => {});
    child.stdin.end(
      JSON.stringify({
        sdk: pathToFileURL(sdk).href,
        cwd,
        id: session.nativeId,
      }),
    );
  });
};
