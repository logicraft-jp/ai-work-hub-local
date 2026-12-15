const { _electron } = require("playwright"),
  fs = require("fs"),
  path = require("path"),
  assert = require("assert/strict"),
  { execFileSync } = require("child_process");
const root = fs.mkdtempSync("/private/tmp/awh-global-"),
  dir = root + "/data",
  scope = root + "/logicraft",
  cwd = scope + "/sample/src",
  second = scope + "/other",
  outside = root + "/elsewhere";
for (const p of [cwd, second, outside]) fs.mkdirSync(p, { recursive: true });
fs.mkdirSync(scope + "/sample/.git");
fs.symlinkSync(outside, scope + "/escape");
const db = require("../src/store.cjs").openStore(dir);
fs.writeFileSync(
  dir + "/discovery.json",
  JSON.stringify({ mode: "registered" }),
);
const bundle = path.resolve(
    process.env.AWH_APP || "dist/AI Work Hub Local.app",
  ),
  exe = bundle + "/Contents/MacOS/AI Work Hub Local",
  env = { ...process.env, AWH_LOCAL_DIR: dir, AWH_LOCAL_NO_SCAN: "1" };
function hook(provider, cwd, id) {
  const defs = require("../src/discovery.cjs").settings(
    exe,
    bundle + "/Contents/Resources/app/src/hook.cjs",
    provider,
    true,
  );
  execFileSync("/bin/sh", ["-c", defs.hooks.Stop[0].hooks[0].command], {
    env,
    input: JSON.stringify({
      cwd,
      session_id: id,
      turn_id: "t1",
      hook_event_name: "Stop",
      prompt: "NEVER_STORE_BODY",
    }),
  });
}
async function run() {
  hook("codex", outside, "rejected");
  hook("claude", scope + "/escape", "rejected");
  assert.equal(db.snapshot().projects.length, 0);
  const app = await _electron.launch({
    executablePath: exe,
    env,
    timeout: 15000,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(8000);
    await app.evaluate(
      ({ dialog }, paths) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: paths,
        });
      },
      [scope, scope + "/sample", second, second],
    );
    await page.locator(".primary[data-action=folder]").click();
    await page.locator("[data-action=toggleProject]").first().waitFor();
    const projects = db.snapshot().projects;
    assert.equal(projects.length, 3);
    const sample = projects.find((p) => p.name === "sample");
    hook("codex", cwd, "abcdefgh");
    hook("codex", cwd, "abcdefgh");
    hook("claude", scope + "/escape", "rejected");
    hook("codex", outside, "rejected");
    await page.locator('[data-id="all"]').click();
    await page.locator("#showPendingCodex").check();
    await page
      .locator(".session b")
      .filter({ hasText: /^src · / })
      .first()
      .waitFor();
    hook("claude", second, "ijklmnop");
    await page.locator(".session").nth(1).waitFor();
    const s = db.snapshot();
    assert.equal(s.sessions.length, 2);
    assert.equal(
      s.sessions.find((s) => s.provider === "codex").projectId,
      sample.id,
    );
    assert.equal(
      s.sessions.find((s) => s.provider === "claude").projectId,
      projects.find((p) => p.name === "other").id,
    );
    assert(!JSON.stringify(s).includes("NEVER_STORE_BODY"));
    await page.locator('[data-id="settings"]').click();
    const selector =
      '[data-action="toggleProject"][data-id="' + sample.id + '"]';
    await page.locator(selector).click();
    await page.getByText("収集を再開").waitFor();
    hook("claude", cwd, "paused");
    assert.equal(db.snapshot().sessions.length, 2);
    await page.locator(selector).click();
    await page.getByText("収集を再開").waitFor({ state: "hidden" });
    hook("claude", cwd, "resumed");
    assert.equal(db.snapshot().sessions.length, 3);
    console.log(
      "passed: duplicate, escape, two providers, multi-select, UI refresh, assignment, pause/resume",
    );
  } finally {
    await app.close();
  }
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.close());
