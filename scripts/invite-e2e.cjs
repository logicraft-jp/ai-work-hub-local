"use strict";
const { _electron } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict"),
  { execFileSync } = require("node:child_process");
const dir = fs.mkdtempSync("/private/tmp/awh-invite-"),
  workspace = fs.mkdtempSync(
    path.join(os.homedir(), "Library", "Caches", "awh-invite-"),
  ),
  first = workspace + "/見本の案件",
  nested = first + "/src",
  second = workspace + "/青葉資料",
  third = workspace + "/作業中",
  paused = workspace + "/停止中";
for (const folder of [first + "/.git", nested, second, third, paused])
  fs.mkdirSync(folder, { recursive: true });
const bundle = path.resolve(
    process.env.AWH_APP || "dist/AI Work Hub Local.app",
  ),
  executablePath = bundle + "/Contents/MacOS/AI Work Hub Local",
  src = bundle + "/Contents/Resources/app/src/";
const env = {
  ...process.env,
  AWH_LOCAL_DIR: dir,
  AWH_LOCAL_NO_SCAN: "1",
  AWH_CODEX_HOME: dir + "/codex-home",
  AWH_CLAUDE_CONFIG_DIR: dir + "/claude-config",
};
for (const cwd of [nested, third]) {
  const id = require("node:crypto").randomUUID();
  const project =
    env.AWH_CLAUDE_CONFIG_DIR + "/projects/" + cwd.replace(/[^a-z0-9]/gi, "-");
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(
    project + "/" + id + ".jsonl",
    JSON.stringify({
      type: "user",
      sessionId: id,
      cwd,
      message: { role: "user", content: "NEVER_WRITE_THIS" },
      timestamp: new Date().toISOString(),
      uuid: require("node:crypto").randomUUID(),
    }) + "\n",
  );
}
const db = require("../src/store.cjs").openStore(dir);
const project = db.action("folder", { path: paused, name: "停止中" });
require("../src/discovery.cjs").save(dir, {
  mode: "registered",
  paused: [project.id],
});
const local = (file, args, cwd, input) =>
  execFileSync(executablePath, [src + file, ...args], {
    env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
    cwd,
    input,
    encoding: "utf8",
    timeout: 12000,
  });
const hook = (provider, cwd, id, more = {}) =>
  local(
    "hook.cjs",
    [provider, "--registered"],
    cwd,
    JSON.stringify({
      cwd,
      hook_event_name: "SessionStart",
      source: "startup",
      session_id: id,
      prompt: "NEVER_WRITE_THIS",
      ...more,
    }),
  );
const cli = (cwd, ...args) => JSON.parse(local("hub-cli.cjs", args, cwd));
async function run() {
  console.log(dir);
  const app = await _electron.launch({ executablePath, env });
  try {
    const p = await app.firstWindow();
    p.setDefaultTimeout(7000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const click = (s) => p.locator(s).click();
    const shown = () => p.locator("#invite:not([hidden])").waitFor();
    const gone = () => p.locator("#invite").waitFor({ state: "hidden" });
    await click("footer [data-id=settings]");
    for (const ai of ["codex", "claude"]) {
      await click("[data-action=installSkill][data-id=" + ai + "]");
      await p
        .locator("[data-action=installSkill][data-id=" + ai + "]")
        .waitFor({ state: "detached" });
    }
    assert.equal(await p.getByText("追加済み", { exact: true }).count(), 2);
    await p.screenshot({ path: dir + "/skills.png" });
    for (const cwd of [paused, dir, os.homedir()])
      assert.equal(hook("codex", cwd, "ignored"), "");
    for (const more of [
      { source: "compact" },
      { source: "clear" },
      { agent_id: "agent" },
      { hook_event_name: "Stop" },
    ])
      assert.equal(hook("claude", first, "ignored", more), "");
    assert.match(
      JSON.parse(hook("codex", nested, "a")).systemMessage,
      /\$ai-work-hub/,
    );
    await shown();
    assert((await p.locator("#invite").textContent()).includes(first));
    assert.equal(db.snapshot().sessions.length, 0);
    await p.screenshot({ path: dir + "/prompt.png" });
    await click("[data-action=skipInvite]");
    await gone();
    assert.equal(hook("codex", nested, "a"), "");
    assert.match(
      JSON.parse(hook("claude", nested, "b")).systemMessage,
      /\/ai-work-hub/,
    );
    await shown();
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(480, 550),
    );
    await p.waitForFunction(() => innerWidth === 480);
    assert(
      await p.evaluate(
        () => document.querySelector("#invite").scrollWidth <= innerWidth,
      ),
    );
    await p.screenshot({ path: dir + "/narrow.png" });
    await click("[data-action=registerInvite]");
    await gone();
    assert.equal(
      db.snapshot().projects.find((p) => p.path === first).name,
      "見本の案件",
    );
    await p.locator("#historyStatus").filter({ hasText: "新規 1件" }).waitFor();
    assert.equal(db.snapshot().sessions[0].folder, nested);
    assert.equal(hook("codex", nested, "after"), "");
    assert.equal(db.snapshot().sessions.length, 2);
    hook("claude", second, "c");
    await shown();
    await click("[data-action=hideInvite]");
    await gone();
    assert.equal(hook("codex", second, "d"), "");
    await click("#invitesEnabled");
    await p.waitForFunction(
      () => !document.querySelector("#invitesEnabled").checked,
    );
    assert.equal(hook("codex", third, "e"), "");
    await click("#invitesEnabled");
    await p.waitForFunction(
      () => document.querySelector("#invitesEnabled").checked,
    );
    hook("codex", third, "f");
    await shown();
    const result = cli(third, "register");
    assert(result.changed);
    assert.equal(result.history.claude, 1);
    assert.equal(db.snapshot().sessions.length, 3);
    await gone();
    assert(cli(third, "pause").paused);
    assert(!cli(third, "resume").paused);
    assert(cli(third, "status").registered);
    assert(!JSON.stringify(db.snapshot()).includes("NEVER_WRITE_THIS"));
    assert.deepEqual(errors, []);
    console.log(
      "PASS installs, notices, suppression, deduplication, ignore, register, narrow, live CLI",
    );
  } finally {
    await app.close();
  }
  assert.match(
    JSON.parse(hook("claude", workspace, "stopped")).systemMessage,
    /ai-work-hub/,
  );
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    db.close();
    fs.rmSync(workspace, { recursive: true, force: true });
  });
