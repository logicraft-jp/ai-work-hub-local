"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { openStore } = require("../src/store.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "awh-store-test-")),
    folder = path.join(root, "project");
  fs.mkdirSync(folder);
  let store = openStore(path.join(root, "data"));
  const p = store.action("folder", { path: folder, name: "架空案件" });
  t.after(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const hook = (event, extra = {}) =>
    store.ingest("codex", {
      session_id: "session-one",
      cwd: folder,
      hook_event_name: event,
      ...extra,
    });
  return {
    root,
    folder,
    p,
    hook,
    get store() {
      return store;
    },
    restart() {
      store.close();
      store = openStore(path.join(root, "data"));
    },
  };
}
test("empty SQLite migration, permissions, reopen and offline note persistence", (t) => {
  const f = fixture(t);
  assert.equal(f.store.snapshot().schemaVersion, 10);
  assert.equal(fs.statSync(f.store.filename).mode & 0o777, 0o600);
  f.hook("SessionStart");
  let s = f.store.snapshot().sessions[0];
  f.store.action("note", {
    id: s.id,
    free: "架空の記録",
    expectedRevision: 0,
  });
  f.restart();
  s = f.store.snapshot().sessions[0];
  assert.equal(s.notes.free, "架空の記録");
  assert.equal(s.noteRevision, 1);
});
test("whitelist ignores raw prompt, assistant, credentials, preview and summary", (t) => {
  const f = fixture(t);
  f.hook("Stop", {
    prompt: "FORBIDDEN_PROMPT",
    last_assistant_message: "FORBIDDEN_RESPONSE",
    token: "FORBIDDEN_TOKEN",
    preview: "FORBIDDEN_PREVIEW",
    summary: "FORBIDDEN_SUMMARY",
  });
  f.store.action("backup");
  const combined =
    fs.readFileSync(f.store.filename).toString() +
    (fs.existsSync(f.store.filename + "-wal")
      ? fs.readFileSync(f.store.filename + "-wal").toString()
      : "") +
    JSON.stringify(f.store.snapshot());
  assert(!combined.includes("FORBIDDEN_"));
  assert.equal(f.store.snapshot().sessions[0].attention, true);
});
test("duplicate and delayed old Stop preserve newest execution and result review", (t) => {
  const f = fixture(t);
  f.hook("UserPromptSubmit", {
    turn_id: "old",
    timestamp: "2026-12-15T00:00:00Z",
  });
  f.hook("UserPromptSubmit", {
    turn_id: "new",
    timestamp: "2026-12-15T00:01:00Z",
  });
  const stop = {
    turn_id: "old",
    timestamp: "2026-12-15T00:00:30Z",
    observation_id: "stop-old",
  };
  assert.equal(f.hook("Stop", stop).status, "accepted");
  assert.equal(f.hook("Stop", stop).status, "duplicate");
  let s = f.store.snapshot().sessions[0];
  assert.equal(s.status, "running");
  assert.equal(s.resultRevision, 1);
  assert.equal(s.attention, false);
  f.store.action("review", { id: s.id, resultRevision: 1 });
  f.hook("Stop", { turn_id: "new", observation_id: "stop-new" });
  f.store.action("review", { id: s.id, resultRevision: 1 });
  s = f.store.snapshot().sessions[0];
  assert.equal(s.status, "observed");
  assert.equal(s.resultRevision, 2);
  assert.equal(s.attention, true);
});
test("parent retains unreviewed results while waiting for a child and exposes them after completion", (t) => {
  const f = fixture(t);
  for (const provider of ["codex", "claude"]) {
    const parent = (hook_event_name, extra = {}) =>
      f.store.ingest(provider, {
        cwd: f.folder,
        session_id: "parent",
        hook_event_name,
        ...extra,
      });
    const state = () =>
      f.store
        .snapshot()
        .sessions.find(
          (s) =>
            s.provider === provider &&
            s.namespace === provider &&
            s.nativeId === "parent",
        );
    parent("UserPromptSubmit", { turn_id: "old" });
    parent("Stop", { turn_id: "old" });
    assert.equal(state().attention, true);
    parent("UserPromptSubmit", { turn_id: "new" });
    const revision = state().resultRevision;
    for (const hook_event_name of ["SubagentStart", "SubagentStop"]) {
      parent(hook_event_name, { agent_id: "child", thread_id: "child-thread" });
      assert.equal(state().status, "running");
      assert.equal(state().attention, false);
      assert.equal(state().resultRevision, revision);
      assert.equal(state().reviewedRevision, 0);
    }
    f.restart();
    assert.equal(state().status, "running");
    assert.equal(state().attention, false);
    parent("PermissionRequest");
    assert.equal(state().status, "waiting");
    assert.equal(state().attention, true);
    parent("Stop", { turn_id: "new" });
    assert.equal(state().status, "observed");
    assert.equal(state().attention, true);
    assert.equal(state().resultRevision, revision + 1);
  }
});
test("Claude background Stop stays running until the final Stop without turn or capture IDs", (t) => {
  const f = fixture(t);
  const hook = (hook_event_name, extra = {}) =>
    f.store.ingest("claude", {
      cwd: f.folder,
      session_id: "background-parent",
      hook_event_name,
      ...extra,
    });
  const state = () => f.store.snapshot().sessions[0];
  hook("UserPromptSubmit");
  const background = {
    background_tasks: [
      {
        id: "FORBIDDEN_TASK_ID",
        type: "shell",
        status: "running",
        command: "FORBIDDEN_COMMAND",
        description: "FORBIDDEN_DESCRIPTION",
      },
      { id: "FORBIDDEN_AGENT_ID", type: "subagent", status: "running" },
    ],
  };
  assert.equal(hook("Stop", background).status, "accepted");
  assert.equal(hook("Stop", background).status, "duplicate");
  assert.equal(state().status, "running");
  assert.equal(state().attention, false);
  assert.equal(state().resultRevision, 0);
  f.restart();
  assert.equal(state().status, "running");
  assert.equal(hook("Stop", { background_tasks: [] }).status, "accepted");
  assert.equal(state().status, "observed");
  assert.equal(state().attention, true);
  assert.equal(state().resultRevision, 1);
  assert.equal(hook("Stop", { background_tasks: [] }).status, "duplicate");
  assert.equal(hook("Stop", background).status, "duplicate");
  assert.equal(state().status, "observed");
  assert.equal(state().resultRevision, 1);
  f.store.action("backup");
  const combined =
    fs.readFileSync(f.store.filename).toString() +
    (fs.existsSync(f.store.filename + "-wal")
      ? fs.readFileSync(f.store.filename + "-wal").toString()
      : "") +
    JSON.stringify(f.store.snapshot());
  assert(!combined.includes("FORBIDDEN_"));
});
test("late Claude background Stop preserves a newer run and a completed run", (t) => {
  const f = fixture(t);
  const hook = (hook_event_name, extra = {}) =>
    f.store.ingest("claude", {
      cwd: f.folder,
      session_id: "background-parent",
      hook_event_name,
      ...extra,
    });
  const state = () => f.store.snapshot().sessions[0];
  const background_tasks = [{ id: "task", type: "shell", status: "running" }];
  hook("UserPromptSubmit", {
    turn_id: "old",
    timestamp: "2026-12-15T00:00:00Z",
  });
  hook("UserPromptSubmit", {
    turn_id: "new",
    timestamp: "2026-12-15T00:02:00Z",
  });
  hook("Stop", {
    turn_id: "old",
    timestamp: "2026-12-15T00:01:00Z",
    background_tasks,
  });
  assert.equal(state().status, "running");
  assert.equal(state().resultRevision, 0);
  hook("Stop", {
    turn_id: "new",
    timestamp: "2026-12-15T00:03:00Z",
    background_tasks: [],
  });
  assert.equal(state().status, "observed");
  hook("Stop", {
    turn_id: "new",
    timestamp: "2026-12-15T00:02:30Z",
    background_tasks,
    observation_id: "late-background",
  });
  assert.equal(state().status, "observed");
  assert.equal(state().attention, true);
  assert.equal(state().resultRevision, 1);
});
test("Claude background work without turn ID survives a delayed Stop and respects approval", (t) => {
  const f = fixture(t);
  const send = (hook_event_name, second, background_tasks = []) =>
    f.store.ingest("claude", {
      cwd: f.folder,
      session_id: "parent",
      hook_event_name,
      background_tasks,
      timestamp: new Date(1000 * second).toISOString(),
    });
  const active = [{ type: "shell", status: "running" }];
  send("Stop", 3, active);
  send("Stop", 2);
  const state = () => f.store.snapshot().sessions[0];
  assert.equal(state().status, "running");
  assert.equal(state().attention, false);
  send("PermissionRequest", 4);
  send("Stop", 5, active);
  assert.equal(state().status, "waiting");
  send("Stop", 6);
  assert.equal(state().status, "observed");
});
test("Codex Stop and Claude cron-only Stop still register results", (t) => {
  const f = fixture(t);
  for (const provider of ["codex", "claude"]) {
    const hook = (hook_event_name, extra = {}) =>
      f.store.ingest(provider, {
        cwd: f.folder,
        session_id: provider + "-ordinary",
        hook_event_name,
        ...extra,
      });
    hook("UserPromptSubmit");
    hook("Stop", {
      background_tasks:
        provider === "codex"
          ? [{ id: "task", type: "shell", status: "running" }]
          : [],
      session_crons: [
        { id: "scheduled", recurring: true, prompt: "FORBIDDEN_CRON_PROMPT" },
      ],
    });
    const s = f.store.snapshot().sessions.find((s) => s.provider === provider);
    assert.equal(s.status, "observed");
    assert.equal(s.attention, true);
    assert.equal(s.resultRevision, 1);
  }
});
test("Claude no turn results remain separately reviewable with durable capture IDs", (t) => {
  const f = fixture(t);
  for (const observation_id of ["capture-1", "capture-2", "capture-2"])
    f.store.ingest("claude", {
      cwd: f.folder,
      session_id: "claude-session",
      hook_event_name: "Stop",
      observation_id,
    });
  const s = f.store.snapshot().sessions[0];
  assert.equal(s.resultRevision, 2);
  assert.equal(s.status, "observed");
});
test("late verified title and explicit display name preserve identity, note and review", (t) => {
  const f = fixture(t);
  f.hook("Stop");
  let s = f.store.snapshot().sessions[0];
  assert.equal(s.title, null);
  f.store.action("renameSession", { id: s.id, displayName: "利用者の表示名" });
  f.store.action("note", {
    id: s.id,
    free: "保持",
    expectedRevision: 0,
  });
  f.store.action("review", { id: s.id, resultRevision: 1 });
  f.store.action("inventory", {
    provider: "codex",
    path: f.folder,
    items: [{ id: "session-one", title: "後着タイトル", summary: "禁止" }],
  });
  s = f.store.snapshot().sessions[0];
  assert.equal(s.title, "後着タイトル");
  assert.equal(s.displayName, "利用者の表示名");
  assert.equal(s.notes.free, "保持");
  assert.equal(s.attention, false);
});
test("parent and child do not merge, ambiguous Codex child remains unresolved", (t) => {
  const f = fixture(t);
  f.hook("SessionStart");
  f.hook("SubagentStop", { agent_id: "child" });
  assert.equal(f.store.snapshot().sessions.length, 1);
  assert.equal(f.store.snapshot().unresolved, 1);
  for (const agent_id of [undefined, "child"])
    f.store.ingest("claude", {
      cwd: f.folder,
      session_id: "shared",
      agent_id,
      hook_event_name: agent_id ? "SubagentStop" : "SessionStart",
    });
  assert.equal(f.store.snapshot().sessions.length, 3);
});
test("folder boundary resolves symlinks and cannot accept sibling prefix", (t) => {
  const f = fixture(t),
    outside = path.join(f.root, "project-other");
  fs.mkdirSync(outside);
  const link = path.join(f.folder, "escape");
  fs.symlinkSync(outside, link);
  for (const cwd of [outside, link])
    assert.throws(() => f.hook("Stop", { cwd }), {
      code: "OUTSIDE_SELECTED_FOLDERS",
    });
  assert.equal(f.store.snapshot().sessions.length, 0);
});
test("manual unclassified survives inventory and moves preserve relationships and atomic revision", (t) => {
  const f = fixture(t);
  f.hook("Stop");
  f.hook("Stop", { session_id: "session-two" });
  let ss = f.store.snapshot().sessions;
  const id = ss[0].id;
  f.store.action("note", { id, free: "保全", expectedRevision: 0 });
  const task = f.store.action("task", {
    title: "架空タスク",
    sessionId: id,
    projectId: f.p.id,
  });
  const moved = f.store.action("move", {
    ids: ss.map((s) => s.id),
    projectId: null,
    expectedRevisions: Object.fromEntries(ss.map((s) => [s.id, 0])),
  });
  f.store.action("inventory", {
    provider: "codex",
    path: f.folder,
    items: [{ id: ss[0].nativeId, title: "更新" }],
  });
  assert(f.store.snapshot().sessions.every((s) => s.projectId === null));
  assert.throws(
    () =>
      f.store.action("move", {
        ids: ss.map((s) => s.id),
        projectId: f.p.id,
        expectedRevisions: { [ss[0].id]: 1, [ss[1].id]: 0 },
      }),
    { code: "ASSIGNMENT_CONFLICT" },
  );
  assert(f.store.snapshot().sessions.every((s) => s.projectId === null));
  f.store.action("undoMove", { operationId: moved.operationId });
  const s = f.store.snapshot().sessions.find((s) => s.id === id);
  assert.equal(s.projectId, f.p.id);
  assert.equal(s.notes.free, "保全");
  assert.equal(
    f.store.snapshot().tasks.find((t) => t.id === task.id).status,
    "todo",
  );
});
test("note revisions, idempotency and Unicode length limit", (t) => {
  const f = fixture(t);
  f.hook("SessionStart");
  const id = f.store.snapshot().sessions[0].id;
  const args = {
    id,
    free: "😀".repeat(20000),
    expectedRevision: 0,
    mutationId: "m1",
  };
  assert.deepEqual(f.store.action("note", args), { revision: 1 });
  assert.deepEqual(f.store.action("note", args), { revision: 1 });
  assert.throws(() => f.store.action("note", { ...args, free: "変更" }), {
    code: "IDEMPOTENCY_CONFLICT",
  });
  assert.throws(
    () =>
      f.store.action("note", {
        id,
        free: "古い版",
        expectedRevision: 0,
      }),
    { code: "NOTE_CONFLICT" },
  );
  assert.throws(
    () =>
      f.store.action("note", {
        id,
        free: "😀".repeat(20001),
        expectedRevision: 1,
      }),
    { code: "INVALID_TEXT" },
  );
});
test("inventory partial failure keeps data and last successful reconciliation", (t) => {
  const f = fixture(t);
  f.store.action("inventory", {
    provider: "claude",
    path: f.folder,
    items: [{ id: "one", title: "架空" }],
  });
  const prior = f.store.snapshot();
  f.store.action("inventory", {
    provider: "claude",
    path: f.folder,
    error: true,
  });
  const current = f.store.snapshot();
  assert.equal(current.sessions.length, 1);
  assert.equal(
    current.connections[0].lastSuccessAt,
    prior.connections[0].lastSuccessAt,
  );
  assert(current.connections[0].error);
});
test("backup integrity and restore recover committed state and keep recovery copy", (t) => {
  const f = fixture(t);
  f.hook("SessionStart");
  const id = f.store.snapshot().sessions[0].id;
  f.store.action("note", { id, free: "復元前", expectedRevision: 0 });
  const backup = f.store.action("backup");
  f.store.action("note", {
    id,
    free: "後の変更",
    expectedRevision: 1,
  });
  const result = f.store.action("restore", backup);
  assert(fs.existsSync(result.previous));
  assert.equal(f.store.snapshot().sessions[0].notes.free, "復元前");
  f.restart();
  assert.equal(f.store.snapshot().sessions[0].noteRevision, 1);
});
test("unknown future schema is rejected without migration", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "awh-future-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const db = new DatabaseSync(path.join(root, "hub.sqlite"));
  db.exec("PRAGMA user_version=99");
  db.close();
  assert.throws(() => openStore(root), { code: "NEWER_SCHEMA" });
});
test("untimed second run becomes running and delayed known run cannot replace it", (t) => {
  const f = fixture(t);
  f.hook("UserPromptSubmit", {
    turn_id: "first",
    observation_id: "first-start",
  });
  f.hook("Stop", { turn_id: "first", observation_id: "first-stop" });
  f.hook("UserPromptSubmit", {
    turn_id: "second",
    observation_id: "second-start",
  });
  assert.equal(f.store.snapshot().sessions[0].status, "running");
  f.hook("Stop", { turn_id: "first", observation_id: "first-stop-late" });
  assert.equal(f.store.snapshot().sessions[0].status, "running");
  f.hook("UserPromptSubmit", {
    turn_id: "first",
    observation_id: "first-start-late",
  });
  assert.equal(f.store.snapshot().sessions[0].status, "running");
});
test("Claude child inventory title resolves the same child Hook session", (t) => {
  const f = fixture(t);
  f.store.ingest("claude", {
    cwd: f.folder,
    session_id: "parent",
    agent_id: "child",
    hook_event_name: "SubagentStop",
  });
  f.store.action("inventory", {
    provider: "claude",
    path: f.folder,
    items: [
      {
        id: JSON.stringify(["parent", "child"]),
        parentId: "parent",
        title: "架空の子作業",
      },
    ],
  });
  const ss = f.store.snapshot().sessions;
  assert.equal(ss.length, 1);
  assert.equal(ss[0].title, "架空の子作業");
});
test("inventory updatedAt and archive survive v2 snapshot", (t) => {
  const f = fixture(t);
  f.store.action("inventory", {
    provider: "codex",
    path: f.folder,
    items: [{ id: "one", title: "架空", updatedAt: 1000, archived: true }],
  });
  const s = f.store.snapshot().sessions[0];
  assert.equal(s.sourceUpdatedAt, "1970-01-01T00:00:01.000Z");
  assert.equal(s.archived, true);
});
test("v1 migration creates pre-update backup and retains rows", (t) => {
  const f = fixture(t);
  f.hook("SessionStart");
  const id = f.store.snapshot().sessions[0].id;
  const db = new DatabaseSync(f.store.filename);
  db.exec(
    "ALTER TABLE observations DROP COLUMN notification_status; ALTER TABLE tasks DROP COLUMN sort_order; DROP TABLE excluded_paths; ALTER TABLE sessions DROP COLUMN status_revision; ALTER TABLE sessions DROP COLUMN read_status_revision; ALTER TABLE sessions DROP COLUMN kind; ALTER TABLE sessions DROP COLUMN parent_native_id; DROP INDEX sessions_identity; ALTER TABLE sessions DROP COLUMN source_project_id; DROP TABLE pending_next; DROP TABLE completed_next; ALTER TABLE sessions DROP COLUMN source_updated_at; ALTER TABLE sessions DROP COLUMN archived; PRAGMA user_version=1;",
  );
  db.close();
  f.restart();
  const folder = path.join(f.root, "data", "backups");
  const saved = fs
    .readdirSync(folder)
    .find((n) => n.startsWith("before-migration-"));
  f.store.action("renameSession", { id, displayName: "変更後" });
  f.store.action("restore", { path: path.join(folder, saved) });
  assert.equal(f.store.snapshot().sessions[0].displayName, null);
  assert.equal(f.store.snapshot().schemaVersion, 10);
  assert.equal(f.store.snapshot().sessions[0].id, id);
  assert(
    fs
      .readdirSync(path.join(f.root, "data", "backups"))
      .some((n) => n.startsWith("before-migration-")),
  );
});
test("independent writer waits for restore lock and observes restored database", async (t) => {
  const f = fixture(t);
  f.hook("SessionStart");
  const backup = f.store.action("backup");
  const other = openStore(path.join(f.root, "data"));
  t.after(() => other.close());
  f.store.action("restore", backup);
  assert.equal(other.snapshot().sessions.length, 1);
  const lock = path.join(f.root, "data", ".database-operation.lock");
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, "pid"), String(process.pid));
  const { spawn } = require("node:child_process");
  const worker = spawn(
    process.execPath,
    [
      "-e",
      `const s=require(${JSON.stringify(require.resolve("../src/store.cjs"))}).openStore(${JSON.stringify(path.join(f.root, "data"))});s.ingest('claude',${JSON.stringify({ cwd: f.folder, session_id: "writer", hook_event_name: "Stop", observation_id: "writer-observation" })});s.close();`,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  let error = "";
  worker.stderr.on("data", (c) => (error += c));
  const done = new Promise((resolve, reject) => {
    worker.on("error", reject);
    worker.on("exit", (code) =>
      code === 0 ? resolve() : reject(Error(error)),
    );
  });
  setTimeout(() => fs.rmSync(lock, { recursive: true }), 100);
  await done;
  assert.equal(other.snapshot().sessions.length, 2);
});
test("dead writer lock is recovered", (t) => {
  const f = fixture(t);
  const lock = path.join(f.root, "data", ".database-operation.lock");
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, "pid"), "2147483647");
  assert.equal(f.store.snapshot().sessions.length, 0);
  assert(!fs.existsSync(lock));
});
test("Claude without capture ID distinguishes repeated submit/stop cycles", (t) => {
  const f = fixture(t);
  for (const hook_event_name of [
    "UserPromptSubmit",
    "Stop",
    "Stop",
    "UserPromptSubmit",
    "Stop",
    "Stop",
  ]) {
    f.store.ingest("claude", {
      cwd: f.folder,
      session_id: "two-turns",
      hook_event_name,
    });
  }
  assert.equal(f.store.snapshot().sessions[0].resultRevision, 2);
});
test("batch 100 accepted, 101 rejected and restart after abrupt child exit keeps committed rows", (t) => {
  const f = fixture(t);
  const cp = require("node:child_process");
  const child = cp.spawnSync(process.execPath, [
    "-e",
    `
 const store=require('./src/store.cjs').openStore(process.argv[1])
 store.action('inventory',{provider:'codex',path:process.argv[2],items:Array.from({length:101},(_,i)=>({id:'unit'+i}))})
 const s=store.snapshot().sessions[0]
 store.action('note',{id:s.id,free:'persist',expectedRevision:0})
 store.action('addNext',{id:s.id,text:'restart',expectedRevision:1})
 process.kill(process.pid,'SIGKILL')
 `,
    path.dirname(f.store.filename),
    f.folder,
  ]);
  assert.equal(child.signal, "SIGKILL");
  f.restart();
  const sessions = f.store.snapshot().sessions;
  assert.equal(sessions.length, 101);
  assert.equal(sessions[0].notes.next, "restart");
  const ids = sessions.map((s) => s.id);
  const move = () =>
    f.store.action("move", {
      ids,
      projectId: null,
      expectedRevisions: Object.fromEntries(ids.map((id) => [id, 0])),
    });
  assert.throws(move);
  ids.pop();
  move();
  assert.equal(
    f.store.snapshot().sessions.filter((s) => !s.projectId).length,
    100,
  );
});

