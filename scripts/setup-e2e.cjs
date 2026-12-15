"use strict";
const { _electron } = require("playwright"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { execFileSync } = require("node:child_process");
const root = fs.mkdtempSync("/private/tmp/hub-diagnose-"),
  dir = root + "/data",
  cwd = root + "/demo",
  claude = root + "/claude",
  codex = root + "/codex",
  settings = claude + "/settings.json",
  hooks = codex + "/hooks.json";
for (const d of [cwd, claude, codex]) fs.mkdirSync(d);
const original = JSON.stringify({
  hooks: { Stop: [{ hooks: [{ type: "command", command: "true" }] }] },
  language: "Japanese",
});
fs.writeFileSync(settings, original);
const executablePath = path.resolve(
  process.env.AWH_APP || "dist/AI Work Hub Local.app",
  "Contents/MacOS/AI Work Hub Local",
);
const env = {
  ...process.env,
  AWH_LOCAL_DIR: dir,
  AWH_LOCAL_NO_SCAN: "1",
  AWH_CLAUDE_CONFIG_DIR: claude,
  AWH_CODEX_HOME: codex,
};
async function run() {
  console.log(root);
  let app, page;
  async function launch() {
    app = await _electron.launch({ executablePath, env });
    page = await app.firstWindow();
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => console.error("UI", e.message));
    await page.locator("aside").waitFor();
  }
  const click = (s) => page.locator(s).first().click();
  const status = (p, s) =>
    page
      .locator('[data-provider="' + p + '"][data-status="' + s + '"]')
      .waitFor();
  const choose = async (response) =>
    app.evaluate(({ dialog }, response) => {
      dialog.showMessageBox = async () => ({ response });
    }, response);
  const install = (p) => click("[data-action=install][data-id=" + p + "]");
  const shot = (name) => page.screenshot({ path: root + "/" + name + ".png" });
  try {
    await launch();
    await page.getByText("初回設定", { exact: true }).waitFor();
    await shot("start");
    await app.evaluate(({ dialog }, cwd) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [cwd],
      });
    }, cwd);
    await click(".primary[data-action=folder]");
    await click('[data-action=step][data-id="2"]');
    await status("claude", "missing");
    await status("codex", "missing");
    await choose(0);
    await install("claude");
    await page.getByText("もう一度確認").waitFor();
    assert.equal(fs.readFileSync(settings, "utf8"), original);
    await choose(1);
    await install("claude");
    await status("claude", "ready");
    const backups = fs.readdirSync(dir + "/config-backups");
    assert.equal(backups.length, 1);
    assert.equal(
      fs.readFileSync(dir + "/config-backups/" + backups[0], "utf8"),
      original,
    );
    assert.equal(
      JSON.parse(fs.readFileSync(settings)).hooks.Stop[0].hooks[0].command,
      "true",
    );
    await install("codex");
    await status("codex", "untrusted");
    await page.getByText("Codex を開く").waitFor();
    await shot("untrusted");
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(480, 620),
    );
    await page.waitForFunction(() => innerWidth === 480);
    assert(
      await page.evaluate(
        () =>
          document.querySelector("article").scrollWidth <=
          document.querySelector("article").clientWidth,
      ),
    );
    await shot("narrow");
    const cmd = JSON.parse(fs.readFileSync(settings)).hooks.SessionStart[0]
      .hooks[0].command;
    assert.equal(
      cmd,
      require("../src/discovery.cjs").settings(
        executablePath,
        path.resolve(
          path.dirname(executablePath),
          "../Resources/app/src/hook.cjs",
        ),
        "claude",
        true,
      ).hooks.SessionStart[0].hooks[0].command,
    );
    execFileSync("/bin/sh", ["-c", cmd], {
      env,
      input: JSON.stringify({
        cwd,
        session_id: "demo-id",
        hook_event_name: "SessionStart",
      }),
    });
    await page.getByText("受信済み", { exact: true }).waitFor();
    await click('[data-action=step][data-id="3"]');
    await click("[data-action=finish]");
    await page.locator("#warning:not([hidden])").waitFor();
    await click("#warning button");
    await status("codex", "untrusted");
    await app.close();
    await launch();
    await page.locator("#warning:not([hidden])").waitFor();
    assert.equal(await page.getByText("初回設定", { exact: true }).count(), 0);
    await click("#warning button");
    await status("codex", "untrusted");
    const orig = fs.readFileSync(hooks);
    fs.writeFileSync(hooks, "{");
    await click("[data-action=diagnose]");
    await status("codex", "invalid");
    assert.equal(fs.readFileSync(hooks, "utf8"), "{");
    const dup = JSON.parse(orig);
    dup.hooks.Stop.push(dup.hooks.Stop[0]);
    fs.writeFileSync(hooks, JSON.stringify(dup));
    await click("[data-action=diagnose]");
    await status("codex", "conflict");
    fs.writeFileSync(hooks, orig);
    await click("[data-action=diagnose]");
    await status("codex", "untrusted");
    console.log(
      "PASS setup, cancel, install, backup, trust-required, narrow, receipt, restart, invalid, duplicate, recovery",
    );
  } finally {
    await app?.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
