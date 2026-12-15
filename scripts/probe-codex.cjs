"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  { spawn } = require("node:child_process"),
  http = require("node:http");
const root =
    process.env.AWH_PROBE_ROOT ||
    fs.mkdtempSync("/private/tmp/awh-local-codex-"),
  cwd = path.join(root, "project"),
  config = path.join(root, "codex-home"),
  data = path.join(root, "data");
for (const p of [cwd, config, data, path.join(root, "runtime")])
  fs.mkdirSync(p, { recursive: true, mode: 0o700 });
for (const file of ["store.cjs", "hook.cjs", "paths.cjs"])
  fs.copyFileSync(
    path.join(__dirname, "../src", file),
    path.join(root, "runtime", file),
  );
const db = require("../src/store.cjs").openStore(data);
db.action("folder", { path: cwd, name: "Codex収集検証" });
db.close();
const command = `AWH_LOCAL_DIR='${data}' '${fs.realpathSync(process.execPath)}' '${root}/runtime/hook.cjs' codex`;
fs.writeFileSync(
  path.join(config, "hooks.json"),
  JSON.stringify({
    hooks: Object.fromEntries(
      ["SessionStart", "UserPromptSubmit", "Stop", "SessionEnd"].map((e) => [
        e,
        [{ hooks: [{ type: "command", command }] }],
      ]),
    ),
  }),
  { mode: 0o600 },
);

let calls = 0;
const server = http.createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    calls++;
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const event of [
      { type: "response.created", response: { id: "resp_fixture" } },
      {
        type: "response.output_item.done",
        output_index: 0,
        item: {
          id: "msg_fixture",
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "Fixture complete." }],
        },
      },
      {
        type: "response.completed",
        response: {
          id: "resp_fixture",
          status: "completed",
          output: [],
          usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
        },
      },
    ])
      res.write("data: " + JSON.stringify(event) + "\n\n");
    res.end();
  });
});
server.listen(0, "127.0.0.1", () => {
  const configPath = path.join(config, "config.toml");
  if (fs.existsSync(configPath)) {
    const current = fs.readFileSync(configPath, "utf8");
    if (!/\[model_providers\.fixture\]/.test(current))
      throw Error("PROBE_CONFIG_NOT_OWNED");
    fs.writeFileSync(
      configPath,
      current.replace(
        /^base_url = ".*"$/m,
        'base_url = "http://127.0.0.1:' + server.address().port + '/v1"',
      ),
    );
  } else
    fs.writeFileSync(
      configPath,
      'model = "fixture"\nmodel_provider = "fixture"\n[model_providers.fixture]\nname = "Fixture"\nbase_url = "http://127.0.0.1:' +
        server.address().port +
        '/v1"\nwire_api = "responses"\nrequires_openai_auth = false\n[analytics]\nenabled = false\n[feedback]\nenabled = false\n',
    );
  const exe =
    "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex";
  const child = spawn(exe, ["app-server", "--stdio"], {
    cwd,
    env: {
      PATH: "/usr/bin:/bin",
      HOME: root,
      CODEX_HOME: config,
      DEVELOPER_DIR: "/Library/Developer/CommandLineTools",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.stderr.resume();
  let seq = 0,
    buffer = "";
  const pending = new Map();
  child.stdout.on("data", (c) => {
    buffer += c;
    let n;
    while ((n = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, n);
      buffer = buffer.slice(n + 1);
      try {
        const m = JSON.parse(line),
          p = pending.get(m.id);
        if (p) {
          pending.delete(m.id);
          clearTimeout(p.timer);
          m.error
            ? p.reject(Error(JSON.stringify(m.error)))
            : p.resolve(m.result);
        }
      } catch {}
    }
  });
  function request(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++seq,
        timer = setTimeout(() => reject(Error("timeout")), 15000);
      pending.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ id, method, params }) + "\n");
    });
  }
  (async () => {
    try {
      await request("initialize", {
        clientInfo: { name: "awh_local_probe", version: "0.1.0" },
        capabilities: { experimentalApi: true },
      });
      child.stdin.write('{"method":"initialized","params":{}}\n');
      const hooks = await request("hooks/list", { cwds: [cwd] });
      const thread = await request("thread/start", {
        cwd,
        model: "fixture",
        modelProvider: "fixture",
        approvalPolicy: "never",
        sandbox: "read-only",
        experimentalRawEvents: false,
      });
      const id = thread.thread.id;
      await request("turn/start", {
        threadId: id,
        input: [{ type: "text", text: "Synthetic fixture only." }],
      });
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const result = {
        calls,
        root,
        cwd,
        config,
        data,
        version: "0.177.4",
        threadId: id,
        hooks: hooks.data.flatMap((d) =>
          d.hooks.map((h) => ({
            eventName: h.eventName,
            enabled: h.enabled,
            trustStatus: h.trustStatus,
          })),
        ),
      };
      child.stdin.end();
      child.kill();
      server.close();
      result.inventory = await require("../src/collect.cjs").list(
        "codex",
        cwd,
        { config },
      );
      fs.writeFileSync(
        path.join(root, "results.json"),
        JSON.stringify(result, null, 2),
        { mode: 0o600 },
      );
      console.log(JSON.stringify(result, null, 2));
    } catch (e) {
      console.error("CODEX_PROBE_FAILED");
      child.kill();
      server.close();
      process.exitCode = 1;
    }
  })();
});
