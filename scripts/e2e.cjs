const { _electron } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path"),
  { execFileSync, execFile } = require("node:child_process"),
  assert = require("node:assert/strict");
const root = fs.mkdtempSync("/private/tmp/awh-window-"),
  dir = root + "/data",
  cwd = root + "/project";
fs.mkdirSync(cwd);
const exe = path.resolve(
  process.env.AWH_APP || "dist/AI Work Hub Local.app",
  "Contents/MacOS/AI Work Hub Local",
);
const env = {
  ...process.env,
  AWH_LOCAL_DIR: dir,
  AWH_LOCAL_NO_SCAN: "1",
  AWH_PROBE_ROOT: root,
  AWH_CLAUDE_CONFIG_DIR: root + "/claude-config",
  AWH_CODEX_HOME: root + "/codex-home",
};
const db = require("../src/store.cjs").openStore(dir);
const folder = db.action("folder", { name: "見本プロジェクト", path: cwd });
const hook = (id, t = 1, provider = "codex") =>
  execFileSync(
    exe,
    [path.join(path.dirname(exe), "../Resources/app/src/hook.cjs"), provider],
    {
      env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
      input: JSON.stringify({
        cwd,
        hook_event_name: "Stop",
        session_id: id,
        turn_id: "turn" + t,
        prompt: "never-store-this",
        last_assistant_message: "neither-this",
      }),
    },
  );
const inv = (items) =>
  db.action("inventory", { provider: "codex", path: cwd, items });
let app, p;
async function start() {
  app = await _electron.launch({
    executablePath: exe,
    env,
    args: process.env.AWH_TEST_OFFLINE
      ? [
          "--host-resolver-rules=MAP * ~NOTFOUND",
          "--proxy-server=http://127.0.0.1:1",
        ]
      : [],
    timeout: 15000,
  });
  p = await app.firstWindow();
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => console.error(e.message));
  await p.context().setOffline(true);
  assert.equal(await p.evaluate(() => navigator.onLine), false);
  await p.locator("aside").waitFor();
}
const click = (action) =>
  p
    .locator("[data-action=" + action + "]")
    .first()
    .click();
const seen = (text) =>
  p
    .getByText(text, { exact: text !== "要確認はありません" })
    .first()
    .waitFor();
async function expectUnnamed(nativeId) {
  const session = db.snapshot().sessions.find((s) => s.nativeId === nativeId);
  assert(session);
  const label = await p
    .locator('.session[data-id="' + session.id + '"] b')
    .innerText();
  assert(label.startsWith(path.basename(session.folder) + " · "));
  assert(!label.includes(nativeId));
}
async function run() {
  console.log(root);
  await start();
  await seen("要確認はありません");
  hook("a4d9c2ab");
  inv([{ id: "a4d9c2ab", archived: false }]);
  await expectUnnamed("a4d9c2ab");
  hook("a4d9c2ab");
  await p.fill("#free", "一覧で必要な情報を先に読めるようにする。");
  inv([{ id: "a4d9c2ab", title: "商品一覧の表示改善" }]);
  await seen("商品一覧の表示改善");
  await click("save");
  await seen("保存済み · 第1版");
  await p.locator("article [data-action=addNext]").click();
  await p.fill("#memoText", "列の並び順を確認してから、詳細の余白を整える。");
  await p.locator("[data-action=confirmMemo]").click();
  await p.locator("#memoDialog").waitFor({ state: "hidden" });
  await p.fill("#newTask", "商品カードの表示を確認する");
  await click("addTask");
  await p.locator("[data-progress]").selectOption("doing");
  await p.waitForFunction(
    () => document.querySelector("[data-progress]").value === "doing",
  );
  await p.locator("[data-progress]").selectOption("done");
  await p.locator(".done").waitFor();
  assert.equal(db.snapshot().sessions[0].resultRevision, 1);
  assert.equal(db.snapshot().sessions[0].attention, true);
  await click("review");
  await seen("要確認はありません");
  hook("be43239e", 1, "claude");
  hook("a4d9c2ab", 2);
  await seen("商品一覧の表示改善");
  await p.getByText("商品一覧の表示改善", { exact: true }).first().click();
  await p.locator("output").waitFor({ state: "hidden" });
  await p.screenshot({ path: root + "/standard.png" });
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(720, 800),
  );
  await p.locator(".back").waitFor();
  await p.screenshot({ path: root + "/narrow.png" });
  await click("back");
  await p.locator(".list").waitFor();
  await p.locator(".session").first().click();
  await p.locator("article [data-action=editNext]").click();
  await p.fill("#memoText", "狭い画面でメモを保存");
  await p.locator("[data-action=confirmMemo]").click();
  await p.locator("#memoDialog").waitFor({ state: "hidden" });
  await seen("保存済み · 第3版");
  await app.close();
  app = null;
  hook("offline1");
  inv([{ id: "offline1", archived: false }]);
  await start();
  await expectUnnamed("offline1");
  await p.getByText("商品一覧の表示改善", { exact: true }).first().click();
  assert.equal(
    await p.locator("article .memoItem span").textContent(),
    "狭い画面でメモを保存",
  );
  assert.equal(db.snapshot().tasks[0].status, "done");
  assert(!fs.readFileSync(db.filename).includes("never-store-this"));
  console.log(
    "PASS: packaged offline, Hook, late title, duplicate, notes, task, review, narrow, restart",
  );
  if (process.argv.includes("--native")) {
    const before = db.snapshot().sessions.length;
    const probe = await require("node:util").promisify(execFile)(
      process.execPath,
      ["scripts/probe-collect.cjs"],
      { env, timeout: 95000 },
    );
    const result = JSON.parse(probe.stdout);
    assert.equal(result.exitCode, 0);
    const native = result.inventory[0].id;
    await expectUnnamed(native);
    assert.equal(db.snapshot().sessions.length, before + 1);
    await p.screenshot({ path: root + "/native.png" });
    console.log("PASS: live Claude CLI → Hook → window", native.slice(0, 8));
  }
  await app.close();
  app = null;
  env.AWH_LOCAL_NO_SCAN = "0";
  fs.mkdirSync(env.AWH_CODEX_HOME, { recursive: true });
  await start();
  await p.locator("[data-id=settings]").click();
  await p.locator("#info-codex summary").click();
  await p.locator("#advanced summary").click();
  await p
    .getByText(/一覧取得済み/)
    .first()
    .waitFor({ timeout: 25000 });
  await p.waitForFunction(() => document.body.innerText.includes("一覧を照合"));
  const results = db
    .snapshot()
    .connections.map((c) => [c.provider, !!c.lastSuccessAt, c.error]);
  console.log("packaged scan", results);
  assert(results.length === 2 && results.every((r) => r[1] && !r[2]));
}
run()
  .catch((e) => {
    console.error(e);
    p?.locator("body")
      .innerText()
      .then(console.log)
      .catch(() => {});
    process.exitCode = 1;
  })
  .finally(async () => {
    await app?.close();
    db.close();
  });
