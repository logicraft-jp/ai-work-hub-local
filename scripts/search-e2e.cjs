"use strict";
const { _electron } = require("playwright"),
  assert = require("node:assert/strict");
const { root, dir, env, executablePath } = require("./history-fixture.cjs");
async function run() {
  console.log(root);
  const app = await _electron.launch({ executablePath, env });
  const errors = [];
  const db = require("../src/store.cjs").openStore(dir);
  try {
    const p = await app.firstWindow();
    p.setDefaultTimeout(9000);
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.log(e.message);
    });
    const click = (q) => p.locator(q).click(),
      find = () => click("[data-action=findProjects]"),
      wait = async (n) => {
        await p.locator("#rescan:enabled").waitFor();
        assert.equal(await p.locator(".found").count(), n);
      };
    await find();
    await wait(0);
    await p.check("#includeTemp");
    await wait(3);
    await p.selectOption("#historyPeriod", "30");
    await wait(2);
    assert.equal(db.snapshot().projects.length, 0);
    assert(!(await p.locator("#finder").textContent()).includes("在庫表示"));
    await p.selectOption("#historyPeriod", "0");
    await wait(3);
    await p.selectOption("#historyAI", "claude");
    await wait(1);
    await p.selectOption("#historyAI", "all");
    await wait(3);
    await p.getByText("北風商店", { exact: true }).click();
    assert(await p.isChecked("#withHistory"));
    await p.screenshot({ path: root + "/wide.png" });
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(480, 550),
    );
    await p.waitForFunction(() => innerWidth === 480);
    await p.screenshot({ path: root + "/small.png" });
    assert(
      await p.evaluate(
        () =>
          document.querySelector("#finder").scrollWidth <=
          document.querySelector("#finder").clientWidth,
      ),
    );
    await click("#hideFound");
    await p.locator("#resetHidden").waitFor();
    await wait(2);
    await p.keyboard.press("Escape");
    await find();
    await wait(0);
    await p.check("#includeTemp");
    await wait(2);
    await p.selectOption("#historyPeriod", "30");
    await wait(1);
    await click("#resetHidden");
    await wait(2);
    assert.equal(db.snapshot().projects.length, 0);
    await p.fill("#findName", "北風");
    await p.check("#allFound");
    await p.check("#withHistory");
    await click("#registerFound");
    await p.locator("#finder").waitFor({ state: "hidden" });
    const snap = db.snapshot();
    assert.equal(snap.projects.length, 1);
    assert.equal(snap.sessions.length, 2);
    assert(
      snap.sessions.every(
        (s) => s.projectId === snap.projects[0].id && !s.attention,
      ),
    );
    assert(!JSON.stringify(snap).includes("SECRET_TEXT"));
    await p.locator('[data-id="2"][data-action=step]').click();
    await click('[data-id="3"][data-action=step]');
    await click("[data-action=finish]");
    await click("#menu");
    await click("footer [data-id=settings]");
    await find();
    await wait(0);
    await p.check("#includeTemp");
    await wait(2);
    await p.fill("#findName", "春の便り");
    await p.uncheck("#withHistory");
    await p.check("#allFound");
    await click("#registerFound");
    await p.locator("#finder").waitFor({ state: "hidden" });
    assert.equal(db.snapshot().projects.length, 2);
    assert.equal(db.snapshot().sessions.length, 2);
    assert.deepEqual(errors, []);
    console.log(
      "PASS initial and existing profile, both AI, scope, period, hide/reset, cancel, register with/without history, narrow",
    );
  } finally {
    db.close();
    await app.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
