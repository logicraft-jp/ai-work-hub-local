"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { DatabaseSync } = require("node:sqlite"),
  { openStore } = require("../src/store.cjs");
function fixture(t) {
  const root = fs.mkdtempSync("/private/tmp/awh-next-"),
    dir = root + "/data",
    folder = root + "/work";
  fs.mkdirSync(folder);
  let store = openStore(dir);
  store.action("folder", { path: folder });
  const ids = ["one", "two"].map(
    (session_id) =>
      store.ingest("codex", {
        cwd: folder,
        session_id,
        hook_event_name: "SessionStart",
      }).sessionId,
  );
  t.after(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    dir,
    ids,
    get store() {
      return store;
    },
    restart() {
      store.close();
      store = openStore(dir);
    },
  };
}
const current = (f, id) => f.store.snapshot().sessions.find((s) => s.id === id);
test("multiline items keep independent IDs through edit complete reopen delete and restart", (t) => {
  const f = fixture(t),
    id = f.ids[0],
    value = "先に一覧を確認\n\n次に詳細を確認";
  f.store.action("note", { id, free: "判断の記録", expectedRevision: 0 });
  const args = { id, text: value, expectedRevision: 1, mutationId: "add" },
    a = f.store.action("addNext", args);
  assert.deepEqual(f.store.action("addNext", args), a);
  const b = f.store.action("addNext", { id, text: value, expectedRevision: 2 });
  let s = current(f, id);
  assert.equal(s.nextItems.length, 2);
  assert.notEqual(a.itemId, b.itemId);
  f.store.action("editNext", {
    id,
    itemId: a.itemId,
    text: value + "\n最終確認",
    expectedRevision: 3,
  });
  assert.equal(current(f, id).nextItems[0].id, a.itemId);
  const complete = {
    id,
    itemId: a.itemId,
    expectedRevision: 4,
    mutationId: "done",
  };
  f.store.action("completeNext", complete);
  f.store.action("completeNext", complete);
  let snap = f.store.snapshot();
  assert.equal(snap.completedNext[0].text, value + "\n最終確認");
  assert.equal(snap.completedNext[0].id, a.itemId);
  assert.deepEqual(current(f, id).nextItems, [{ id: b.itemId, text: value }]);
  f.restart();
  assert.deepEqual(f.store.snapshot(), snap);
  f.store.action("reopenNext", { id, itemId: a.itemId, expectedRevision: 5 });
  assert.deepEqual(
    current(f, id).nextItems.map((x) => x.id),
    [b.itemId, a.itemId],
  );
  f.store.action("deleteNext", { id, itemId: b.itemId, expectedRevision: 6 });
  s = current(f, id);
  assert.deepEqual(s.nextItems, [{ id: a.itemId, text: value + "\n最終確認" }]);
  assert.equal(s.notes.free, "判断の記録");
  assert.equal(f.store.snapshot().completedNext.length, 0);
  f.store.action("note", { id, free: "自由メモのみ更新", expectedRevision: 7 });
  assert.deepEqual(current(f, id).nextItems, s.nextItems);
});
test("blank oversize stale cross-session and removed item operations are rejected atomically", (t) => {
  const f = fixture(t),
    [id, other] = f.ids;
  const a = f.store.action("addNext", {
    id,
    text: "項目\n説明",
    expectedRevision: 0,
  });
  const before = f.store.snapshot();
  for (const [op, args, code] of [
    ["addNext", { id, text: " \n ", expectedRevision: 1 }, "EMPTY_NEXT_ITEM"],
    [
      "addNext",
      { id, text: "😀".repeat(20001), expectedRevision: 1 },
      "INVALID_TEXT",
    ],
    [
      "editNext",
      { id, itemId: a.itemId, text: "変更", expectedRevision: 0 },
      "NOTE_CONFLICT",
    ],
    [
      "editNext",
      { id: other, itemId: a.itemId, text: "変更", expectedRevision: 0 },
      "NEXT_ITEM_NOT_FOUND",
    ],
    [
      "deleteNext",
      { id: other, itemId: a.itemId, expectedRevision: 0 },
      "NEXT_ITEM_NOT_FOUND",
    ],
    [
      "completeNext",
      { id: other, itemId: a.itemId, expectedRevision: 0 },
      "NEXT_ITEM_NOT_FOUND",
    ],
    [
      "note",
      { id, free: "無効", next: "旧API", expectedRevision: 1 },
      "NEXT_ITEMS_REQUIRED",
    ],
  ]) {
    assert.throws(() => f.store.action(op, args), { code });
    assert.deepEqual(f.store.snapshot(), before);
  }
  f.store.action("completeNext", { id, itemId: a.itemId, expectedRevision: 1 });
  const done = f.store.snapshot();
  assert.throws(
    () =>
      f.store.action("reopenNext", {
        id: other,
        itemId: a.itemId,
        expectedRevision: 0,
      }),
    { code: "NEXT_ITEM_NOT_FOUND" },
  );
  assert.deepEqual(f.store.snapshot(), done);
  f.store.action("reopenNext", { id, itemId: a.itemId, expectedRevision: 2 });
  assert.throws(
    () =>
      f.store.action("reopenNext", {
        id,
        itemId: a.itemId,
        expectedRevision: 3,
      }),
    { code: "NEXT_ITEM_NOT_FOUND" },
  );
  f.store.action("deleteNext", { id, itemId: a.itemId, expectedRevision: 3 });
  assert.throws(
    () =>
      f.store.action("deleteNext", {
        id,
        itemId: a.itemId,
        expectedRevision: 4,
      }),
    { code: "NEXT_ITEM_NOT_FOUND" },
  );
});
test("v2 and v3 migration splits only legacy lines once, preserves completed, backup restore", (t) => {
  const f = fixture(t),
    id = f.ids[0],
    legacy = "重複\r\n\n重複\r余白  \n";
  let raw = new DatabaseSync(f.store.filename);
  raw
    .prepare(
      "update sessions set next_note=?,free_note=?,note_revision=1 where id=?",
    )
    .run(legacy, "旧自由メモ", id);
  raw.exec(
    "ALTER TABLE observations DROP COLUMN notification_status; ALTER TABLE tasks DROP COLUMN sort_order; DROP TABLE excluded_paths; ALTER TABLE sessions DROP COLUMN status_revision; ALTER TABLE sessions DROP COLUMN read_status_revision; ALTER TABLE sessions DROP COLUMN kind; ALTER TABLE sessions DROP COLUMN parent_native_id; DROP INDEX sessions_identity; ALTER TABLE sessions DROP COLUMN source_project_id; DROP TABLE pending_next; PRAGMA user_version=3;",
  );
  raw
    .prepare("insert into completed_next values(?,?,?,?)")
    .run("legacy-done", id, "完了した\n複数行", "2026-12-14T00:00:00Z");
  raw.close();
  f.restart();
  let s = current(f, id);
  assert.equal(s.notes.next, legacy);
  assert.equal(s.noteRevision, 1);
  assert.deepEqual(
    s.nextItems.map((x) => x.text),
    ["重複", "重複", "余白  "],
  );
  assert.equal(new Set(s.nextItems.map((x) => x.id)).size, 3);
  let snap = f.store.snapshot();
  f.restart();
  assert.deepEqual(f.store.snapshot(), snap);
  const old = fs
    .readdirSync(f.dir + "/backups")
    .find((n) => n.startsWith("before-migration"));
  assert(old);
  const oldDb = new DatabaseSync(f.dir + "/backups/" + old, { readOnly: true });
  assert.equal(oldDb.prepare("pragma user_version").get().user_version, 3);
  oldDb.close();
  f.store.action("reopenNext", {
    id,
    itemId: "legacy-done",
    expectedRevision: 1,
  });
  assert.equal(current(f, id).nextItems.at(-1).text, "完了した\n複数行");
  const backup = f.store.action("backup"),
    saved = f.store.snapshot();
  f.store.action("deleteNext", {
    id,
    itemId: s.nextItems[0].id,
    expectedRevision: 2,
  });
  f.store.action("restore", backup);
  assert.deepEqual(f.store.snapshot(), saved);
  f.store.action("restore", { path: f.dir + "/backups/" + old });
  assert.deepEqual(
    current(f, id).nextItems.map((x) => x.text),
    ["重複", "重複", "余白  "],
  );
  assert.equal(f.store.snapshot().completedNext[0].text, "完了した\n複数行");
  raw = new DatabaseSync(f.store.filename);
  raw.exec(
    "ALTER TABLE observations DROP COLUMN notification_status; ALTER TABLE tasks DROP COLUMN sort_order; DROP TABLE excluded_paths; ALTER TABLE sessions DROP COLUMN status_revision; ALTER TABLE sessions DROP COLUMN read_status_revision; ALTER TABLE sessions DROP COLUMN kind; ALTER TABLE sessions DROP COLUMN parent_native_id; DROP INDEX sessions_identity; ALTER TABLE sessions DROP COLUMN source_project_id; DROP TABLE pending_next; DROP TABLE completed_next; PRAGMA user_version=2;",
  );
  raw.close();
  f.restart();
  assert.equal(f.store.snapshot().schemaVersion, 10);
  assert.deepEqual(
    current(f, id).nextItems.map((x) => x.text),
    ["重複", "重複", "余白  "],
  );
  assert.deepEqual(f.store.snapshot().completedNext, []);
});
