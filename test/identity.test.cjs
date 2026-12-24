"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  { openStore } = require("../src/store.cjs");
function fixture(t) {
  const root = fs.mkdtempSync("/private/tmp/awh-identity-");
  for (const p of ["work", "work/first", "work/second", "other"])
    fs.mkdirSync(root + "/" + p, { recursive: true });
  const db = openStore(root + "/data"),
    project = db.action("folder", { path: root + "/work" }),
    other = db.action("folder", { path: root + "/other" });
  t.after(() => {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const hook = (provider, cwd, extra = {}) =>
    db.ingest(provider, {
      session_id: "same-id",
      cwd,
      hook_event_name: "SessionStart",
      ...extra,
    });
  const inventory = (provider, cwd, extra = {}) =>
    db.action("inventory", {
      provider,
      path: cwd,
      items: [{ id: "same-id", ...extra }],
    });
  const history = (provider, cwd, extra = {}) =>
    db.action("backfill", {
      groups: [
        {
          id: project.id,
          path: project.path,
          items: [
            {
              provider,
              id: "same-id",
              path: cwd,
              ...extra,
            },
          ],
        },
      ],
    });
  return { db, root, project, other, hook, inventory, history };
}
test("Hook, inventory and history resolve one session across folders in a source project", (t) => {
  const f = fixture(t),
    first = f.project.path + "/first",
    second = f.project.path + "/second";
  f.hook("claude", first);
  const before = f.db.snapshot().sessions[0];
  f.db.action("note", { id: before.id, expectedRevision: 0, free: "元のメモ" });
  f.inventory("claude", second, { title: "同じ会話" });
  f.hook("claude", f.project.path, {
    hook_event_name: "Stop",
    observation_id: "unique-stop",
  });
  assert.deepEqual(f.history("claude", f.project.path, { title: "同じ会話" }), {
    imported: 0,
    codex: 0,
    claude: 0,
  });
  const sessions = f.db.snapshot().sessions;
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].id, before.id);
  assert.equal(sessions[0].title, "同じ会話");
  assert.equal(sessions[0].notes.free, "元のメモ");
  assert.equal(sessions[0].resultRevision, 1);
  assert.equal(sessions[0].attention, true);
});
test("history fills a missing title without replacing the session or clearing notes and manual assignment", (t) => {
  const f = fixture(t);
  f.hook("codex", f.project.path + "/first");
  const before = f.db.snapshot().sessions[0];
  f.db.action("move", {
    ids: [before.id],
    projectId: f.other.id,
    expectedRevisions: { [before.id]: before.assignmentRevision },
  });
  f.db.action("note", {
    id: before.id,
    expectedRevision: 0,
    free: "保持するメモ",
  });
  assert.equal(
    f.history("codex", f.project.path, { title: "取得したタイトル" }).imported,
    0,
  );
  f.inventory("codex", f.project.path + "/second", {
    title: "取得したタイトル",
  });
  f.hook("codex", f.project.path + "/second");
  const [s] = f.db.snapshot().sessions;
  assert.equal(f.db.snapshot().sessions.length, 1);
  assert.equal(s.id, before.id);
  assert.equal(s.title, "取得したタイトル");
  assert.equal(s.projectId, f.other.id);
  assert.equal(s.assignmentMode, "manual");
  assert.equal(s.notes.free, "保持するメモ");
});
test("source project, provider and complete session ID remain identity boundaries", (t) => {
  const f = fixture(t);
  f.inventory("codex", f.project.path, { title: "同じタイトル" });
  f.inventory("codex", f.other.path, { title: "同じタイトル" });
  f.inventory("claude", f.project.path, { title: "同じタイトル" });
  f.inventory("codex", f.project.path, {
    id: "different-id",
    title: "同じタイトル",
  });
  assert.equal(f.db.snapshot().sessions.length, 4);
});
test("Codex child Hook and inventory resolve one thread in either arrival order", (t) => {
  for (const inventoryFirst of [false, true]) {
    const f = fixture(t),
      inventory = () =>
        f.inventory("codex", f.project.path + "/second", { title: "子作業" }),
      hook = () =>
        f.hook("codex", f.project.path + "/first", {
          session_id: "parent-id",
          thread_id: "same-id",
          agent_id: "child",
          hook_event_name: "SubagentStop",
          observation_id: "child-stop",
        });
    if (inventoryFirst) {
      inventory();
      hook();
    } else {
      hook();
      inventory();
    }
    const sessions = f.db.snapshot().sessions;
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].nativeId, "same-id");
    assert.equal(sessions[0].namespace, "codex-subagent");
    assert.equal(sessions[0].title, "子作業");
    assert.equal(sessions[0].resultRevision, 1);
  }
});
test("Claude parent and child stay separate while a child follows folder changes", (t) => {
  const f = fixture(t);
  f.hook("claude", f.project.path);
  f.hook("claude", f.project.path + "/first", {
    agent_id: "child",
    hook_event_name: "SubagentStop",
    observation_id: "child-stop",
  });
  f.inventory("claude", f.project.path + "/second", {
    id: JSON.stringify(["same-id", "child"]),
    parentId: "same-id",
    title: "子のタイトル",
  });
  const sessions = f.db.snapshot().sessions;
  assert.equal(sessions.length, 2);
  assert.equal(
    sessions.find((s) => s.namespace === "claude-subagent").title,
    "子のタイトル",
  );
});

