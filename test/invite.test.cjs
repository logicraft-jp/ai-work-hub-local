"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { inbox, invite, setEnabled, candidate } = require("../src/invite.cjs"),
  { save } = require("../src/discovery.cjs"),
  { hideList } = require("../src/project-search.cjs");
function fixture(t) {
  const dir = fs.mkdtempSync("/private/tmp/awh-invite-"),
    workspace = fs.mkdtempSync(
      path.join(os.homedir(), "Library/Caches/test-hub-"),
    );
  const cwd = workspace + "/src";
  fs.mkdirSync(cwd);
  fs.mkdirSync(workspace + "/.git");
  save(dir, { mode: "registered", paused: ["p"] });
  const db = require("../src/store.cjs").openStore(dir),
    box = inbox(dir, db, () => {});
  t.after(() => {
    box.close();
    db.close();
    for (const d of [dir, workspace])
      fs.rmSync(d, { recursive: true, force: true });
  });
  const hook = (id, more = {}) =>
    invite(
      dir,
      "codex",
      {
        cwd,
        hook_event_name: "SessionStart",
        source: "startup",
        session_id: id,
        ...more,
      },
      db.snapshot().projects,
    );
  return { dir, workspace, cwd, db, box, hook };
}
test("unregistered starts give one in-memory suggestion, skip lasts for the session and hide persists until reset", async (t) => {
  const { dir, workspace, db, box, hook } = fixture(t);
  assert((await hook("synthetic")).systemMessage);
  const first = box.first([]);
  assert.equal(first.root, workspace);
  assert.equal(first.count, 1);
  assert.equal(await hook("synthetic"), null);
  await box.decide(first.id, "skip");
  assert.equal(await hook("synthetic"), null);
  assert(!box.first([]));
  await hook("next", { source: "resume" });
  await box.decide(box.first([]).id, "hide");
  assert.equal(await hook("third"), null);
  assert(
    !fs.readFileSync(dir + "/hidden-projects.json", "utf8").includes(workspace),
  );
  hideList(dir).write(new Set());
  assert((await hook("fourth")).systemMessage);
  assert.equal(db.snapshot().projects.length, 0);
  assert.equal(db.snapshot().sessions.length, 0);
});
test("no invitation for registered or paused ancestors, temporary paths, home, non-start hooks or opt out", async (t) => {
  const { dir, workspace, cwd, box, hook } = fixture(t);
  assert.equal(await candidate(dir, cwd, [{ id: "p", path: workspace }]), null);
  for (const arg of [
    { cwd: dir },
    { cwd: os.homedir() },
    { cwd: "/" },
    { agent_id: "x" },
    { source: "fork" },
    { source: "compact" },
    { hook_event_name: "Stop" },
  ])
    assert.equal(await hook("a", arg), null);
  setEnabled(dir, false);
  assert.equal(await hook("b"), null);
  assert(!box.first([]));
});
test("registration requires a live ticket, a valid destination and explicit choice", async (t) => {
  const { workspace, db, box, hook } = fixture(t);
  await hook("start");
  const { id } = box.first([]);
  await assert.rejects(box.decide(workspace, "register"));
  await assert.rejects(box.decide(id, "invalid"));
  await box.decide(id, "register");
  assert.equal(db.snapshot().projects[0].path, workspace);
  assert.equal(db.snapshot().sessions.length, 0);
  await assert.rejects(box.decide(id, "register"));
  assert.equal(await hook("next"), null);
});
