"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { openStore } = require("../src/store.cjs");
function fixture(t) {
  const root = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "hub-import-")),
    ),
    store = openStore(root + "/data");
  t.after(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const dir = (n) => {
    const p = root + "/" + n;
    fs.mkdirSync(p, { recursive: true });
    return p;
  };
  return { root, store, dir };
}
function item(folder, extra = {}) {
  return {
    provider: "codex",
    id: "demo-session",
    path: folder,
    updatedAt: 1700000000000,
    archived: false,
    title: "架空の表示名",
    ...extra,
  };
}
test("imports both providers with explicit metadata and no invented activity", (t) => {
  const f = fixture(t),
    p = f.dir("project"),
    cwd = f.dir("project/src");
  const result = f.store.action("importProjects", {
    groups: [
      {
        path: p,
        items: [
          item(cwd),
          item(cwd),
          item(cwd, { provider: "claude", archived: null }),
        ],
      },
    ],
  });
  assert.deepEqual(result, { registered: 1, imported: 2 });
  const s = f.store.snapshot();
  assert.equal(s.sessions.length, 2);
  assert.equal(s.connections.length, 0);
  assert.equal(s.unresolved, 0);
  for (const row of s.sessions) {
    assert.equal(row.folder, cwd);
    assert.equal(row.status, "unknown");
    assert.equal(row.lastObservedAt, null);
    assert.equal(row.attention, false);
    assert.equal(row.resultRevision, 0);
    assert.equal(row.sourceUpdatedAt, new Date(1700000000000).toISOString());
    assert.equal(row.projectId, s.projects[0].id);
  }
  assert.throws(
    () =>
      f.store.action("importProjects", { groups: [{ path: p, items: [] }] }),
    { code: "IMPORT_ALREADY_REGISTERED" },
  );
  assert.deepEqual(f.store.snapshot(), s);
});
test("registers without history and resolves parent child selection by longest path", (t) => {
  const f = fixture(t),
    p = f.dir("project"),
    child = f.dir("project/child");
  assert.deepEqual(
    f.store.action("importProjects", {
      groups: [
        { path: p, items: [item(p)] },
        { path: child, items: [item(child)] },
      ],
    }),
    { registered: 2, imported: 2 },
  );
  const s = f.store.snapshot();
  for (const row of s.sessions)
    assert.equal(
      row.projectId,
      s.projects.find((p) => p.path === row.folder).id,
    );
  const other = f.dir("other");
  assert.deepEqual(
    f.store.action("importProjects", { groups: [{ path: other, items: [] }] }),
    { registered: 1, imported: 0 },
  );
});
test("rejects parent stealing history from selected or existing child and rolls back", (t) => {
  const f = fixture(t),
    p = f.dir("project"),
    child = f.dir("project/child");
  assert.throws(
    () =>
      f.store.action("importProjects", {
        groups: [
          { path: p, items: [item(child)] },
          { path: child, items: [] },
        ],
      }),
    { code: "IMPORT_OUTSIDE_PROJECT" },
  );
  assert.equal(f.store.snapshot().projects.length, 0);
  f.store.action("folder", { path: child });
  const before = f.store.snapshot();
  assert.throws(
    () =>
      f.store.action("importProjects", {
        groups: [{ path: p, items: [item(child)] }],
      }),
    { code: "IMPORT_OUTSIDE_PROJECT" },
  );
  assert.deepEqual(f.store.snapshot(), before);
});
test("existing project and descendants reject without changing notes or manual ownership", (t) => {
  const f = fixture(t),
    p = f.dir("project"),
    child = f.dir("project/child");
  const project = f.store.action("folder", { path: p });
  f.store.ingest("codex", {
    cwd: p,
    session_id: "existing",
    hook_event_name: "Stop",
  });
  let s = f.store.snapshot().sessions[0];
  f.store.action("note", {
    id: s.id,
    free: "保持する自由メモ",
    expectedRevision: 0,
  });
  f.store.action("addNext", {
    id: s.id,
    text: "架空の次回作業",
    expectedRevision: 1,
  });
  f.store.action("move", {
    ids: [s.id],
    projectId: null,
    expectedRevisions: { [s.id]: 0 },
  });
  const before = f.store.snapshot();
  for (const target of [p, child])
    assert.throws(
      () =>
        f.store.action("importProjects", {
          groups: [{ path: target, items: [item(target)] }],
        }),
      { code: "IMPORT_ALREADY_REGISTERED" },
    );
  assert.deepEqual(f.store.snapshot(), before);
  assert(project.id);
});
test("rejects missing, aliases, swapped symlinks, outside rows and malformed metadata atomically", (t) => {
  const f = fixture(t),
    p = f.dir("project"),
    out = f.dir("outside");
  fs.symlinkSync(out, f.root + "/alias");
  const before = f.store.snapshot();
  const invalid = [
    { path: f.root + "/missing", items: [] },
    { path: f.root + "/alias", items: [] },
    { path: p, items: [item(out)] },
    { path: p, items: [item(p, { updatedAt: Infinity })] },
    { path: p, items: [item(p, { archived: 0 })] },
    { path: p, items: [item(p, { prompt: "must never store" })] },
    { path: p, items: [item(p, { id: "bad/id" })] },
    { path: p, items: [item(p), item(p, { title: "different" })] },
  ];
  for (const g of invalid) {
    assert.throws(() => f.store.action("importProjects", { groups: [g] }));
    assert.deepEqual(f.store.snapshot(), before);
  }
  const gone = f.dir("gone");
  fs.rmdirSync(gone);
  fs.symlinkSync(out, gone);
  assert.throws(() =>
    f.store.action("importProjects", { groups: [{ path: gone, items: [] }] }),
  );
  assert.deepEqual(f.store.snapshot(), before);
});
test("one identity per provider across project subfolders survives restart", (t) => {
  const f = fixture(t),
    p = f.dir("project"),
    sub = f.dir("project/sub");
  f.store.action("importProjects", {
    groups: [
      { path: p, items: [item(p), item(sub), item(p, { provider: "claude" })] },
    ],
  });
  const before = f.store.snapshot();
  const reopened = openStore(f.root + "/data");
  try {
    assert.deepEqual(reopened.snapshot(), before);
    assert.equal(before.sessions.length, 2);
    assert.deepEqual(
      new Set(before.sessions.map((s) => s.provider)),
      new Set(["codex", "claude"]),
    );
  } finally {
    reopened.close();
  }
});
