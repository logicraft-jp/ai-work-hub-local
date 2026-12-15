"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  http = require("node:http");
const { execFile } = require("node:child_process");
const root =
  process.env.AWH_PROBE_ROOT ||
  fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "awh-local-native-")));
const cwd = path.join(root, "project"),
  data = path.join(root, "data"),
  config = path.join(root, "claude-config");
for (const dir of [cwd, config, data, path.join(root, "runtime")])
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
for (const file of ["store.cjs", "hook.cjs", "paths.cjs"])
  fs.copyFileSync(
    path.join(__dirname, "../src", file),
    path.join(root, "runtime", file),
  );
const db = require("../src/store.cjs").openStore(data);
db.action("folder", { path: cwd, name: "ローカル収集検証" });
db.close();
const node = fs.realpathSync(process.execPath);
const command = `AWH_LOCAL_DIR='${data}' '${node}' '${root}/runtime/hook.cjs' claude`;
const hooks = Object.fromEntries(
  ["SessionStart", "UserPromptSubmit", "Stop", "SessionEnd"].map((event) => [
    event,
    [{ hooks: [{ type: "command", command }] }],
  ]),
);
const settings = path.join(root, "settings.json");
fs.writeFileSync(settings, JSON.stringify({ hooks }), { mode: 0o600 });
const profile = path.join(root, "sandbox.sb");
fs.writeFileSync(
  profile,
  '(version 1)\n(allow default)\n(deny network*)\n(allow network* (remote ip "localhost:*"))\n(deny file-read* file-write* (subpath ' +
    JSON.stringify(os.homedir()) +
    '))\n(deny mach-lookup (global-name "com.apple.securityd"))\n',
);
const native = process.env.AWH_CLAUDE_APP;
if (
  !native ||
  !path.isAbsolute(native) ||
  !fs.existsSync(path.join(native, "Contents/MacOS/claude"))
)
  throw Error(
    "Set AWH_CLAUDE_APP to the absolute path of the Claude Code CLI .app bundle.",
  );
if (!fs.existsSync(path.join(root, "claude.app")))
  require("node:child_process").execFileSync("/bin/cp", [
    "-R",
    native,
    path.join(root, "claude.app"),
  ]);
let calls = 0;
const server = http.createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    calls++;
    const msg = {
      id: "msg_awh_local_synthetic",
      type: "message",
      role: "assistant",
      model: "claude-sonnet-4-6",
      content: [{ type: "text", text: "Fixture complete." }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    };
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(msg));
  });
});
server.listen(0, "127.0.0.1", async () => {
  const env = {
    PATH: "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin",
    HOME: root,
    TMPDIR: root,
    CLAUDE_CONFIG_DIR: config,
    ANTHROPIC_API_KEY: "awh-local-fictional-key",
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
    DISABLE_TELEMETRY: "1",
    DISABLE_ERROR_REPORTING: "1",
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  };
  execFile(
    "/usr/bin/sandbox-exec",
    [
      "-f",
      profile,
      path.join(root, "claude.app/Contents/MacOS/claude"),
      "-p",
      "Synthetic fixture only.",
      "--tools",
      "",
      "--settings",
      settings,
      "--setting-sources",
      "",
      "--strict-mcp-config",
      "--mcp-config",
      '{"mcpServers":{}}',
      "--model",
      "claude-sonnet-4-6",
      "--output-format",
      "json",
    ],
    { cwd, env, timeout: 90000, maxBuffer: 1024 * 1024 },
    async (error, stdout, stderr) => {
      server.close();
      const opened = require("../src/store.cjs").openStore(data);
      const snapshot = opened.snapshot();
      opened.close();
      let inventory;
      try {
        inventory = await require("../src/collect.cjs").list("claude", cwd, {
          config,
        });
      } catch (e) {
        inventory = { error: e.message };
      }
      const result = {
        root,
        cwd,
        data,
        version: "2.1.345",
        exitCode: error?.code ?? 0,
        calls,
        sessions: snapshot.sessions.map((s) => ({
          id: s.id,
          nativeId: s.nativeId,
          status: s.status,
          attention: s.attention,
        })),
        observationCount: snapshot.observationCount,
        connections: snapshot.connections,
        inventory,
        stderrPresent: Boolean(stderr),
      };
      fs.writeFileSync(
        path.join(root, "results.json"),
        JSON.stringify(result, null, 2),
        { mode: 0o600 },
      );
      console.log(JSON.stringify(result, null, 2));
    },
  );
});