test("unread tracks status changes, preserves newer revisions and stays independent of review", (t) => {
  const f = fixture(t);
  f.hook("SessionStart");
  let s = f.store.snapshot().sessions[0];
  assert.equal(s.statusRevision, 0);
  assert.equal(s.unread, false);
  f.hook("UserPromptSubmit", { turn_id: "one", observation_id: "submit-one" });
  s = f.store.snapshot().sessions[0];
  assert.equal(s.statusRevision, 1);
  assert.equal(s.unread, true);
  f.store.action("markRead", { id: s.id, statusRevision: s.statusRevision });
  f.hook("UserPromptSubmit", {
    turn_id: "one",
    observation_id: "submit-one-again",
  });
  s = f.store.snapshot().sessions[0];
  assert.equal(s.statusRevision, 1);
  assert.equal(s.unread, false);
  f.hook("Stop", { turn_id: "one", observation_id: "stop-one" });
  f.store.action("markRead", { id: s.id, statusRevision: 1 });
  s = f.store.snapshot().sessions[0];
  assert.equal(s.statusRevision, 2);
  assert.equal(s.unread, true);
  assert.equal(s.attention, true);
  for (const invalid of [-1, 3, 0.5, "2", null])
    assert.throws(
      () => f.store.action("markRead", { id: s.id, statusRevision: invalid }),
      { code: "INVALID_REVISION" },
    );
  f.store.action("markRead", { id: s.id, statusRevision: 2 });
  f.store.action("markRead", { id: s.id, statusRevision: 0 });
  f.restart();
  s = f.store.snapshot().sessions[0];
  assert.equal(s.unread, false);
  assert.equal(s.attention, true);
  f.hook("UserPromptSubmit", { turn_id: "two", observation_id: "submit-two" });
  s = f.store.snapshot().sessions[0];
  assert.equal(s.unread, true);
  assert.equal(s.statusRevision, 3);
  f.hook("Stop", { turn_id: "one", observation_id: "late-stop-one" });
  assert.equal(f.store.snapshot().sessions[0].statusRevision, 3);
  f.hook("PermissionRequest", { observation_id: "permission-two" });
  s = f.store.snapshot().sessions[0];
  assert.equal(s.status, "waiting");
  assert.equal(s.statusRevision, 4);
  f.hook("Stop", { turn_id: "two", observation_id: "stop-two" });
  s = f.store.snapshot().sessions[0];
  f.store.action("review", { id: s.id, resultRevision: s.resultRevision });
  assert.equal(f.store.snapshot().sessions[0].unread, true);
});

