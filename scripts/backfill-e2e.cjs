"use strict";
const { _electron } = require("playwright"),
  assert = require("node:assert/strict");
const {
  dir,
  first,
  second,
  third,
  env,
  executablePath,
} = require("./history-fixture.cjs");
async function run() {
  const db = require("../src/store.cjs").openStore(dir);
  const [a, b] = db.action("folders", { paths: [first, second] });
  require("../src/discovery.cjs").save(dir, { mode: "registered", paused: [] });
  const app = await _electron.launch({ executablePath, env });
  try {
    const p = await app.firstWindow(),
      errors = [];
    p.setDefaultTimeout(10000);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.locator("footer [data-id=settings]").click();
    const load = async (id, n) => {
      const button = p.locator('[data-action=backfill][data-id="' + id + '"]');
      await button.click();
      await p
        .locator("#historyStatus")
        .filter({ hasText: "新規 " + n + "件" })
        .waitFor();
      assert(
        !(await p.locator("#historyStatus").textContent()).includes("失敗"),
      );
    };
    await load(a.id, 2);
    assert(db.snapshot().sessions.every((s) => s.projectId === a.id));
    await p.selectOption("#backfillDays", "30");
    await load(b.id, 0);
    assert.equal(db.snapshot().sessions.length, 2);
    await p.selectOption("#backfillDays", "0");
    await load("", 1);
    await load("", 0);
    assert.equal(db.snapshot().sessions.length, 3);
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [folder],
      });
    }, third);
    await p.locator(".primary[data-action=folder]").click();
    await p.locator("#historyStatus").filter({ hasText: "新規 1件" }).waitFor();
    const snap = db.snapshot();
    assert.equal(snap.sessions.length, 4);
    assert(snap.sessions.every((s) => !s.attention && !s.lastObservedAt));
    assert(!JSON.stringify(snap).includes("SECRET_TEXT"));
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(480, 550),
    );
    await p.waitForFunction(() => innerWidth === 480);
    assert(
      await p
        .locator(".folders")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS individual, period, all, repeat, automatic folder, metadata only, narrow",
    );
  } finally {
    await app.close();
    db.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
