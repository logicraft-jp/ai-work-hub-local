"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { DatabaseSync } = require("node:sqlite"),
  { openStore } = require("../src/store.cjs");

function fixture(t, seed = () => {}) {
  const root = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "awh-session-merge-")),
    ),
    dir = path.join(root, "data"),
    folder = path.join(root, "project"),
    child = path.join(folder, "child"),
    other = path.join(root, "other");
  for (const p of [child, other]) fs.mkdirSync(p, { recursive: true });
  let store = openStore(dir);
  const project = store.action("folder", { path: folder, name: "架空案件" }),
    second = store.action("folder", { path: other, name: "別の架空案件" });
  store.close();
  const raw = new DatabaseSync(path.join(dir, "hub.sqlite"));
  raw.exec(
    "ALTER TABLE observations DROP COLUMN notification_status; ALTER TABLE tasks DROP COLUMN sort_order; DROP TABLE excluded_paths; ALTER TABLE sessions DROP COLUMN status_revision; ALTER TABLE sessions DROP COLUMN read_status_revision; ALTER TABLE sessions DROP COLUMN kind; ALTER TABLE sessions DROP COLUMN parent_native_id; DROP INDEX IF EXISTS sessions_identity;",
  );
  if (
    raw
      .prepare("pragma table_info(sessions)")
      .all()
      .some((c) => c.name === "source_project_id")
  )
    raw.exec("ALTER TABLE sessions DROP COLUMN source_project_id;");
  raw.exec("PRAGMA user_version=4;");
  const insert = raw.prepare(
    "INSERT INTO sessions(id,provider,namespace,native_id,folder,project_id,title,assignment_mode,assignment_revision,free_note,note_revision,result_revision,reviewed_revision,status,last_observed_at,current_source_at,current_run) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  );
  insert.run(
    "first",
    "claude",
    "claude",
    "shared",
    folder,
    project.id,
    "取得したタイトル",
    "auto",
    0,
    "一つ目の自由メモ",
    1,
    2,
    1,
    "running",
    "2026-12-01T00:00:00Z",
    "2026-12-01T00:00:00Z",
    "run",
  );
  insert.run(
    "second",
    "claude",
    "claude",
    "shared",
    child,
    second.id,
    null,
    "manual",
    2,
    "二つ目の自由メモ",
    1,
    1,
    0,
    "observed",
    "2026-12-02T00:00:00Z",
    "2026-12-02T00:00:00Z",
    "run",
  );
  insert.run(
    "other-project",
    "claude",
    "claude",
    "shared",
    other,
    second.id,
    "別の会話",
    "auto",
    0,
    "",
    0,
    0,
    0,
    "unknown",
    null,
    null,
    null,
  );
  insert.run(
    "other-provider",
    "codex",
    "codex",
    "shared",
    folder,
    project.id,
    null,
    "auto",
    0,
    "",
    0,
    0,
    0,
    "unknown",
    null,
    null,
    null,
  );
  for (const [id, sid, revision] of [
    ["observed-1", "first", 1],
    ["observed-2", "first", 2],
    ["observed-3", "second", 1],
  ]) {
    raw
      .prepare(
        "INSERT INTO observations(id,provider,folder,session_id,native_id,event,received_at) VALUES(?,?,?,?,?,'Stop','2026-12-02T00:00:00Z')",
      )
      .run(id, "claude", sid === "first" ? folder : child, sid, "shared");
    raw.prepare("INSERT INTO results VALUES(?,?,?)").run(sid, revision, id);
  }
  raw
    .prepare("INSERT INTO reviews VALUES('first',1,'2026-12-01T01:00:00Z')")
    .run();
  for (const sid of ["first", "second"]) {
    raw
      .prepare(
        "INSERT INTO note_versions VALUES(?,1,?,'','2026-12-01T00:00:00Z')",
      )
      .run(sid, sid + "の旧版メモ");
    raw
      .prepare("INSERT INTO pending_next VALUES(?,?,?,0)")
      .run(sid + "-pending", sid, sid + "の次回メモ");
    raw
      .prepare(
        "INSERT INTO completed_next VALUES(?,?,?,'2026-12-01T00:00:00Z')",
      )
      .run(sid + "-done", sid, sid + "の完了メモ");
    raw
      .prepare("INSERT INTO tasks VALUES(?,?, 'todo',?,?,1)")
      .run(sid + "-task", sid + "のタスク", project.id, sid);
  }
  raw
    .prepare(
      "INSERT INTO runs VALUES('first','run','running','2026-12-01T00:00:00Z')",
    )
    .run();
  raw
    .prepare(
      "INSERT INTO runs VALUES('second','run','observed','2026-12-02T00:00:00Z')",
    )
    .run();
  raw
    .prepare("INSERT INTO moves VALUES('old-move',?,?,0)")
    .run(
      JSON.stringify([
        { id: "second", projectId: project.id, mode: "auto", revision: 1 },
      ]),
      JSON.stringify([{ id: "second", revision: 2 }]),
    );
  seed(raw, { folder, child, other, project, second });
  raw.close();
  store = openStore(dir);
  t.after(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    dir,
    folder,
    child,
    other,
    project,
    second,
    get store() {
      return store;
    },
    restart() {
      store.close();
      store = openStore(dir);
    },
  };
}

