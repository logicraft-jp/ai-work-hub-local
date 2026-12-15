"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { diagnose, classifyHooks } = require("../src/diagnose.cjs");
const { settings } = require("../src/discovery.cjs");
function fixture(t, provider = "claude") {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "awh-diagnose-")),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cwd = path.join(root, "project"),
    file = path.join(root, "user", "settings.json");
  fs.mkdirSync(cwd);
  fs.mkdirSync(path.dirname(file));
  const options = {
    provider,
    projects: [{ id: "p1", path: cwd, name: "架空の作業" }],
    file,
    exe: "/Applications/Fixture.app/Contents/MacOS/Fixture",
    receiver: "/Applications/Fixture.app/Contents/Resources/app/src/hook.cjs",
    installed: true,
  };
  const config = settings(options.exe, options.receiver, provider, true);
  return {
    options,
    config,
    root,
    write: (value) => fs.writeFileSync(file, JSON.stringify(value)),
  };
}
test("missing means safe to append and partial exact settings remain missing", async (t) => {
  const f = fixture(t);
  let r = await diagnose(f.options);
  assert.equal(r.status, "missing");
  assert.equal(r.count, 0);
  f.write({
    unrelated: { secret: "never-return-secret" },
    hooks: { Stop: f.config.hooks.Stop },
  });
  r = await diagnose(f.options);
  assert.equal(r.status, "missing");
  assert.equal(r.count, 1);
  assert(!JSON.stringify(r).includes("never-return-secret"));
  f.write(f.config);
  assert.deepEqual(await diagnose(f.options), {
    status: "ready",
    count: 4,
    trusted: 0,
    issues: [],
  });
});
test("invalid JSON, malformed hooks and symbolic settings are never appendable", async (t) => {
  const f = fixture(t);
  for (const value of [
    null,
    [],
    { hooks: [] },
    { hooks: { Stop: {} } },
    { hooks: { Stop: [{ hooks: [{ type: "command" }] }] } },
  ]) {
    f.write(value);
    assert.equal((await diagnose(f.options)).status, "invalid");
  }
  fs.writeFileSync(f.options.file, "{");
  assert.equal((await diagnose(f.options)).status, "invalid");
  fs.unlinkSync(f.options.file);
  const destination = path.join(f.root, "target");
  fs.writeFileSync(destination, "{}");
  fs.symlinkSync(destination, f.options.file);
  assert.equal((await diagnose(f.options)).status, "invalid");
});
test("duplicate, changed or legacy hub commands require review", async (t) => {
  const f = fixture(t);
  for (const kind of ["duplicate", "changed", "legacy"]) {
    const config = structuredClone(f.config);
    if (kind === "duplicate")
      config.hooks.Stop.push(structuredClone(config.hooks.Stop[0]));
    if (kind === "changed")
      config.hooks.Stop[0].hooks[0].command += " --different";
    if (kind === "legacy")
      config.hooks.SessionEnd.push({
        hooks: [{ type: "command", command: "node project-hook.mjs" }],
      });
    f.write(config);
    assert.equal((await diagnose(f.options)).status, "conflict");
  }
});
test("parent and child settings are checked, unrelated commands are preserved", async (t) => {
  const f = fixture(t);
  f.write(f.config);
  const ancestor = path.join(f.root, ".claude");
  fs.mkdirSync(ancestor);
  fs.writeFileSync(
    path.join(ancestor, "settings.json"),
    JSON.stringify({
      hooks: {
        Stop: [{ hooks: [{ type: "command", command: "echo harmless" }] }],
      },
    }),
  );
  assert.equal((await diagnose(f.options)).status, "ready");
  const child = path.join(f.options.projects[0].path, ".claude");
  fs.mkdirSync(child);
  fs.writeFileSync(
    path.join(child, "settings.local.json"),
    JSON.stringify(f.config),
  );
  assert.deepEqual((await diagnose(f.options)).issues, [
    { id: "p1", status: "conflict" },
  ]);
  fs.writeFileSync(path.join(child, "settings.local.json"), "{");
  assert.equal((await diagnose(f.options)).status, "invalid");
});
test("disabled hooks and absent installations get explicit status", async (t) => {
  const f = fixture(t);
  f.write({ ...f.config, disableAllHooks: true });
  assert.equal((await diagnose(f.options)).status, "disabled");
  f.write(f.config);
  assert.equal(
    (await diagnose({ ...f.options, installed: false })).status,
    "uninstalled",
  );
  const local = path.join(f.options.projects[0].path, ".claude");
  fs.mkdirSync(local);
  fs.writeFileSync(
    path.join(local, "settings.json"),
    '{"disableAllHooks":true}',
  );
  assert.equal((await diagnose(f.options)).status, "disabled");
});
function payload(f) {
  const names = {
    SessionStart: "sessionStart",
    UserPromptSubmit: "userPromptSubmit",
    Stop: "stop",
    SessionEnd: "sessionEnd",
  };
  const hooks = Object.entries(f.config.hooks).map(([event, groups]) => ({
    sourcePath: f.options.file,
    eventName: names[event],
    command: groups[0].hooks[0].command,
    handlerType: "command",
    matcher: null,
    enabled: true,
    trustStatus: "trusted",
  }));
  return {
    data: f.options.projects.map((p) => ({
      cwd: p.path,
      hooks: structuredClone(hooks),
      errors: [],
    })),
  };
}
test("all projects must trust the same four hooks", (t) => {
  const f = fixture(t, "codex");
  f.options.projects.push({ id: "p2", path: f.root + "/other" });
  const value = payload(f),
    classify = () =>
      classifyHooks(value, f.options.projects, f.options.file, f.config.hooks);
  assert.deepEqual(classify(), { status: "ready", trusted: 4, issues: [] });
  value.data[1].hooks[0].trustStatus = "untrusted";
  assert.deepEqual(classify(), {
    status: "untrusted",
    trusted: 3,
    issues: [{ id: "p2", status: "untrusted" }],
  });
  value.data[1].hooks[1].enabled = false;
  assert.equal(classify().status, "disabled");
  assert.equal(classify().trusted, 2);
  value.data[1].errors.push({ message: "sensitive-path" });
  assert.equal(classify().status, "unknown");
  assert.equal(classify().trusted, 0);
  assert(!JSON.stringify(classify()).includes("sensitive-path"));
});
test("loaded mismatched, duplicate and missing hooks cannot show ready", (t) => {
  const f = fixture(t, "codex");
  for (const change of [
    (v) => {
      v.data[0].hooks[0].command += " changed";
    },
    (v) => {
      v.data[0].hooks.push(v.data[0].hooks[0]);
    },
    (v) => {
      v.data[0].hooks[0].sourcePath = "/elsewhere/hooks.json";
    },
    (v) => {
      v.data[0].hooks.pop();
    },
  ]) {
    const value = payload(f);
    change(value);
    assert.notEqual(
      classifyHooks(value, f.options.projects, f.options.file, f.config.hooks)
        .status,
      "ready",
    );
  }
});
test("Codex RPC failure is reported without process output", async (t) => {
  const f = fixture(t, "codex");
  f.write(f.config);
  const r = await diagnose({
    ...f.options,
    executable: path.join(f.root, "missing"),
  });
  assert.equal(r.status, "unknown");
  assert.equal(r.trusted, 0);
});
test("Codex probes all workspaces over a read-only RPC", async (t) => {
  const f = fixture(t, "codex");
  f.write(f.config);
  const other = path.join(f.root, "other");
  fs.mkdirSync(other);
  f.options.projects.push({ id: "p2", path: other });
  const value = payload(f),
    executable = path.join(f.root, "fake-codex");
  fs.writeFileSync(
    executable,
    "#!" +
      process.execPath +
      "\n" +
      `const readline=require('node:readline');const result=${JSON.stringify(value)};readline.createInterface({input:process.stdin}).on('line',line=>{const msg=JSON.parse(line);if(msg.method==='initialize')console.log(JSON.stringify({id:msg.id,result:{}}));else if(msg.method==='hooks/list'){if(JSON.stringify(msg.params.cwds)!==JSON.stringify(result.data.map(v=>v.cwd)))process.exit(2);console.log(JSON.stringify({id:msg.id,result}))}else if(msg.method!=='initialized')process.exit(3)});`,
    { mode: 0o700 },
  );
  assert.deepEqual(await diagnose({ ...f.options, executable }), {
    status: "ready",
    count: 4,
    trusted: 4,
    issues: [],
  });
});
