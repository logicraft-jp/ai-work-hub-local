"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { openStore } = require("../src/store.cjs");
function fixture(t, provider = "codex") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "awh-session-end-"));
  const folder = path.join(root, "project"),
    data = path.join(root, "data");
  fs.mkdirSync(folder);
  let store = openStore(data);
  store.action("folder", { path: folder, name: "架空案件" });
  t.after(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    root,
    data,
    get store() {
      return store;
    },
    hook(event, extra = {}) {
      return store.ingest(provider, {
        session_id: "example-session",
        cwd: folder,
        hook_event_name: event,
        ...extra,
      });
    },
    session() {
      return store.snapshot().sessions[0];
    },
    restart() {
      store.close();
      store = openStore(data);
    },
  };
}
test("Codex SessionEnd without turn or source time clears running without adding results or unread", (t) => {
  const f = fixture(t);
  f.hook("UserPromptSubmit", { turn_id: "turn-one" });
  const before = f.session();
  f.hook("SessionEnd");
  const after = f.session();
  assert.equal(after.status, "unknown");
  assert.equal(after.resultRevision, before.resultRevision);
  assert.equal(after.unread, before.unread);
  assert.equal(after.statusRevision, before.statusRevision);
  assert.equal(after.attention, false);
  f.restart();
  assert.equal(f.session().status, "unknown");
});
test("SessionEnd replay does not stop a newer turn and a new end closes it", (t) => {
  const f = fixture(t);
  f.hook("UserPromptSubmit", { turn_id: "first" });
  const end = { observation_id: "first-end" };
  f.hook("SessionEnd", end);
  f.hook("UserPromptSubmit", { turn_id: "second" });
  assert.equal(f.hook("SessionEnd", end).status, "duplicate");
  assert.equal(f.session().status, "running");
  f.hook("SessionEnd", { observation_id: "second-end" });
  assert.equal(f.session().status, "unknown");
});
test("SessionEnd for a different turn or older source time leaves the current turn running", (t) => {
  const f = fixture(t);
  f.hook("UserPromptSubmit", {
    turn_id: "current",
    timestamp: "2026-12-15T01:00:00Z",
  });
  f.hook("SessionEnd", {
    turn_id: "previous",
    timestamp: "2026-12-15T01:01:00Z",
    observation_id: "other-turn-end",
  });
  assert.equal(f.session().status, "running");
  f.hook("SessionEnd", {
    timestamp: "2026-12-15T00:59:00Z",
    observation_id: "older-end",
  });
  assert.equal(f.session().status, "running");
  f.hook("SessionEnd", {
    turn_id: "current",
    timestamp: "2026-12-15T01:02:00Z",
    observation_id: "current-end",
  });
  assert.equal(f.session().status, "unknown");
});
test("SessionEnd after Stop preserves the completed result and review state", (t) => {
  const f = fixture(t);
  f.hook("UserPromptSubmit", { turn_id: "one" });
  f.hook("Stop", { turn_id: "one" });
  let s = f.session();
  f.store.action("review", { id: s.id, resultRevision: s.resultRevision });
  s = f.session();
  f.hook("SessionEnd");
  const after = f.session();
  assert.equal(after.status, "observed");
  assert.equal(after.resultRevision, s.resultRevision);
  assert.equal(after.reviewedRevision, s.reviewedRevision);
  assert.equal(after.unread, s.unread);
});
function legacyRunning(f) {
  f.hook("UserPromptSubmit", { turn_id: "legacy" });
  f.hook("SessionEnd");
  const db = new DatabaseSync(f.store.filename);
  db.exec(
    "UPDATE sessions SET status='running',current_run='legacy'; UPDATE runs SET status='running'",
  );
  return db;
}
test("opening an existing DB repairs a recorded SessionEnd and preserves notes", (t) => {
  const f = fixture(t);
  f.hook("UserPromptSubmit", { turn_id: "legacy" });
  const s = f.session();
  f.store.action("note", {
    id: s.id,
    expectedRevision: 0,
    free: "保持するメモ",
  });
  const db = legacyRunning(f);
  db.close();
  f.restart();
  const after = f.session();
  assert.equal(after.status, "unknown");
  assert.equal(after.resultRevision, 0);
  assert.equal(after.notes.free, "保持するメモ");
  f.restart();
  assert.deepEqual(f.session(), after);
});
test("restoring an old backup repairs SessionEnd without restoring a stuck running status", (t) => {
  const f = fixture(t);
  const db = legacyRunning(f);
  const backups = path.join(f.data, "backups");
  fs.mkdirSync(backups, { recursive: true });
  const saved = path.join(backups, "legacy-running.sqlite");
  db.exec(`VACUUM INTO '${saved.replaceAll("'", "''")}'`);
  db.close();
  f.restart();
  assert.equal(f.session().status, "unknown");
  f.hook("UserPromptSubmit", { turn_id: "newer" });
  assert.equal(f.session().status, "running");
  f.store.action("restore", { path: saved });
  assert.equal(f.session().status, "unknown");
  assert.equal(f.session().resultRevision, 0);
});
test("reopening does not apply an earlier SessionEnd to a subsequent turn", (t) => {
  const f = fixture(t);
  f.hook("UserPromptSubmit", { turn_id: "first" });
  f.hook("SessionEnd");
  f.hook("UserPromptSubmit", { turn_id: "second" });
  f.restart();
  assert.equal(f.session().status, "running");
  assert.equal(f.session().resultRevision, 0);
});
test("untimed Codex ends are deduplicated separately for each run", (t) => {
  const f = fixture(t);
  for (const turn_id of ["one", "two"]) {
    f.hook("UserPromptSubmit", { turn_id });
    assert.equal(f.session().status, "running");
    assert.equal(f.hook("SessionEnd").status, "accepted");
    assert.equal(f.hook("SessionEnd").status, "duplicate");
    assert.equal(f.session().status, "unknown");
  }
});

