"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { DatabaseSync } = require("node:sqlite");
const { openStore } = require("../src/store.cjs");
function fixture(t) {
  const root = fs.mkdtempSync("/private/tmp/awh-backfill-");
  for (const p of ["/work/child", "/outside"])
    fs.mkdirSync(root + p, { recursive: true });
  const db = openStore(root + "/data");
  const project = db.action("folder", { path: root + "/work" });
  const child = db.action("folder", { path: root + "/work/child" });
  t.after(() => {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const item = (id, extra = {}) => ({
    provider: "codex",
    id,
    path: project.path,
    updatedAt: 1000,
    archived: false,
    ...extra,
  });
  const group = (items, target = project) => ({
    id: target.id,
    path: target.path,
    items,
  });
  return { root, db, project, child, item, group };
}
test("backfill imports metadata once without observations, attention, connections or duplicate identities", (t) => {
  const f = fixture(t),
    rows = [
      f.item("a", { title: "架空セッション" }),
      f.item("a", { title: "架空セッション" }),
      f.item("a", { provider: "claude", updatedAt: null, archived: true }),
    ];
  assert.deepEqual(f.db.action("backfill", { groups: [f.group(rows)] }), {
    imported: 2,
    codex: 1,
    claude: 1,
  });
  const before = f.db.snapshot();
  assert.equal(before.projects.length, 2);
  assert.equal(before.connections.length, 0);
  assert(
    before.sessions.every(
      (s) =>
        !s.attention &&
        s.lastObservedAt === null &&
        s.status === "unknown" &&
        s.resultRevision === 0,
    ),
  );
  assert.equal(
    before.sessions.find((s) => s.provider === "codex").sourceUpdatedAt,
    "1970-01-01T00:00:01.000Z",
  );
  assert.deepEqual(f.db.action("backfill", { groups: [f.group(rows)] }), {
    imported: 0,
    codex: 0,
    claude: 0,
  });
  assert.deepEqual(f.db.snapshot(), before);
  const raw = new DatabaseSync(f.db.filename, { readOnly: true });
  for (const table of [
    "observations",
    "runs",
    "results",
    "reviews",
    "note_versions",
  ])
    assert.equal(raw.prepare("SELECT count(*) AS n FROM " + table).get().n, 0);
  raw.close();
});
test("backfill fills a missing title while preserving display name, notes, task, assignment and attention", (t) => {
  const f = fixture(t);
  f.db.ingest("codex", {
    hook_event_name: "Stop",
    session_id: "a",
    cwd: f.project.path,
    turn_id: "run",
  });
  const s = f.db.snapshot().sessions[0];
  f.db.action("renameSession", { id: s.id, displayName: "利用者の名前" });
  f.db.action("note", {
    id: s.id,
    expectedRevision: 0,
    free: "自由メモ",
  });
  f.db.action("addNext", { id: s.id, text: "次回メモ", expectedRevision: 1 });
  f.db.action("move", {
    ids: [s.id],
    projectId: f.child.id,
    expectedRevisions: { [s.id]: 0 },
  });
  f.db.action("task", {
    title: "架空タスク",
    sessionId: s.id,
    projectId: f.child.id,
  });
  const before = f.db.snapshot();
  assert.deepEqual(
    f.db.action("backfill", {
      groups: [
        f.group([f.item("a", { title: "後着した名前", archived: true })]),
      ],
    }),
    { imported: 0, codex: 0, claude: 0 },
  );
  before.sessions[0].title = "後着した名前";
  assert.deepEqual(f.db.snapshot(), before);
});
test("backfill respects longest registered owner and rejects stale project IDs and path escapes atomically", (t) => {
  const f = fixture(t),
    initial = f.db.snapshot();
  for (const groups of [
    [f.group([f.item("ok"), f.item("child", { path: f.child.path })])],
    [{ ...f.group([f.item("a")]), id: "stale" }],
    [f.group([f.item("ok"), f.item("outside", { path: f.root + "/outside" })])],
    [f.group([f.item("ok"), f.item("unsafe", { preview: "private" })])],
    [f.group([f.item("a"), f.item("a", { title: "conflict" })])],
  ]) {
    assert.throws(() => f.db.action("backfill", { groups }));
    assert.deepEqual(f.db.snapshot(), initial);
  }
  fs.symlinkSync(f.root + "/outside", f.project.path + "/escape");
  assert.throws(() =>
    f.db.action("backfill", {
      groups: [f.group([f.item("a", { path: f.project.path + "/escape" })])],
    }),
  );
  assert.deepEqual(f.db.snapshot(), initial);
  assert.deepEqual(
    f.db.action("backfill", {
      groups: [f.group([f.item("child", { path: f.child.path })], f.child)],
    }),
    { imported: 1, codex: 1, claude: 0 },
  );
  assert.equal(f.db.snapshot().sessions[0].projectId, f.child.id);
});

for (const op of ["backfill", "refreshMetadata"]) {
  test(
    op + " confirms unnamed Codex hooks without changing their results",
    (t) => {
      const f = fixture(t);
      f.db.ingest("codex", {
        hook_event_name: "Stop",
        session_id: "a",
        turn_id: "turn",
        cwd: f.project.path,
      });
      const before = f.db.snapshot();
      assert.equal(before.sessions[0].archived, null);
      f.db.action(op, {
        groups: [f.group([f.item("a", { updatedAt: null })])],
      });
      before.sessions[0].archived = false;
      assert.deepEqual(f.db.snapshot(), before);
    },
  );
}
