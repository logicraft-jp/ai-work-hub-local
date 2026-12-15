const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  { syncHistory } = require("../src/history-sync.cjs"),
  discovery = require("../src/discovery.cjs");
function fixture(t) {
  const dir = fs.mkdtempSync("/private/tmp/awh-history-sync-"),
    work = dir + "/work",
    child = work + "/child",
    other = dir + "/other";
  for (const p of [work, child, other]) fs.mkdirSync(p, { recursive: true });
  discovery.save(dir, { mode: "registered", paused: [] });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const projects = [
      { id: "parent", path: work },
      { id: "child", path: child },
    ],
    commits = [],
    db = {
      snapshot: () => ({ projects }),
      action(op, payload) {
        assert.equal(op, "backfill");
        commits.push(payload);
        const items = payload.groups.flatMap((g) => g.items);
        return {
          imported: items.length,
          codex: items.filter((i) => i.provider === "codex").length,
          claude: items.filter((i) => i.provider === "claude").length,
        };
      },
    };
  return { dir, work, child, other, projects, commits, db };
}
test("registered all or one imports only owned metadata, excludes missing, unregistered and symlink escape", async (t) => {
  const f = fixture(t),
    calls = [];
  fs.symlinkSync(f.other, f.work + "/escape");
  const read = async (p) => {
    calls.push(p);
    return [
      {
        id: p,
        path: f.work,
        title: "架空名",
        updatedAt: Date.now(),
        archived: true,
        preview: "PRIVATE",
        firstPrompt: "PRIVATE",
      },
      { id: p + "child", path: f.child, updatedAt: null },
      { id: p + "other", path: f.other },
      { id: p + "missing", path: f.work + "/missing" },
      { id: p + "escape", path: f.work + "/escape" },
    ];
  };
  assert.deepEqual(await syncHistory(f.dir, f.db, { read }), {
    imported: 4,
    codex: 2,
    claude: 2,
    failed: [],
  });
  assert.deepEqual(calls, ["codex", "claude"]);
  assert(!JSON.stringify(f.commits).includes("PRIVATE"));
  f.commits.length = 0;
  assert.equal(
    (await syncHistory(f.dir, f.db, { ids: ["parent"], read })).imported,
    2,
  );
  assert.deepEqual(
    f.commits[0].groups.map((g) => g.id),
    ["parent"],
  );
});
test("period excludes unknown and older dates, all includes both, paused child never goes to parent", async (t) => {
  const f = fixture(t),
    read = async () => [
      { id: "new", path: f.work, updatedAt: Date.now() },
      { id: "old", path: f.work, updatedAt: Date.now() - 45 * 86400000 },
      { id: "unknown", path: f.work, updatedAt: null },
      { id: "nested", path: f.child, updatedAt: Date.now() },
    ];
  discovery.save(f.dir, { mode: "registered", paused: ["child"] });
  assert.equal(
    (await syncHistory(f.dir, f.db, { days: 30, read })).imported,
    2,
  );
  assert.equal((await syncHistory(f.dir, f.db, { days: 0, read })).imported, 6);
  assert.equal(
    (
      await syncHistory(f.dir, f.db, {
        ids: ["child"],
        read: () => {
          throw Error("must not read");
        },
      })
    ).imported,
    0,
  );
});
test("partial and total provider failures are explicit without leaking exception data", async (t) => {
  const f = fixture(t),
    result = await syncHistory(f.dir, f.db, {
      read: async (p) => {
        if (p === "claude") throw Error("SECRET");
        return [{ id: "ok", path: f.work }];
      },
    });
  assert.deepEqual(result, {
    imported: 1,
    codex: 1,
    claude: 0,
    failed: ["claude"],
  });
  const failed = await syncHistory(f.dir, f.db, {
    read: () => {
      throw Error("SECRET");
    },
  });
  assert.deepEqual(failed, {
    imported: 0,
    codex: 0,
    claude: 0,
    failed: ["codex", "claude"],
  });
});
test("cancel and registration changes during read cannot commit stale scope", async (t) => {
  const f = fixture(t),
    controller = new AbortController();
  await assert.rejects(
    syncHistory(f.dir, f.db, {
      signal: controller.signal,
      read: async () => {
        controller.abort();
        return [{ id: "never", path: f.work }];
      },
    }),
  );
  assert.equal(f.commits.length, 0);
  await syncHistory(f.dir, f.db, {
    read: async () => {
      discovery.save(f.dir, {
        mode: "registered",
        paused: ["parent", "child"],
      });
      return [{ id: "never", path: f.work }];
    },
  });
  assert.equal(f.commits.length, 0);
});
test("invalid options and disabled discovery reject before reading", async (t) => {
  const f = fixture(t),
    read = () => {
      throw Error("must not read");
    };
  for (const options of [
    { days: 1 },
    { ids: ["missing"] },
    { ids: ["parent", "parent"] },
  ])
    await assert.rejects(
      syncHistory(f.dir, f.db, { ...options, read }),
      /HISTORY_OPTIONS_INVALID/,
    );
  discovery.save(f.dir, { mode: "disabled" });
  await assert.rejects(
    syncHistory(f.dir, f.db, { read }),
    /HISTORY_SCOPE_DISABLED/,
  );
  assert.equal(f.commits.length, 0);
});
test("SQLite integration imports once and preserves edited existing sessions", async (t) => {
  const f = fixture(t),
    db = require("../src/store.cjs").openStore(f.dir + "/data");
  t.after(() => db.close());
  const project = db.action("folder", { path: f.work });
  const read = async (provider) => [
    {
      id: provider + "-history",
      path: f.work,
      title: "架空履歴",
      updatedAt: 1000,
      archived: true,
      preview: "PRIVATE",
    },
  ];
  assert.deepEqual(await syncHistory(f.dir, db, { ids: [project.id], read }), {
    imported: 2,
    codex: 1,
    claude: 1,
    failed: [],
  });
  const session = db.snapshot().sessions[0];
  db.action("note", {
    id: session.id,
    free: "保持する架空メモ",
    expectedRevision: session.noteRevision,
  });
  db.action("addNext", {
    id: session.id,
    text: "次回確認",
    expectedRevision: session.noteRevision + 1,
  });
  const before = db.snapshot();
  assert.deepEqual(await syncHistory(f.dir, db, { read }), {
    imported: 0,
    codex: 0,
    claude: 0,
    failed: [],
  });
  assert.deepEqual(db.snapshot(), before);
  assert(before.sessions.every((s) => !s.attention && !s.lastObservedAt));
  assert(!JSON.stringify(before).includes("PRIVATE"));
});