test("markUnread persists manual unread, protects against stale reads and leaves other session data intact", (t) => {
  const f = fixture(t);
  f.hook("SessionStart");
  const initial = f.store.snapshot().sessions[0];
  assert.equal(initial.status, "unknown");
  assert.equal(initial.statusRevision, 0);
  assert.equal(initial.unread, false);
  assert.deepEqual(f.store.action("markUnread", { id: initial.id }), {
    revision: 1,
  });
  assert.deepEqual(f.store.snapshot().sessions[0], {
    ...initial,
    statusRevision: 1,
    unread: true,
  });
  // A second menu action and an acknowledgement from the old view cannot clear it.
  assert.deepEqual(f.store.action("markUnread", { id: initial.id }), {
    revision: 1,
  });
  f.store.action("markRead", { id: initial.id, statusRevision: 0 });
  f.restart();
  assert.equal(f.store.snapshot().sessions[0].unread, true);
  f.store.action("markRead", { id: initial.id, statusRevision: 1 });
  assert.equal(f.store.snapshot().sessions[0].unread, false);

  f.hook("Stop", { turn_id: "completed" });
  let s = f.store.snapshot().sessions[0];
  assert.equal(s.attention, true);
  f.store.action("markRead", { id: s.id, statusRevision: s.statusRevision });
  f.hook("SessionStart", { session_id: "another-session" });
  const before = f.store.snapshot().sessions;
  s = before.find((item) => item.id === initial.id);
  const other = before.find((item) => item.id !== initial.id);
  const result = f.store.action("markUnread", { id: s.id });
  assert.equal(result.revision, s.statusRevision + 1);
  assert.deepEqual(
    f.store.snapshot().sessions.find((item) => item.id === s.id),
    { ...s, statusRevision: result.revision, unread: true },
  );
  assert.deepEqual(
    f.store.snapshot().sessions.find((item) => item.id === other.id),
    other,
  );
  for (const invalid of ["missing-session", null])
    assert.throws(() => f.store.action("markUnread", { id: invalid }), {
      code: "SESSION_NOT_FOUND",
    });
  const saved = f.store.action("backup");
  f.store.action("markRead", { id: s.id, statusRevision: result.revision });
  f.store.action("restore", saved);
  assert.equal(
    f.store.snapshot().sessions.find((item) => item.id === s.id).unread,
    true,
  );
});