test("Claude submit and stop boundaries span cwd changes while suppressing consecutive retries", (t) => {
  const f = fixture(t);
  const event = (folder, hook_event_name) =>
    f.hook("claude", f.project.path + folder, { hook_event_name }).status;
  for (let i = 0; i < 2; i++) {
    assert.equal(event("/first", "UserPromptSubmit"), "accepted");
    assert.equal(event("/second", "UserPromptSubmit"), "duplicate");
    assert.equal(event("/second", "Stop"), "accepted");
    assert.equal(event("/first", "Stop"), "duplicate");
  }
  const { sessions } = f.db.snapshot();
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].resultRevision, 2);
  assert.equal(sessions[0].status, "observed");
});

test("new nested project becomes the collection boundary without changing manual assignment", (t) => {
  const f = fixture(t),
    child = f.project.path + "/first";
  f.hook("codex", child);
  const s = f.db.snapshot().sessions[0];
  f.db.action("move", {
    ids: [s.id],
    projectId: f.other.id,
    expectedRevisions: { [s.id]: 0 },
  });
  f.db.action("folder", { path: child });
  f.inventory("codex", child, { title: "子の作業" });
  f.inventory("codex", f.project.path, { title: "親の作業" });
  const { sessions } = f.db.snapshot();
  assert.equal(sessions.length, 2);
  assert.equal(sessions.find((x) => x.id === s.id).title, "子の作業");
  assert.equal(sessions.find((x) => x.id === s.id).projectId, f.other.id);
  assert.throws(() => f.inventory("codex", f.project.path, { path: child }), {
    code: "INVENTORY_OUTSIDE_PROJECT",
  });
});
test("metadata-only updates existing sessions without adding unrelated records and links only same-scope parents", (t) => {
  const f = fixture(t);
  f.inventory("codex", f.project.path, { id: "child" });
  f.inventory("codex", f.other.path, { id: "parent" });
  const before = f.db.snapshot().sessions.find((s) => s.nativeId === "child");
  f.db.action("renameSession", { id: before.id, displayName: "手動名" });
  const refresh = () =>
    f.db.action("refreshMetadata", {
      groups: [
        {
          id: f.project.id,
          path: f.project.path,
          items: [
            {
              provider: "codex",
              path: f.project.path,
              id: "child",
              kind: "subagent",
              parentId: "parent",
              title: "見つかったタイトル",
            },
            {
              provider: "codex",
              path: f.project.path,
              id: "unrelated",
              kind: "exec",
            },
          ],
        },
      ],
    });
  assert.equal(refresh().imported, 0);
  const child = () => f.db.snapshot().sessions.find((s) => s.id === before.id);
  assert.equal(f.db.snapshot().sessions.length, 2);
  assert.equal(child().kind, "subagent");
  assert.equal(child().displayName, "手動名");
  assert.equal(child().title, "見つかったタイトル");
  assert.equal(child().parentSessionId, null);
  f.inventory("codex", f.project.path, { id: "parent" });
  f.inventory("codex", f.project.path, { id: "child" });
  assert.equal(
    child().parentSessionId,
    f.db
      .snapshot()
      .sessions.find(
        (s) => s.nativeId === "parent" && s.projectId === f.project.id,
      ).id,
  );
  assert.equal(child().namespace, "codex-subagent");
});
test("v5 migration, backup and restore preserve Claude parent links and independent session IDs", (t) => {
  const f = fixture(t);
  f.hook("claude", f.project.path);
  f.hook("claude", f.project.path, {
    agent_id: "child",
    hook_event_name: "SubagentStop",
  });
  const before = f.db.snapshot();
  for (const s of before.sessions) {
    s.statusRevision = 0;
    s.unread = false;
  }
  const raw = new (require("node:sqlite").DatabaseSync)(f.db.filename);
  raw.exec(
    "ALTER TABLE observations DROP COLUMN notification_status; ALTER TABLE tasks DROP COLUMN sort_order; DROP TABLE excluded_paths; ALTER TABLE sessions DROP COLUMN status_revision; ALTER TABLE sessions DROP COLUMN read_status_revision; ALTER TABLE sessions DROP COLUMN kind; ALTER TABLE sessions DROP COLUMN parent_native_id; PRAGMA user_version=5",
  );
  raw.close();
  const after = f.db.snapshot();
  assert.equal(after.schemaVersion, 10);
  assert.deepEqual(after, before);
  assert.equal(
    after.sessions.find((s) => s.kind === "subagent").parentSessionId,
    after.sessions.find((s) => s.kind === "normal").id,
  );
  const backups = f.root + "/data/backups/";
  const old = fs
    .readdirSync(backups)
    .find((n) => n.startsWith("before-migration"));
  f.db.action("restore", { path: backups + old });
  assert.deepEqual(f.db.snapshot(), before);
});