test("v4 migration merges folder duplicates and preserves notes, tasks, result review state and history", (t) => {
  const f = fixture(t),
    snap = f.store.snapshot();
  assert.equal(snap.schemaVersion, 10);
  assert.equal(snap.sessions.length, 3);
  const merged = snap.sessions.find(
    (s) => s.provider === "claude" && s.title === "取得したタイトル",
  );
  assert(merged);
  assert.equal(merged.folder, f.folder);
  assert.equal(merged.projectId, f.second.id);
  assert.equal(merged.assignmentMode, "manual");
  assert.match(merged.notes.free, /一つ目の自由メモ/);
  assert.match(merged.notes.free, /二つ目の自由メモ/);
  assert.equal(merged.resultRevision - merged.reviewedRevision, 2);
  assert.equal(merged.status, "observed");
  assert.deepEqual(
    new Set(merged.nextItems.map((x) => x.id)),
    new Set(["first-pending", "second-pending"]),
  );
  assert.equal(snap.completedNext.length, 2);
  assert(snap.completedNext.every((x) => x.sessionId === merged.id));
  assert.equal(snap.tasks.length, 2);
  assert(snap.tasks.every((x) => x.sessionId === merged.id));
  const raw = new DatabaseSync(f.store.filename, { readOnly: true });
  assert.deepEqual(raw.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(
    raw.prepare("PRAGMA integrity_check").get().integrity_check,
    "ok",
  );
  assert.equal(
    raw
      .prepare("SELECT source_project_id FROM sessions WHERE id=?")
      .get(merged.id).source_project_id,
    f.project.id,
  );
  assert.equal(
    raw
      .prepare("SELECT count(*) n FROM results WHERE session_id=?")
      .get(merged.id).n,
    3,
  );
  assert.equal(
    raw
      .prepare("SELECT count(*) n FROM observations WHERE session_id=?")
      .get(merged.id).n,
    3,
  );
  const versions = raw
    .prepare("SELECT free_note FROM note_versions WHERE session_id=?")
    .all(merged.id)
    .map((r) => r.free_note);
  assert(versions.includes("firstの旧版メモ"));
  assert(versions.includes("secondの旧版メモ"));
  assert.equal(
    raw
      .prepare("SELECT status FROM runs WHERE session_id=? AND native_id='run'")
      .get(merged.id).status,
    "observed",
  );
  assert.equal(
    raw.prepare("SELECT undone FROM moves WHERE id='old-move'").get().undone,
    1,
  );
  raw.close();
  const before = f.store.snapshot();
  f.restart();
  assert.deepEqual(f.store.snapshot(), before);
});

test("v4 migration backup remains restorable and repeated migration produces the same merged data", (t) => {
  const f = fixture(t),
    before = f.store.snapshot(),
    backups = fs
      .readdirSync(path.join(f.dir, "backups"))
      .filter((n) => n.startsWith("before-migration-"));
  assert.equal(backups.length, 1);
  const oldPath = path.join(f.dir, "backups", backups[0]),
    old = new DatabaseSync(oldPath, { readOnly: true });
  assert.equal(old.prepare("PRAGMA user_version").get().user_version, 4);
  assert.equal(old.prepare("SELECT count(*) n FROM sessions").get().n, 4);
  old.close();
  f.store.action("restore", { path: oldPath });
  const after = f.store.snapshot();
  // Migrations can add a fresh history timestamp, but identity and user data stay stable.
  assert.deepEqual(after, before);
  const currentBackup = f.store.action("backup");
  const merged = after.sessions.find((s) => s.notes.free.includes("一つ目"));
  f.store.action("note", {
    id: merged.id,
    expectedRevision: merged.noteRevision,
    free: "一時編集",
  });
  f.store.action("restore", currentBackup);
  assert.deepEqual(f.store.snapshot(), after);
});

test("Codex inventory and hook namespaces merge without absorbing distinct child IDs", (t) => {
  const f = fixture(t, (raw, { folder, project }) => {
    raw
      .prepare(
        "INSERT INTO sessions(id,provider,namespace,native_id,folder,project_id,title) VALUES('codex-child','codex','codex-subagent','shared',?,?,NULL)",
      )
      .run(folder, project.id);
    raw
      .prepare(
        "INSERT INTO sessions(id,provider,namespace,native_id,folder,project_id,title) VALUES('codex-distinct','codex','codex-subagent','distinct-child',?,?,NULL)",
      )
      .run(folder, project.id);
  });
  const codex = f.store
    .snapshot()
    .sessions.filter((s) => s.provider === "codex");
  assert.equal(codex.length, 2);
  const shared = codex.find((s) => s.nativeId === "shared");
  assert.equal(shared.namespace, "codex-subagent");
  f.store.action("inventory", {
    provider: "codex",
    path: f.folder,
    items: [{ id: "shared", title: "子のタイトル" }],
  });
  f.store.ingest("codex", {
    hook_event_name: "SubagentStop",
    cwd: f.child,
    thread_id: "shared",
    session_id: "parent",
    agent_id: "agent",
    observation_id: "after-migration",
    timestamp: "2026-12-03T00:00:00Z",
  });
  const after = f.store
    .snapshot()
    .sessions.filter((s) => s.provider === "codex");
  assert.equal(after.length, 2);
  assert.equal(after.find((s) => s.nativeId === "shared").id, shared.id);
  assert.equal(
    after.find((s) => s.nativeId === "shared").title,
    "子のタイトル",
  );
});

test("failed v4 migration rolls back all changes and leaves an intact pre-migration backup", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "awh-rollback-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const db = openStore(root),
    filename = db.filename;
  db.close();
  const raw = new DatabaseSync(filename);
  raw.exec(`ALTER TABLE observations DROP COLUMN notification_status; ALTER TABLE tasks DROP COLUMN sort_order; DROP TABLE excluded_paths; ALTER TABLE sessions DROP COLUMN status_revision; ALTER TABLE sessions DROP COLUMN read_status_revision; ALTER TABLE sessions DROP COLUMN kind; ALTER TABLE sessions DROP COLUMN parent_native_id; DROP INDEX sessions_identity;
    ALTER TABLE sessions DROP COLUMN source_project_id;
    PRAGMA user_version=4;
    INSERT INTO sessions(id,provider,namespace,native_id,folder) VALUES('legacy','claude','claude','orphan','/unregistered');`);
  raw.close();
  assert.throws(() => openStore(root), { code: "MISSING_SOURCE_PROJECT" });
  const backups = fs.readdirSync(path.join(root, "backups"));
  assert.equal(backups.length, 1);
  for (const file of [filename, path.join(root, "backups", backups[0])]) {
    const check = new DatabaseSync(file, { readOnly: true });
    assert.equal(check.prepare("pragma user_version").get().user_version, 4);
    assert.equal(check.prepare("SELECT id FROM sessions").get().id, "legacy");
    assert(
      !check
        .prepare("pragma table_info(sessions)")
        .all()
        .some((col) => col.name === "source_project_id"),
    );
    check.close();
  }
});