test("v6 migration and backup restoration start existing sessions read and retain their metadata", (t) => {
  const f = fixture(t);
  f.hook("Stop");
  const original = f.store.snapshot().sessions[0];
  const raw = new DatabaseSync(f.store.filename);
  raw.exec(
    "ALTER TABLE observations DROP COLUMN notification_status; ALTER TABLE tasks DROP COLUMN sort_order; DROP TABLE excluded_paths; ALTER TABLE sessions DROP COLUMN status_revision; ALTER TABLE sessions DROP COLUMN read_status_revision; PRAGMA user_version=6",
  );
  raw.close();
  f.restart();
  let s = f.store.snapshot().sessions[0];
  assert.deepEqual(s, { ...original, statusRevision: 0, unread: false });
  const backupDir = path.join(f.root, "data", "backups");
  const old = path.join(
    backupDir,
    fs
      .readdirSync(backupDir)
      .find((name) => name.startsWith("before-migration")),
  );
  const oldDb = new DatabaseSync(old, { readOnly: true });
  assert.equal(oldDb.prepare("PRAGMA user_version").get().user_version, 6);
  oldDb.close();
  f.hook("UserPromptSubmit", { turn_id: "later" });
  assert.equal(f.store.snapshot().sessions[0].unread, true);
  const current = f.store.action("backup");
  f.store.action("restore", { path: old });
  assert.deepEqual(f.store.snapshot().sessions[0], s);
  f.store.action("restore", current);
  assert.equal(f.store.snapshot().sessions[0].unread, true);
  assert.equal(f.store.snapshot().sessions[0].statusRevision, 1);
});

