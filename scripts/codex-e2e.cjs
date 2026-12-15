"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const assert = require("node:assert/strict");
const { _electron } = require("playwright");
const root = process.env.AWH_PROBE_ROOT;
assert.match(root || "", /^\/private\/tmp\/awh-local-codex-[a-zA-Z0-9]+$/);
const data = path.join(root, "data");
const home = path.join(root, "codex-home");
const settings = path.join(home, "hooks.json");
const before = fs.readFileSync(settings);
const exe = path.join(
  require("node:os").homedir(),
  "Applications/AI Work Hub Local.app/Contents/MacOS/AI Work Hub Local",
);
async function run() {
  const launch = (scan) =>
    _electron.launch({
      executablePath: exe,
      args: [],
      env: {
        ...process.env,
        AWH_LOCAL_DIR: data,
        AWH_CODEX_HOME: home,
        AWH_CLAUDE_CONFIG_DIR: path.join(root, "claude-config"),
        AWH_LOCAL_NO_SCAN: scan ? "0" : "1",
      },
    });
  let app = await launch(false);
  try {
    const page = await app.firstWindow();
    await page.locator("aside").waitFor({ timeout: 10000 });
    let navigations = 0;
    page.on("framenavigated", () => navigations++);
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ["scripts/probe-codex.cjs"],
      { timeout: 40000 },
    );
    const { calls, threadId, hooks, inventory } = JSON.parse(stdout);
    console.log({
      calls,
      hooks,
      listed: inventory.some((item) => item.id === threadId),
    });
    assert(before.equals(fs.readFileSync(settings)));
    assert.equal(hooks.length, 4);
    assert(hooks.every((h) => h.trustStatus === "trusted" && h.enabled));
    assert(calls > 0 && inventory.some((item) => item.id === threadId));
    const read = () => {
      const db = new (require("node:sqlite").DatabaseSync)(
        path.join(data, "hub.sqlite"),
        { readOnly: true },
      );
      try {
        const rows = db
          .prepare(
            "SELECT event,run_id FROM observations WHERE provider=? AND native_id=? ORDER BY rowid",
          )
          .all("codex", threadId);
        const sessions = db
          .prepare(
            "SELECT id,folder,result_revision,reviewed_revision,status FROM sessions WHERE provider=? AND native_id=?",
          )
          .all("codex", threadId);
        return { rows, sessions };
      } finally {
        db.close();
      }
    };
    const { rows, sessions } = read();
    console.log({
      events: rows.map((r) => r.event),
      sessions: sessions.length,
      revision: sessions[0]?.result_revision,
      reviewed: sessions[0]?.reviewed_revision,
      status: sessions[0]?.status,
    });
    assert.equal(sessions.length, 1);
    const row = page.locator('.session[data-id="' + sessions[0].id + '"]');
    await row.waitFor({ timeout: 8000 });
    assert(
      (await row.locator("b").innerText()).includes(
        path.basename(sessions[0].folder),
      ),
    );
    await row.getByText("確認待ち", { exact: true }).waitFor({ timeout: 5000 });
    assert.equal(navigations, 0);
    assert.equal(sessions[0].result_revision, 1);
    assert.equal(sessions[0].reviewed_revision, 0);
    console.log("PASS: automatic review row, no reload, same native ID");
    const turn = rows.find((r) => r.event === "UserPromptSubmit")?.run_id;
    assert(turn && turn === rows.find((r) => r.event === "Stop")?.run_id);
    for (const file of ["hub.sqlite", "hub.sqlite-wal", "hub.sqlite-shm"]) {
      const p = path.join(data, file);
      if (fs.existsSync(p)) {
        const bytes = fs.readFileSync(p);
        for (const marker of [
          "Synthetic fixture only.",
          "Fixture complete.",
          "last_assistant_message",
          "hook_event_name",
        ])
          assert(!bytes.includes(marker));
      }
    }
    console.log(
      "PASS: matching turn IDs and no fixture body/raw fields in Hub database",
    );
    assert.deepEqual(
      rows.map((r) => r.event).sort(),
      ["SessionStart", "UserPromptSubmit", "Stop", "SessionEnd"].sort(),
    );

    await row.click();
    const memo = "検証用の次回メモ";
    await page.locator("article [data-action=addNext]").click();
    await page.fill("#memoText", memo);
    await page.locator("[data-action=confirmMemo]").click();
    await page.locator("#memoDialog").waitFor({ state: "hidden" });
    await page
      .getByText("保存済み · 第1版", { exact: true })
      .waitFor({ timeout: 5000 });
    await app.close();
    const started = Date.now();
    app = await launch(true);
    const again = await app.firstWindow();
    again.setDefaultTimeout(15000);
    await again.locator("[data-id=settings]").click();
    await again.locator("#advanced summary").click();
    await again.waitForFunction(() =>
      document.body.innerText.includes("一覧を照合"),
    );
    const db = new (require("node:sqlite").DatabaseSync)(
      path.join(data, "hub.sqlite"),
      { readOnly: true },
    );
    try {
      const c = db
        .prepare(
          "select last_success_at,error from connections where provider='codex' and folder=?",
        )
        .get(path.join(root, "project"));
      assert(!c.error && Date.parse(c.last_success_at) >= started);
      assert.equal(
        db
          .prepare("select count(*) n from results where session_id=?")
          .get(sessions[0].id).n,
        1,
      );
      assert.equal(
        db.prepare("pragma integrity_check").get().integrity_check,
        "ok",
      );
    } finally {
      db.close();
    }
    assert.deepEqual(read(), { rows, sessions });
    await again.locator("[data-id=review]").click();
    const restored = again.locator(
      '.session[data-id="' + sessions[0].id + '"]',
    );
    await restored.getByText("確認待ち", { exact: true }).waitFor();
    await restored.click();
    assert.equal(
      await again.locator("article .memoItem span").textContent(),
      memo,
    );
    console.log(
      "PASS: normal inventory after restart, one session, one result, memo and attention retained, integrity ok",
    );
  } finally {
    await app.close();
  }
}
run().catch((e) => {
  console.error(
    e.name,
    e.code || "failed",
    e.stack?.split("\n").find((l) => l.includes("codex-e2e.cjs")),
  );
  process.exitCode = 1;
});
