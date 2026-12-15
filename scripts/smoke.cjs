const { _electron } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path"),
  { execFileSync } = require("node:child_process");
const dir = fs.mkdtempSync("/private/tmp/awh-basic-"),
  cwd = fs.mkdtempSync(dir + "/target-");
const env = { ...process.env, AWH_LOCAL_DIR: dir, AWH_LOCAL_NO_SCAN: "1" };
const db = require("../src/store.cjs").openStore(dir);
db.action("folder", { path: cwd, name: "星図" });
db.close();
(async () => {
  const app = await _electron.launch({ args: ["."], env });
  try {
    const page = await app.firstWindow();
    page.on("pageerror", (e) => console.log(e.message));
    await page.locator("main").waitFor();
    execFileSync(process.execPath, ["src/hook.cjs", "codex"], {
      env,
      input: JSON.stringify({
        cwd,
        hook_event_name: "Stop",
        session_id: "demo1234",
        turn_id: "t1",
        last_assistant_message: "sample",
      }),
    });
    await page
      .getByText(/demo1234/)
      .first()
      .waitFor({ timeout: 5000 });
    console.log("Hook → SQLite → rendered", dir);
  } finally {
    await app.close();
  }
})();