test("task deletion checks revisions, preserves other records and persists multiline titles", (t) => {
  const f = fixture(t);
  f.hook("SessionStart");
  const session = f.store.snapshot().sessions[0];
  const title = "最初の手順\n次の手順";
  const task = f.store.action("task", {
    title,
    sessionId: session.id,
    projectId: f.p.id,
  });
  const other = f.store.action("task", { title: "残すタスク" });
  f.restart();
  assert.equal(
    f.store.snapshot().tasks.find((x) => x.id === task.id).title,
    title,
  );
  const updated = f.store.action("task", {
    id: task.id,
    expectedRevision: task.revision,
    status: "doing",
  });
  for (const expectedRevision of [
    undefined,
    task.revision,
    String(updated.revision),
  ]) {
    assert.throws(() =>
      f.store.action("deleteTask", { id: task.id, expectedRevision }),
    );
    assert.equal(f.store.snapshot().tasks.length, 2);
  }
  assert.throws(() =>
    f.store.action("deleteTask", { id: "missing", expectedRevision: 1 }),
  );
  assert.deepEqual(
    f.store.action("deleteTask", {
      id: task.id,
      expectedRevision: updated.revision,
    }),
    { id: task.id },
  );
  assert.throws(() =>
    f.store.action("deleteTask", {
      id: task.id,
      expectedRevision: updated.revision,
    }),
  );
  f.restart();
  assert.deepEqual(
    f.store.snapshot().tasks.map((x) => x.id),
    [other.id],
  );
  assert.equal(f.store.snapshot().sessions[0].id, session.id);
  assert.equal(f.store.snapshot().projects.length, 1);
});

