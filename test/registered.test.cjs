const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  path = require("path"),
  os = require("os");
const { openStore } = require("../src/store.cjs"),
  { rootFor, save, includesFolder } = require("../src/discovery.cjs"),
  { key, plan, matched } = require("../src/observed.cjs");
function tmp(t) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "hub-reg-")),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
test("batch registration is atomic, deduplicated and selects the closest project", (t) => {
  const root = tmp(t),
    parent = root + "/work",
    child = parent + "/sub",
    other = root + "/other/sub";
  for (const p of [child, other]) fs.mkdirSync(p, { recursive: true });
  const db = openStore(root + "/db");
  try {
    assert.throws(() =>
      db.action("folders", { paths: [parent, child, root + "/missing"] }),
    );
    assert.equal(db.snapshot().projects.length, 0);
    const [p, c, o] = db.action("folders", {
      paths: [parent, child, other, child],
    });
    assert.notEqual(c.name, o.name);
    assert.equal(db.snapshot().projects.length, 3);
    db.ingest("codex", {
      hook_event_name: "SessionStart",
      session_id: "demo",
      cwd: child,
    });
    assert.equal(db.snapshot().sessions[0].projectId, c.id);
    const config = { mode: "registered", paused: [c.id] };
    save(root, config);
    const allowed = (d) => includesFolder(rootFor(root), d, [p, c, o]);
    assert(allowed(parent));
    assert(!allowed(child));
    assert(!allowed(root));
    assert(allowed(other));
    fs.symlinkSync(other, parent + "/link");
    assert(!allowed(parent + "/link"));
    fs.writeFileSync(root + "/discovery.json", "{");
    assert(!allowed(other));
  } finally {
    db.close();
  }
});
test("event and resume lookups exclude unobserved and unrelated sessions", () => {
  const now = Date.now(),
    a = {
      provider: "codex",
      folder: "/a",
      nativeId: "a",
      lastObservedAt: new Date(now).toISOString(),
    },
    b = {
      ...a,
      provider: "claude",
      nativeId: "b",
      lastObservedAt: new Date(now - 3600000).toISOString(),
    },
    snap = {
      sessions: [a, b, { ...a, nativeId: "not-seen", lastObservedAt: null }],
    };
  const [target] = plan(snap, null, false, now);
  assert.equal(plan(snap, null, false, now).length, 1);
  assert.equal(plan(snap, null, true).length, 2);
  assert.deepEqual(
    plan(snap, new Set([key(b)]), false).map((t) => t.provider),
    ["claude"],
  );
  assert.deepEqual(matched(target, [{ id: "a" }, { id: "not-seen" }]), [
    { id: "a", path: "/a" },
  ]);
});
