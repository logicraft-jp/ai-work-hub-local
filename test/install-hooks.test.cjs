"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { install } = require("../src/install-hooks.cjs"),
  { settings } = require("../src/discovery.cjs");
function fixture(t) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "hub-install-")),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return {
    root,
    provider: "codex",
    file: root + "/user/hooks.json",
    dir: root + "/data",
    exe: root + "/Hub.app/Hub",
    receiver: root + "/Hub.app/hook.cjs",
  };
}
function write(o, obj) {
  fs.mkdirSync(path.dirname(o.file), { recursive: true });
  fs.writeFileSync(o.file, JSON.stringify(obj));
  return fs.readFileSync(o.file);
}
test("new settings and idempotence do not rewrite trust hashes", (t) => {
  const o = fixture(t);
  const r = install(o);
  assert.equal(r.added, 4);
  assert.equal(r.backup, null);
  assert.equal(fs.statSync(o.file).mode & 511, 384);
  const before = fs.statSync(o.file).mtimeMs;
  assert.deepEqual(install(o), { added: 0, backup: null });
  assert.equal(fs.statSync(o.file).mtimeMs, before);
});
test("partial settings preserve unrelated content and order with private exact backup", (t) => {
  const o = fixture(t),
    defs = settings(o.exe, o.receiver, o.provider, true).hooks,
    other = { hooks: [{ type: "command", command: "echo notification" }] };
  const obj = {
    env: { EXAMPLE: "fixture" },
    hooks: { Stop: [other, ...defs.Stop], Notification: [other] },
  };
  const before = write(o, obj),
    r = install(o);
  assert.equal(r.added, 3);
  assert(fs.readFileSync(r.backup).equals(before));
  assert.equal(fs.statSync(r.backup).mode & 511, 384);
  assert.equal(fs.statSync(path.dirname(r.backup)).mode & 511, 448);
  const result = JSON.parse(fs.readFileSync(o.file));
  assert.deepEqual(result.env, obj.env);
  assert.deepEqual(result.hooks.Stop, obj.hooks.Stop);
  assert.deepEqual(result.hooks.Notification, obj.hooks.Notification);
});
test("reject invalid, duplicate, old, mixed and changed Hub commands without mutation", (t) => {
  const o = fixture(t),
    g = settings(o.exe, o.receiver, o.provider, true).hooks.Stop[0];
  for (const obj of [
    [],
    { hooks: [] },
    { hooks: { Stop: {} } },
    { hooks: { Stop: [g, g] } },
    {
      hooks: {
        Stop: [
          { hooks: [{ type: "command", command: "node project-hook.mjs" }] },
        ],
      },
    },
    { hooks: { Stop: [{ ...g, matcher: "x" }] } },
    {
      hooks: {
        Stop: [{ hooks: [...g.hooks, { type: "command", command: "echo x" }] }],
      },
    },
  ]) {
    const b = write(o, obj);
    assert.throws(() => install(o));
    assert(fs.readFileSync(o.file).equals(b));
  }
});
test("reject symlink file and parent", (t) => {
  const o = fixture(t);
  fs.mkdirSync(o.root + "/actual");
  fs.writeFileSync(o.root + "/actual/config", "{}");
  fs.mkdirSync(path.dirname(o.file));
  fs.symlinkSync(o.root + "/actual/config", o.file);
  assert.throws(() => install(o), { code: "CONFIG_LINK" });
  fs.unlinkSync(o.file);
  fs.rmdirSync(path.dirname(o.file));
  fs.symlinkSync(o.root + "/actual", path.dirname(o.file));
  assert.throws(() => install(o), { code: "CONFIG_LINK" });
  assert.equal(fs.readFileSync(o.root + "/actual/config", "utf8"), "{}");
});
test("concurrent external edit survives install refusal", (t) => {
  const o = fixture(t);
  write(o, { name: "before" });
  const original = fs.writeFileSync;
  try {
    fs.writeFileSync = function (file, ...args) {
      const r = original.call(fs, file, ...args);
      if (String(file).includes("config-backups/"))
        original(o.file, '{"name":"new edit"}');
      return r;
    };
    assert.throws(() => install(o), { code: "CONFIG_CHANGED" });
    assert.equal(fs.readFileSync(o.file, "utf8"), '{"name":"new edit"}');
  } finally {
    fs.writeFileSync = original;
  }
  assert(!fs.existsSync(o.file + ".awh-lock"));
});
test("write failure preserves original and releases lock", (t) => {
  const o = fixture(t),
    before = write(o, { name: "before" }),
    original = fs.renameSync;
  try {
    fs.renameSync = function (from, to) {
      if (to === o.file) {
        const e = Error("fixture");
        e.code = "EACCES";
        throw e;
      }
      return original.call(fs, from, to);
    };
    assert.throws(() => install(o), { code: "EACCES" });
  } finally {
    fs.renameSync = original;
  }
  assert(fs.readFileSync(o.file).equals(before));
  assert(!fs.existsSync(o.file + ".awh-lock"));
  assert.equal(fs.readdirSync(path.dirname(o.file)).length, 1);
});
test("malformed JSON and unsafe backup directory never replace settings", (t) => {
  const o = fixture(t);
  fs.mkdirSync(path.dirname(o.file), { recursive: true });
  fs.writeFileSync(o.file, "{");
  assert.throws(() => install(o), { code: "CONFIG_INVALID" });
  assert.equal(fs.readFileSync(o.file, "utf8"), "{");
  const before = write(o, { fixture: true });
  fs.mkdirSync(o.dir);
  fs.mkdirSync(o.root + "/other");
  fs.symlinkSync(o.root + "/other", o.dir + "/config-backups");
  assert.throws(() => install(o), { code: "CONFIG_LINK" });
  assert(fs.readFileSync(o.file).equals(before));
  assert(!fs.existsSync(o.file + ".awh-lock"));
});