test("task ordering migrates v8, isolates session slots, rejects conflicts and restores backups", (t) => {
  const f = fixture(t);
  f.hook("SessionStart");
  const sessionId = f.store.snapshot().sessions[0].id;
  const a = f.store.action("task", { title: "A", sessionId });
  const b = f.store.action("task", { title: "B" });
  const c = f.store.action("task", { title: "C", sessionId });
  const ids = () => f.store.snapshot().tasks.map((t) => t.id);
  const raw = new DatabaseSync(f.store.filename);
  raw.exec(
    "ALTER TABLE observations DROP COLUMN notification_status; ALTER TABLE tasks DROP COLUMN sort_order; PRAGMA user_version=8",
  );
  raw.close();
  f.restart();
  assert.deepEqual(ids(), [c.id, b.id, a.id]);
  const legacy = path.join(
    f.root,
    "data",
    "backups",
    fs
      .readdirSync(path.join(f.root, "data", "backups"))
      .find((n) => n.startsWith("before-migration")),
  );
  const before = f.store.snapshot().tasks;
  assert.deepEqual(
    f.store.action("reorderTasks", {
      sessionId,
      expectedIds: [c.id, a.id],
      ids: [a.id, c.id],
    }),
    { ok: true },
  );
  assert.deepEqual(ids(), [a.id, b.id, c.id]);
  for (const args of [
    { sessionId, expectedIds: [c.id, a.id], ids: [a.id, c.id] },
    { sessionId, expectedIds: [a.id, c.id], ids: [a.id, a.id] },
    { sessionId, expectedIds: [a.id, c.id], ids: [a.id, b.id] },
    { sessionId, expectedIds: [a.id, c.id], ids: [a.id] },
    { sessionId: "missing", expectedIds: [], ids: [] },
  ])
    assert.throws(() => f.store.action("reorderTasks", args));
  assert.deepEqual(ids(), [a.id, b.id, c.id]);
  assert.deepEqual(
    [...f.store.snapshot().tasks].sort((a, b) => a.id.localeCompare(b.id)),
    [...before].sort((a, b) => a.id.localeCompare(b.id)),
  );
  const backup = f.store.action("backup");
  f.store.action("reorderTasks", {
    sessionId: null,
    expectedIds: ids(),
    ids: [b.id, c.id, a.id],
  });
  f.restart();
  assert.deepEqual(ids(), [b.id, c.id, a.id]);
  f.store.action("restore", backup);
  assert.deepEqual(ids(), [a.id, b.id, c.id]);
  f.store.action("restore", { path: legacy });
  assert.deepEqual(ids(), [c.id, b.id, a.id]);
  const d = f.store.action("task", { title: "new" });
  assert.deepEqual(ids(), [d.id, c.id, b.id, a.id]);
});

