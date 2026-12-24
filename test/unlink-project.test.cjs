"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { openStore } = require("../src/store.cjs");
function fixture(t) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "awh-unlink-")),
  );
  for (const name of ["work", "work/child", "work/child/deep", "other"])
    fs.mkdirSync(path.join(root, name), { recursive: true });
  let store = openStore(path.join(root, "data"));
  t.after(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    root,
    get store() {
      return store;
    },
    restart() {
      store.close();
      store = openStore(path.join(root, "data"));
    },
    project(name) {
      return store.action("folder", { path: path.join(root, name) });
    },
    hook(folder, id) {
      return store.ingest("codex", {
        cwd: folder,
        session_id: id,
        hook_event_name: "Stop",
      });
    },
  };
}
test("unlink deletes related application records and preserves folder contents, other projects and backups", (t) => {
  const f = fixture(t),
    removed = f.project("work"),
    kept = f.project("other");
  const marker = path.join(removed.path, "preserve.txt");
  fs.writeFileSync(marker, "project-owned content");
  fs.symlinkSync("preserve.txt", path.join(removed.path, "preserve-link"));
  const before = fs.statSync(marker);
  f.hook(removed.path, "remove-session");
  f.hook(kept.path, "keep-session");
  const session = f.store
    .snapshot()
    .sessions.find((s) => s.projectId === removed.id);
  f.store.action("note", {
    id: session.id,
    free: "private-note",
    expectedRevision: 0,
    mutationId: "note-mutation",
  });
  const item = f.store.action("addNext", {
    id: session.id,
    text: "finished-item",
    expectedRevision: 1,
  });
  f.store.action("completeNext", {
    id: session.id,
    itemId: item.itemId,
    expectedRevision: 2,
  });
  f.store.action("addNext", {
    id: session.id,
    text: "pending-item",
    expectedRevision: 3,
  });
  f.store.action("review", { id: session.id, resultRevision: 1 });
  f.store.action("task", {
    title: "remove-task",
    projectId: removed.id,
    sessionId: session.id,
  });
  f.store.action("task", { title: "keep-task", projectId: kept.id });
  f.store.action("move", {
    ids: [session.id],
    projectId: null,
    expectedRevisions: { [session.id]: 0 },
    mutationId: "move-mutation",
  });
  const backup = f.store.action("backup"),
    bytes = fs.readFileSync(backup.path);
  const keepBefore = f.store
    .snapshot()
    .sessions.find((s) => s.projectId === kept.id);
  assert.deepEqual(f.store.action("unlinkProject", { id: removed.id }), {
    unlinked: true,
  });
  const state = f.store.snapshot();
  assert.deepEqual(
    state.projects.map((p) => p.id),
    [kept.id],
  );
  assert.deepEqual(state.sessions, [keepBefore]);
  assert.deepEqual(
    state.tasks.map((x) => x.title),
    ["keep-task"],
  );
  assert(state.connections.every((c) => c.path !== removed.path));
  const raw = new DatabaseSync(f.store.filename, { readOnly: true });
  try {
    for (const table of [
      "runs",
      "results",
      "reviews",
      "note_versions",
      "pending_next",
      "completed_next",
    ])
      assert.equal(
        raw
          .prepare(`SELECT count(*) AS n FROM ${table} WHERE session_id=?`)
          .get(session.id).n,
        0,
        table,
      );
    assert.equal(
      raw
        .prepare("SELECT count(*) AS n FROM observations WHERE session_id=?")
        .get(session.id).n,
      0,
    );
    assert.equal(raw.prepare("SELECT count(*) AS n FROM moves").get().n, 0);
    assert.equal(
      raw
        .prepare("SELECT count(*) AS n FROM mutations WHERE id='move-mutation'")
        .get().n,
      0,
    );
    assert.deepEqual(raw.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    raw.close();
  }
  assert.equal(fs.readFileSync(marker, "utf8"), "project-owned content");
  assert.equal(fs.statSync(marker).mtimeMs, before.mtimeMs);
  assert.equal(
    fs.readlinkSync(path.join(removed.path, "preserve-link")),
    "preserve.txt",
  );
  assert.deepEqual(fs.readFileSync(backup.path), bytes);
  f.restart();
  assert.deepEqual(f.store.snapshot().sessions, [keepBefore]);
  f.store.action("restore", backup);
  assert(f.store.snapshot().projects.some((p) => p.id === removed.id));
  assert.equal(
    f.store.snapshot().sessions.find((s) => s.id === session.id).notes.free,
    "private-note",
  );
});
test("unlink rejects unknown IDs without changing state", (t) => {
  const f = fixture(t);
  f.project("work");
  const before = f.store.snapshot();
  assert.throws(() => f.store.action("unlinkProject", { id: "missing" }), {
    code: "PROJECT_NOT_FOUND",
  });
  assert.deepEqual(f.store.snapshot(), before);
});
test("unlink preserves separately registered descendants and blocks parent fallback until explicit registration", (t) => {
  const f = fixture(t),
    parent = f.project("work"),
    child = f.project("work/child"),
    deep = f.project("work/child/deep");
  f.hook(parent.path, "parent");
  f.hook(child.path, "child");
  f.hook(deep.path, "deep");
  const deepBefore = f.store
    .snapshot()
    .sessions.find((s) => s.projectId === deep.id);
  f.store.action("unlinkProject", { id: child.id });
  assert.deepEqual(
    f.store.snapshot().sessions.find((s) => s.projectId === deep.id),
    deepBefore,
  );
  assert.throws(() => f.hook(child.path, "late-event"));
  f.hook(deep.path, "deep-later");
  f.restart();
  assert.throws(() => f.hook(child.path, "late-after-restart"));
  const readded = f.project("work/child");
  f.hook(child.path, "new-session");
  assert(f.store.snapshot().sessions.some((s) => s.projectId === readded.id));
  f.store.action("unlinkProject", { id: parent.id });
  assert(f.store.snapshot().projects.some((p) => p.id === deep.id));
  assert(f.store.snapshot().projects.some((p) => p.id === readded.id));
});
test("unlink restores foreign-source manually assigned sessions to their source project", (t) => {
  const f = fixture(t),
    removed = f.project("work"),
    kept = f.project("other");
  f.hook(kept.path, "foreign-session");
  const original = f.store.snapshot().sessions[0];
  f.store.action("move", {
    ids: [original.id],
    projectId: removed.id,
    expectedRevisions: { [original.id]: 0 },
  });
  f.store.action("unlinkProject", { id: removed.id });
  const after = f.store.snapshot().sessions[0];
  assert.equal(after.id, original.id);
  assert.equal(after.projectId, kept.id);
  assert.equal(after.assignmentMode, "auto");
});
test("unlink exclusion survives v8 backups and v7 upgrade retains existing project data", (t) => {
  const f = fixture(t),
    parent = f.project("work"),
    child = f.project("work/child");
  f.hook(parent.path, "keep");
  const original = f.store.snapshot().sessions[0];
  const legacy = new DatabaseSync(f.store.filename);
  legacy.exec(
    "ALTER TABLE observations DROP COLUMN notification_status; ALTER TABLE tasks DROP COLUMN sort_order; DROP TABLE excluded_paths; PRAGMA user_version=7",
  );
  legacy.close();
  f.restart();
  assert.equal(f.store.snapshot().schemaVersion, 10);
  assert.deepEqual(f.store.snapshot().sessions, [original]);
  const backups = path.join(f.root, "data/backups");
  const old = fs
    .readdirSync(backups)
    .find((name) => name.startsWith("before-migration"));
  const oldDb = new DatabaseSync(path.join(backups, old), { readOnly: true });
  assert.equal(oldDb.prepare("PRAGMA user_version").get().user_version, 7);
  oldDb.close();
  f.store.action("unlinkProject", { id: child.id });
  const hashes = f.store.snapshot().excludedPaths;
  assert.equal(hashes.length, 1);
  assert.match(hashes[0], /^[a-f0-9]{64}$/);
  assert(!JSON.stringify(f.store.snapshot()).includes(child.path));
  assert.throws(
    () =>
      f.store.action("inventory", {
        provider: "codex",
        path: child.path,
        items: [{ id: "blocked" }],
      }),
    { code: "OUTSIDE_SELECTED_FOLDERS" },
  );
  assert.throws(
    () =>
      f.store.action("backfill", {
        groups: [
          {
            id: parent.id,
            path: parent.path,
            items: [{ provider: "codex", id: "blocked", path: child.path }],
          },
        ],
      }),
    { code: "IMPORT_OUTSIDE_PROJECT" },
  );
  const saved = f.store.action("backup");
  f.project("work/child");
  f.store.action("restore", saved);
  assert.deepEqual(f.store.snapshot().excludedPaths, hashes);
  assert.throws(() => f.hook(child.path, "blocked-after-restore"), {
    code: "OUTSIDE_SELECTED_FOLDERS",
  });
  f.store.action("restore", { path: path.join(backups, old) });
  assert.deepEqual(f.store.snapshot().excludedPaths, []);
  assert(f.store.snapshot().projects.some((p) => p.id === child.id));
});
test("failure at the final delete rolls back all related data and exclusions", (t) => {
  const f = fixture(t),
    project = f.project("work");
  f.hook(project.path, "before");
  const before = f.store.snapshot();
  const raw = new DatabaseSync(f.store.filename);
  raw.exec(
    "CREATE TRIGGER reject_delete BEFORE DELETE ON projects BEGIN SELECT RAISE(ABORT,'synthetic failure'); END",
  );
  raw.close();
  assert.throws(
    () => f.store.action("unlinkProject", { id: project.id }),
    /synthetic failure/,
  );
  assert.deepEqual(f.store.snapshot(), before);
});
