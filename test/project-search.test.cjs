const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const { projectSearch } = require("../src/project-search.cjs"),
  { openStore } = require("../src/store.cjs");
const all = { days: 0, provider: "all", includeTemp: true };
function fixture(t) {
  const root = fs.mkdtempSync("/private/tmp/awh-candidates-"),
    dir = root + "/data",
    work = root + "/work",
    sub = work + "/sub",
    other = root + "/work-more",
    child = work + "/child";
  for (const p of [work + "/.git", sub, child, other])
    fs.mkdirSync(p, { recursive: true });
  const db = openStore(dir);
  t.after(() => {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const source = {
    codex: [
      {
        id: "a",
        title: "PRIVATE_TITLE",
        path: sub,
        updatedAt: Date.now(),
        preview: "NEVER",
      },
      { id: "b", path: child, updatedAt: Date.now() - 45 * 86400000 },
      { id: "c", path: other, updatedAt: null },
    ],
    claude: [
      { id: "a", path: work, updatedAt: Date.now(), firstPrompt: "NEVER" },
      { id: "d", path: root + "/gone", updatedAt: Date.now() },
    ],
  };
  const read = async (p) => source[p];
  return {
    root,
    dir,
    db,
    read,
    source,
    work,
    sub,
    child,
    other,
    service: projectSearch(dir, db, read),
  };
}
test("groups by repository, filters by date, excludes unavailable and temporary paths, sends counts only", async (t) => {
  const f = fixture(t);
  const initial = f.db.snapshot();
  const filtered = await f.service.search({
    ...all,
    days: 30,
    includeTemp: false,
  });
  assert.equal(filtered.rows.length, 0);
  assert.equal(filtered.skipped, 1);
  assert.equal(filtered.temporaryCount, 2);
  const recent = await f.service.search({ ...all, days: 7 });
  assert.equal(recent.rows.length, 1);
  const r = recent.rows[0];
  assert.equal(r.codex, 1);
  assert.equal(r.claude, 1);
  assert.equal(r.path, f.work);
  assert.deepEqual(Object.keys(r).sort(), [
    "claude",
    "codex",
    "id",
    "latest",
    "name",
    "path",
  ]);
  assert.deepEqual(f.db.snapshot(), initial);
  const full = await f.service.search(all);
  assert.equal(full.rows.length, 2);
  assert.equal(full.rows[0].codex, 2);
  assert.throws(() =>
    f.service.register({ ids: [r.id], includeHistory: true }),
  );
  assert.throws(() =>
    f.service.register({ ids: [f.other], includeHistory: false }),
  );
  assert.deepEqual(f.db.snapshot(), initial);
});
test("hide survives restart without recording raw paths, reset restores, selected provider and period bound import", async (t) => {
  const f = fixture(t);
  const r = await f.service.search(all);
  f.service.hide([r.rows[0].id]);
  assert(
    !fs.readFileSync(f.dir + "/hidden-projects.json", "utf8").includes(f.work),
  );
  const again = projectSearch(f.dir, f.db, f.read);
  assert.equal((await again.search(all)).rows.length, 1);
  again.reset();
  const show = await again.search({
    days: 30,
    provider: "codex",
    includeTemp: true,
  });
  assert.deepEqual(
    again.register({ ids: [show.rows[0].id], includeHistory: true }),
    { registered: 1, imported: 1 },
  );
  const s = f.db.snapshot();
  assert.equal(s.sessions[0].folder, f.sub);
  assert.equal(s.sessions[0].title, "PRIVATE_TITLE");
  assert(!JSON.stringify(s).includes("NEVER"));
  assert.equal((await again.search(all)).rows[0].path, f.other);
  assert.equal((await again.search(all)).rows.length, 1);
});
test("partial failure is explicit, registered child excluded, cancellation and stale ids cannot commit", async (t) => {
  const f = fixture(t);
  f.db.action("folder", { path: f.child });
  const partial = projectSearch(f.dir, f.db, async (p) => {
    if (p === "claude") throw Error("SECRET");
    return f.source.codex;
  });
  const result = await partial.search(all);
  assert.deepEqual(result.failed, ["claude"]);
  assert.equal(result.rows[0].codex, 1);
  partial.cancel();
  assert.throws(() =>
    partial.register({ ids: [result.rows[0].id], includeHistory: true }),
  );
  const pending = f.service.search(all);
  f.service.cancel();
  await assert.rejects(pending);
  assert.equal(f.db.snapshot().projects.length, 1);
});

test("project discovery forwards safe relationship metadata when registering history", async (t) => {
  const f = fixture(t),
    calls = [];
  f.source.codex[0].kind = "subagent";
  f.source.codex[0].parentId = "parent-thread";
  f.source.codex[1].kind = "exec";
  f.source.codex[2].kind = "PRIVATE";
  f.source.codex[2].parentId = "PRIVATE BODY";
  const db = {
    snapshot: () => ({ projects: [] }),
    action: (op, payload) => {
      calls.push({ op, payload });
      return { registered: payload.groups.length, imported: 0 };
    },
  };
  const service = projectSearch(f.dir, db, f.read),
    result = await service.search({ ...all, provider: "codex" });
  service.register({ ids: result.rows.map((r) => r.id), includeHistory: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].op, "importProjects");
  const items = calls[0].payload.groups.flatMap((g) => g.items);
  assert.equal(items.find((i) => i.id === "a").kind, "subagent");
  assert.equal(items.find((i) => i.id === "a").parentId, "parent-thread");
  assert.equal(items.find((i) => i.id === "b").kind, "exec");
  assert(
    !Object.hasOwn(
      items.find((i) => i.id === "c"),
      "kind",
    ),
  );
  assert(
    !Object.hasOwn(
      items.find((i) => i.id === "c"),
      "parentId",
    ),
  );
  assert(!JSON.stringify(calls).includes("PRIVATE BODY"));
  assert(!JSON.stringify(calls).includes("NEVER"));
});
test("registering a Git parent skips a previously unlinked subtree", async (t) => {
  const f = fixture(t);
  const child = f.db.action("folder", { path: f.child });
  f.db.action("unlinkProject", { id: child.id });
  const result = await f.service.search(all);
  const parent = result.rows.find((r) => r.path === f.work);
  f.service.register({ ids: [parent.id], includeHistory: true });
  assert.equal(f.db.snapshot().sessions.length, 2);
  assert(!f.db.snapshot().sessions.some((s) => s.folder === f.child));
});