test("only entering done moves a task to the end of the manual order", (t) => {
  const f = fixture(t);
  const task = (args) => f.store.action("task", args);
  const ids = () => f.store.snapshot().tasks.map((t) => t.id);
  const a = task({ title: "A" }).id;
  const b = task({ title: "B", status: "doing" }).id;
  const c = task({ title: "C", status: "done" }).id;
  assert.deepEqual(ids(), [b, a, c]);
  assert.throws(() => task({ id: b, expectedRevision: 0, status: "done" }));
  assert.deepEqual(ids(), [b, a, c]);
  task({ id: b, expectedRevision: 1, status: "done" });
  assert.deepEqual(ids(), [a, c, b]);
  f.store.action("reorderTasks", {
    sessionId: null,
    expectedIds: ids(),
    ids: [b, a, c],
  });
  task({ id: b, expectedRevision: 2, title: "changed" });
  task({ id: b, expectedRevision: 3, status: "done" });
  assert.deepEqual(ids(), [b, a, c]);
  task({ id: b, expectedRevision: 4, status: "todo" });
  assert.deepEqual(ids(), [b, a, c]);
  task({ id: b, expectedRevision: 5, status: "done" });
  f.restart();
  assert.deepEqual(ids(), [a, c, b]);
});

test("task links validate changes, retain historical differences and allow unlinking", (t) => {
  const f = fixture(t);
  f.hook("SessionStart");
  const sessionId = f.store.snapshot().sessions[0].id;
  const task = f.store.action("task", { title: "所属設定", projectId: f.p.id });
  for (const args of [{ sessionId }, { projectId: null, sessionId }]) {
    assert.throws(
      () =>
        f.store.action("task", {
          ...task,
          expectedRevision: task.revision,
          ...args,
        }),
      { code: "INVALID_TASK_LINK" },
    );
  }
  const linked = f.store.action("task", {
    id: task.id,
    expectedRevision: task.revision,
    projectId: f.p.id,
    sessionId,
  });
  f.store.action("move", {
    ids: [sessionId],
    projectId: null,
    expectedRevisions: { [sessionId]: 0 },
  });
  const edited = f.store.action("task", {
    id: task.id,
    expectedRevision: linked.revision,
    title: "名前変更",
    status: "doing",
  });
  let saved = f.store.snapshot().tasks[0];
  assert.equal(saved.projectId, f.p.id);
  assert.equal(saved.sessionId, sessionId);
  f.store.action("task", {
    id: task.id,
    expectedRevision: edited.revision,
    projectId: f.p.id,
    sessionId: null,
  });
  f.restart();
  saved = f.store.snapshot().tasks[0];
  assert.equal(saved.projectId, f.p.id);
  assert.equal(saved.sessionId, null);
  assert.equal(saved.title, "名前変更");
  assert.equal(saved.status, "doing");
  assert.throws(
    () =>
      f.store.action("task", { title: "不一致", projectId: f.p.id, sessionId }),
    { code: "INVALID_TASK_LINK" },
  );
});