test("untimed Claude submit and end pairs remain distinct across resumed turns", (t) => {
  const f = fixture(t, "claude");
  for (let turn = 0; turn < 3; turn++) {
    assert.equal(f.hook("UserPromptSubmit").status, "accepted");
    assert.equal(f.session().status, "running");
    assert.equal(f.hook("UserPromptSubmit").status, "duplicate");
    const before = f.session();
    assert.equal(f.hook("SessionEnd").status, "accepted");
    assert.equal(f.hook("SessionEnd").status, "duplicate");
    const after = f.session();
    assert.equal(after.status, "unknown");
    assert.equal(after.resultRevision, before.resultRevision);
    assert.equal(after.unread, before.unread);
    assert.equal(after.attention, false);
  }
});
test("Claude SessionEnd after Stop keeps the result and review state", (t) => {
  const f = fixture(t, "claude");
  f.hook("UserPromptSubmit");
  f.hook("Stop");
  const completed = f.session();
  f.store.action("review", {
    id: completed.id,
    resultRevision: completed.resultRevision,
  });
  const reviewed = f.session();
  f.hook("SessionEnd");
  const after = f.session();
  assert.equal(after.status, "observed");
  assert.equal(after.resultRevision, reviewed.resultRevision);
  assert.equal(after.reviewedRevision, reviewed.reviewedRevision);
  assert.equal(after.unread, reviewed.unread);
  f.hook("UserPromptSubmit");
  assert.equal(f.session().status, "running");
  f.hook("SessionEnd");
  assert.equal(f.session().status, "unknown");
  assert.equal(f.session().resultRevision, reviewed.resultRevision);
});
function legacyClaudeRunning(f) {
  f.hook("UserPromptSubmit");
  f.hook("SessionEnd");
  const db = new DatabaseSync(f.store.filename);
  db.exec("UPDATE sessions SET status='running',current_run=NULL");
  return db;
}
test("opening an existing Claude DB repairs SessionEnd and retains notes", (t) => {
  const f = fixture(t, "claude");
  f.hook("UserPromptSubmit");
  f.store.action("note", {
    id: f.session().id,
    expectedRevision: 0,
    free: "保持するメモ",
  });
  const db = legacyClaudeRunning(f);
  db.close();
  f.restart();
  const after = f.session();
  assert.equal(after.status, "unknown");
  assert.equal(after.resultRevision, 0);
  assert.equal(after.notes.free, "保持するメモ");
  f.restart();
  assert.deepEqual(f.session(), after);
});
test("restoring an old Claude backup repairs its stuck running status", (t) => {
  const f = fixture(t, "claude");
  const db = legacyClaudeRunning(f);
  const backups = path.join(f.data, "backups");
  fs.mkdirSync(backups, { recursive: true });
  const saved = path.join(backups, "legacy-claude-running.sqlite");
  db.exec(`VACUUM INTO '${saved.replaceAll("'", "''")}'`);
  db.close();
  f.restart();
  assert.equal(f.session().status, "unknown");
  f.hook("UserPromptSubmit");
  assert.equal(f.session().status, "running");
  f.store.action("restore", { path: saved });
  assert.equal(f.session().status, "unknown");
  assert.equal(f.session().resultRevision, 0);
});
test("a recorded Claude end does not close the next untimed turn on restart", (t) => {
  const f = fixture(t, "claude");
  f.hook("UserPromptSubmit");
  f.hook("SessionEnd");
  f.hook("UserPromptSubmit");
  f.restart();
  assert.equal(f.session().status, "running");
  assert.equal(f.session().resultRevision, 0);
});
test("Claude end replay and older source time cannot close a newer turn", (t) => {
  const f = fixture(t, "claude");
  f.hook("UserPromptSubmit", { timestamp: "2026-12-24T01:00:00Z" });
  const firstEnd = {
    observation_id: "first-claude-end",
    timestamp: "2026-12-24T01:01:00Z",
  };
  f.hook("SessionEnd", firstEnd);
  f.hook("UserPromptSubmit", { timestamp: "2026-12-24T01:02:00Z" });
  assert.equal(f.hook("SessionEnd", firstEnd).status, "duplicate");
  f.hook("SessionEnd", {
    observation_id: "delayed-claude-end",
    timestamp: "2026-12-24T01:01:30Z",
  });
  assert.equal(f.session().status, "running");
  f.restart();
  assert.equal(f.session().status, "running");
});
