"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { execFileSync } = require("node:child_process");
const { run } = require("../src/hub-cli.cjs"),
  { openStore } = require("../src/store.cjs"),
  discovery = require("../src/discovery.cjs");
function fixture(t) {
  const root = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "awh-skill-cli-")),
    ),
    dir = root + "/data",
    cwd = root + "/work",
    sub = cwd + "/src",
    other = root + "/private-other";
  for (const p of [sub, other]) fs.mkdirSync(p, { recursive: true });
  const db = openStore(dir);
  discovery.save(dir, { mode: "registered", paused: [] });
  t.after(() => {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, dir, cwd, sub, other, db };
}
test("status returns the closest registration and its receipt without unrelated data", async (t) => {
  const f = fixture(t),
    parent = f.db.action("folder", { path: f.cwd, name: "Current" }),
    other = f.db.action("folder", { path: f.other, name: "PRIVATE_OTHER" });
  f.db.ingest("codex", {
    cwd: f.sub,
    session_id: "demo",
    hook_event_name: "SessionStart",
  });
  f.db.ingest("claude", {
    cwd: f.other,
    session_id: "PRIVATE_ID",
    hook_event_name: "SessionStart",
  });
  const seen = [];
  const result = await run(["status"], {
    dir: f.dir,
    cwd: f.sub,
    context: (p, dir, projects) => {
      seen.push(projects);
      return { p };
    },
    diagnose: async ({ p }) => ({
      status: "ready",
      count: 4,
      trusted: p === "codex" ? 4 : 0,
    }),
  });
  assert.equal(result.project.path, parent.path);
  assert.equal(result.registered, true);
  assert.equal(result.paused, false);
  assert(result.integrations.codex.lastReceivedAt);
  assert.equal(result.integrations.claude.lastReceivedAt, null);
  assert.equal(result.integrations.codex.trusted, 4);
  assert(seen.every((p) => p.length === 1 && p[0].path === f.sub));
  assert(!JSON.stringify(result).includes(other.path));
  assert(!JSON.stringify(result).includes("PRIVATE"));
});
test("register uses nearest Git root and remains idempotent in nested work", async (t) => {
  const f = fixture(t);
  fs.mkdirSync(f.cwd + "/.git");
  const calls = [];
  const read = async (provider) => {
    calls.push(provider);
    return provider === "codex"
      ? [
          { id: "old-demo", path: f.sub, title: "在庫表示", updatedAt: 1 },
          { id: "private-demo", path: f.other, title: "PRIVATE_OTHER" },
        ]
      : [];
  };
  assert.deepEqual(await run(["register"], { dir: f.dir, cwd: f.sub, read }), {
    ok: true,
    action: "register",
    changed: true,
    registered: true,
    history: { imported: 1, codex: 1, claude: 0, failed: [] },
  });
  assert.deepEqual(calls.sort(), ["claude", "codex"]);
  const snap = f.db.snapshot();
  assert.equal(snap.sessions.length, 1);
  assert.equal(snap.sessions[0].projectId, snap.projects[0].id);
  assert(!snap.sessions[0].attention);
  assert(!JSON.stringify(snap).includes("PRIVATE_OTHER"));
  assert.equal(f.db.snapshot().projects[0].path, f.cwd);
  assert.equal(
    (
      await run(["register"], {
        dir: f.dir,
        cwd: f.sub,
        read: () => assert.fail("registered project must not scan again"),
      })
    ).changed,
    false,
  );
  assert.equal(f.db.snapshot().projects.length, 1);
});
test("history failure keeps the new registration and reports both providers", async (t) => {
  const f = fixture(t);
  const result = await run(["register"], {
    dir: f.dir,
    cwd: f.cwd,
    resolve: async () => ({ root: f.cwd }),
    read: async () => {
      throw Error("PRIVATE_SOURCE_ERROR");
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.registered, true);
  assert.equal(result.changed, true);
  assert.deepEqual(result.history, {
    imported: 0,
    codex: 0,
    claude: 0,
    failed: ["codex", "claude"],
  });
  assert.equal(f.db.snapshot().projects.length, 1);
  assert.equal(f.db.snapshot().sessions.length, 0);
  assert(!JSON.stringify(result).includes("PRIVATE_SOURCE_ERROR"));
});
test("pause and resume require the registered root and preserve other pauses", async (t) => {
  const f = fixture(t),
    p = f.db.action("folder", { path: f.cwd }),
    q = f.db.action("folder", { path: f.other });
  discovery.save(f.dir, { mode: "registered", paused: [q.id] });
  await assert.rejects(run(["pause"], { dir: f.dir, cwd: f.sub }), {
    code: "USE_PROJECT_ROOT",
  });
  assert.equal(
    (await run(["pause"], { dir: f.dir, cwd: f.cwd })).changed,
    true,
  );
  assert.equal(
    (await run(["pause"], { dir: f.dir, cwd: f.cwd })).changed,
    false,
  );
  assert.deepEqual(discovery.rootFor(f.dir).paused, [q.id, p.id]);
  assert.equal(
    (await run(["resume"], { dir: f.dir, cwd: f.cwd })).changed,
    true,
  );
  assert.equal(
    (await run(["resume"], { dir: f.dir, cwd: f.cwd })).changed,
    false,
  );
  assert.deepEqual(discovery.rootFor(f.dir).paused, [q.id]);
});
test("repair adds only missing settings to isolated configuration and never changes trust", async (t) => {
  const f = fixture(t),
    file = f.root + "/config/settings.json";
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify({ language: "Japanese" }));
  const context = (provider, dir, projects) => ({
    provider,
    dir,
    projects,
    file,
    exe: process.execPath,
    receiver: path.resolve(__dirname, "../src/hook.cjs"),
    installed: true,
  });
  const result = await run(["repair", "claude"], {
    dir: f.dir,
    cwd: f.cwd,
    context,
  });
  assert.equal(result.added, 4);
  assert.equal(result.status, "ready");
  assert.equal(JSON.parse(fs.readFileSync(file)).language, "Japanese");
  const before = fs.readFileSync(file);
  assert.equal(
    (await run(["repair", "claude"], { dir: f.dir, cwd: f.cwd, context }))
      .changed,
    false,
  );
  assert(fs.readFileSync(file).equals(before));
  assert.equal(
    (
      await run(["repair", "codex"], {
        dir: f.dir,
        cwd: f.cwd,
        context,
        diagnose: async () => ({ status: "untrusted" }),
        install: () => assert.fail("must not install"),
      })
    ).status,
    "untrusted",
  );
  await assert.rejects(
    run(["repair", "claude"], {
      dir: f.dir,
      cwd: f.cwd,
      context,
      diagnose: async () => ({ status: "conflict" }),
      install: () => assert.fail("must not install"),
    }),
    { code: "REPAIR_REQUIRES_REVIEW" },
  );
  assert(fs.readFileSync(file).equals(before));
});
test("missing or disabled Hub and malformed commands do not create or change data", async (t) => {
  const f = fixture(t),
    missing = f.root + "/absent";
  await assert.rejects(run(["register"], { dir: missing, cwd: f.cwd }), {
    code: "HUB_NOT_READY",
  });
  assert(!fs.existsSync(missing));
  for (const args of [
    ["repair"],
    ["status", "codex"],
    ["register", "other"],
    ["pause", "codex", "extra"],
    ["delete"],
  ])
    await assert.rejects(run(args, { dir: f.dir, cwd: f.cwd }), {
      code: "INVALID_COMMAND",
    });
  discovery.save(f.dir, { mode: "disabled", paused: [] });
  await assert.rejects(run(["register"], { dir: f.dir, cwd: f.cwd }), {
    code: "HUB_NOT_READY",
  });
  assert.equal(f.db.snapshot().projects.length, 0);
});
test("CLI errors are a single sanitized JSON response in a separate process", (t) => {
  const f = fixture(t);
  let output;
  try {
    execFileSync(
      process.execPath,
      [path.resolve(__dirname, "../src/hub-cli.cjs"), "invalid"],
      {
        cwd: f.cwd,
        env: { ...process.env, AWH_LOCAL_DIR: f.dir },
        encoding: "utf8",
      },
    );
  } catch (e) {
    output = e.stdout;
  }
  assert.deepEqual(JSON.parse(output), { ok: false, error: "INVALID_COMMAND" });
  assert.equal(output.trim().split("\n").length, 1);
});
test("unlinked subtree stays outside parent for CLI, history and Hook until explicitly registered", async (t) => {
  const f = fixture(t);
  f.db.action("folder", { path: f.cwd });
  const child = f.db.action("folder", { path: f.sub });
  f.db.action("unlinkProject", { id: child.id });
  const options = {
    dir: f.dir,
    cwd: f.sub,
    context: () => ({}),
    diagnose: async () => ({ status: "ready" }),
    read: async (provider) =>
      provider === "codex"
        ? [
            { id: "parent", path: f.cwd },
            { id: "removed", path: f.sub },
          ]
        : [],
  };
  assert.equal((await run(["status"], options)).registered, false);
  const summary = await require("../src/history-sync.cjs").syncHistory(
    f.dir,
    f.db,
    { read: options.read },
  );
  assert.equal(summary.imported, 1);
  assert.equal(f.db.snapshot().sessions[0].nativeId, "parent");
  assert.equal(
    execFileSync(
      process.execPath,
      [require.resolve("../src/hook.cjs"), "codex", "--registered"],
      {
        env: { ...process.env, AWH_LOCAL_DIR: f.dir },
        input: JSON.stringify({
          cwd: f.sub,
          hook_event_name: "SessionStart",
          session_id: "late",
        }),
        encoding: "utf8",
      },
    ),
    "",
  );
  assert.equal(f.db.snapshot().sessions.length, 1);
  assert.equal((await run(["register"], options)).changed, true);
  assert.equal((await run(["status"], options)).project.path, f.sub);
  assert.equal(f.db.snapshot().sessions.length, 2);
});