test("metadata refresh forwards only allowed fields in selected active projects and reports provider failure", async (t) => {
  const f = fixture(t),
    calls = [];
  f.db.action = (op, payload) => {
    calls.push({ op, payload });
    return { imported: 0, codex: 0, claude: 0 };
  };
  discovery.save(f.dir, { mode: "registered", paused: ["child"] });
  const result = await syncHistory(f.dir, f.db, {
    metadataOnly: true,
    read: async (provider) => {
      if (provider === "claude") throw Error("PRIVATE");
      return [
        {
          id: "child-thread",
          path: f.work,
          kind: "subagent",
          parentId: "parent-thread",
          preview: "PRIVATE",
        },
        { id: "command", path: f.work, kind: "exec" },
        {
          id: "unsafe",
          path: f.work,
          kind: "PRIVATE",
          parentId: "PRIVATE BODY",
        },
        { id: "paused", path: f.child, kind: "exec" },
        { id: "outside", path: f.other, kind: "exec" },
      ];
    },
  });
  assert.deepEqual(result, {
    imported: 0,
    codex: 0,
    claude: 0,
    failed: ["claude"],
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].op, "refreshMetadata");
  const items = calls[0].payload.groups.flatMap((g) => g.items);
  assert.equal(items.length, 3);
  assert.equal(items[0].kind, "subagent");
  assert.equal(items[0].parentId, "parent-thread");
  assert.equal(items[1].kind, "exec");
  assert(!Object.hasOwn(items[2], "kind"));
  assert(!Object.hasOwn(items[2], "parentId"));
  assert(!JSON.stringify(calls).includes("PRIVATE"));
  calls.length = 0;
  await syncHistory(f.dir, f.db, {
    metadataOnly: true,
    read: () => {
      discovery.save(f.dir, {
        mode: "registered",
        paused: ["parent", "child"],
      });
      return [{ id: "late", path: f.work, kind: "exec" }];
    },
  });
  assert.equal(calls.length, 0);
});
