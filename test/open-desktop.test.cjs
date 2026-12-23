"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { openDesktop, desktopProvider } = require("../src/resume.cjs");
const session = {
  id: "internal",
  nativeId: "abcd1234-aaaa-4111-8111-000000000001",
  provider: "codex",
  namespace: "codex",
  sourceProjectId: "source",
  projectId: "moved",
};
const data = {
  projects: [{ id: "source" }, { id: "moved" }],
  sessions: [session],
};
const config = { mode: "registered", paused: [] };
const args = { id: session.id };
test("desktop launch rejects foreign namespaces and URL fragments", () => {
  for (const patch of [
    { namespace: "codex-subagent" },
    { namespace: "other", provider: "other" },
    { nativeId: session.nativeId + "?prompt=test" },
    { nativeId: "invalid" },
    { nativeId: [session.nativeId] },
  ])
    assert.equal(desktopProvider({ ...session, ...patch }), null);
});
test("desktop launch rechecks collection source and rejects caller URLs", async () => {
  const urls = [];
  const shell = { openExternal: (url) => urls.push(url) };
  for (const state of [
    null,
    { mode: "disabled" },
    { ...config, paused: ["source"] },
  ])
    await assert.rejects(openDesktop(data, state, args, shell));
  await assert.rejects(
    openDesktop({ ...data, projects: [] }, config, args, shell),
  );
  await assert.rejects(
    openDesktop(data, config, { ...args, url: "other://test" }, shell),
  );
  assert.deepEqual(urls, []);
  await openDesktop(data, { ...config, paused: ["moved"] }, args, shell);
  assert.deepEqual(urls, ["codex://threads/" + session.nativeId]);
});