test("linkTasks links project and unassigned tasks atomically without changing progress or order", (t) => {
  const f = fixture(t);
  f.hook("SessionStart");
  const sessionId = f.store.snapshot().sessions[0].id;
  const first = f.store.action("task", {
    title: "計画",
    projectId: f.p.id,
    status: "doing",
  });
  const second = f.store.action("task", { title: "未所属", status: "done" });
  const untouched = f.store.action("task", { title: "残す" });
  const before = f.store.snapshot().tasks;
  assert.deepEqual(
    f.store.action("linkTasks", {
      sessionId,
      projectId: f.p.id,
      tasks: [first, second].map((task) => ({
        id: task.id,
        expectedRevision: task.revision,
      })),
    }),
    { ok: true },
  );
  f.restart();
  const after = f.store.snapshot().tasks;
  assert.deepEqual(
    after.map((task) => task.id),
    before.map((task) => task.id),
  );
  for (const task of after) {
    const old = before.find((row) => row.id === task.id);
    if (task.id === untouched.id) assert.deepEqual(task, old);
    else {
      assert.equal(task.sessionId, sessionId);
      assert.equal(task.projectId, f.p.id);
      assert.equal(task.revision, old.revision + 1);
      assert.equal(task.title, old.title);
      assert.equal(task.status, old.status);
    }
  }
});

test("linkTasks rejects stale, duplicate, related, missing and different-project targets without partial writes", (t) => {
  const f = fixture(t);
  f.hook("SessionStart");
  const sessionId = f.store.snapshot().sessions[0].id;
  const folder = path.join(f.root, "other-project");
  fs.mkdirSync(folder);
  const otherProject = f.store.action("folder", {
    path: folder,
    name: "別案件",
  });
  const first = f.store.action("task", { title: "先頭", projectId: f.p.id });
  const other = f.store.action("task", {
    title: "別所属",
    projectId: otherProject.id,
  });
  const related = f.store.action("task", {
    title: "関連済み",
    projectId: f.p.id,
    sessionId,
  });
  const ref = (task) => ({ id: task.id, expectedRevision: task.revision });
  const before = f.store.snapshot().tasks;
  for (const tasks of [
    [],
    [ref(first), ref(first)],
    [ref(first), ref(other)],
    [ref(first), ref(related)],
    [ref(first), { id: "missing", expectedRevision: 1 }],
    [ref(first), { id: other.id, expectedRevision: 0 }],
    [ref(first), null],
  ]) {
    assert.throws(() =>
      f.store.action("linkTasks", { sessionId, projectId: f.p.id, tasks }),
    );
    assert.deepEqual(f.store.snapshot().tasks, before);
  }
  for (const args of [
    { sessionId, projectId: otherProject.id },
    { sessionId: "missing", projectId: f.p.id },
    { sessionId },
  ]) {
    assert.throws(() =>
      f.store.action("linkTasks", { ...args, tasks: [ref(first)] }),
    );
    assert.deepEqual(f.store.snapshot().tasks, before);
  }
  f.store.action("move", {
    ids: [sessionId],
    projectId: null,
    expectedRevisions: { [sessionId]: 0 },
  });
  assert.throws(() =>
    f.store.action("linkTasks", {
      sessionId,
      projectId: f.p.id,
      tasks: [ref(first)],
    }),
  );
  assert.deepEqual(f.store.snapshot().tasks, before);
});
