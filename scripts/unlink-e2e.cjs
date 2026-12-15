"use strict";
const { _electron } = require("playwright"),
  { expect } = require("@playwright/test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const root = fs.mkdtempSync("/private/tmp/awh-unlink-"),
  dir = root + "/data",
  executablePath = path.resolve(
    process.env.AWH_APP || "dist/AI Work Hub Local.app",
    "Contents/MacOS/AI Work Hub Local",
  ),
  env = {
    ...process.env,
    AWH_LOCAL_DIR: dir,
    AWH_LOCAL_NO_SCAN: "1",
    AWH_CODEX_HOME: root + "/codex-home",
    AWH_CLAUDE_CONFIG_DIR: root + "/claude-config",
  },
  db = require("../src/store.cjs").openStore(dir),
  folders = [root + "/sample-one", root + "/sample-two"];
function contents(folder) {
  return fs
    .readdirSync(folder)
    .sort()
    .flatMap((name) => {
      const file = path.join(folder, name),
        stat = fs.lstatSync(file);
      return [
        {
          name,
          mode: stat.mode,
          mtimeMs: stat.mtimeMs,
          data: stat.isFile()
            ? crypto
                .createHash("sha256")
                .update(fs.readFileSync(file))
                .digest("hex")
            : contents(file),
        },
      ];
    });
}
for (const [index, folder] of folders.entries()) {
  fs.mkdirSync(path.join(folder, ".claude"), { recursive: true });
  fs.writeFileSync(
    path.join(folder, "README.txt"),
    "合成プロジェクト " + index,
  );
  fs.writeFileSync(
    path.join(folder, ".claude", "settings.json"),
    '{"sample":true}\n',
  );
  db.action("folder", { name: "解除確認 " + (index + 1), path: folder });
  db.action("inventory", {
    provider: "codex",
    path: folder,
    items: [{ id: "sample-" + index, title: "合成セッション " + index }],
  });
}
require("../src/discovery.cjs").save(dir, { mode: "registered", paused: [] });
const before = db.snapshot(),
  target = before.projects.find((p) => p.path === folders[0]),
  other = before.projects.find((p) => p.path === folders[1]),
  folderBefore = folders.map(contents),
  errors = [];
let app, page;
async function start() {
  app = await _electron.launch({ executablePath, env });
  page = await app.firstWindow();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.context().setOffline(true);
  await page.locator("aside").waitFor();
  await app.evaluate(({ dialog }) => {
    globalThis.unlinkDialogs = [];
    globalThis.unlinkResponse = 0;
    globalThis.unlinkFail = false;
    dialog.showMessageBox = async (_window, options) => {
      globalThis.unlinkDialogs.push(options);
      if (globalThis.unlinkFail) {
        globalThis.unlinkFail = false;
        throw Error("synthetic dialog failure");
      }
      return { response: globalThis.unlinkResponse };
    };
  });
}
const unlink = (id) =>
  page.locator('[data-action="unlinkProject"][data-id="' + id + '"]');
const settingsNav = () =>
  page.locator('aside [data-action="nav"][data-id="settings"]');
async function settings() {
  await settingsNav().click();
  await expect(unlink(target.id)).toBeVisible();
}
async function run() {
  console.log(root);
  try {
    await start();
    await settings();
    await unlink(target.id).focus();
    await page.keyboard.press("Enter");
    await expect(unlink(target.id)).toBeVisible();
    await expect(unlink(target.id)).toBeFocused();
    assert.deepEqual(
      db.snapshot(),
      before,
      "cancel preserves all application data",
    );
    const confirmation = await app.evaluate(() =>
      globalThis.unlinkDialogs.at(-1),
    );
    assert.equal(confirmation.defaultId, 0, "cancel is the default");
    assert.equal(confirmation.cancelId, 0, "Escape cancels");
    const copy = confirmation.message + "\n" + confirmation.detail;
    assert.ok(copy.includes(target.name) && copy.includes(target.path));
    assert.match(copy, /フォルダ内のファイル.*変更しません/);
    assert.match(copy, /削除/);
    await page.screenshot({ path: root + "/settings-wide.png" });
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(480, 550),
    );
    await unlink(target.id).scrollIntoViewIfNeeded();
    await page.screenshot({ path: root + "/settings-narrow.png" });
    const box = await unlink(target.id).boundingBox();
    assert.ok(
      box &&
        box.x >= 0 &&
        box.x + box.width <= (await page.evaluate(() => innerWidth)),
      "unlink fits the narrow window",
    );
    await app.evaluate(() => {
      globalThis.unlinkFail = true;
    });
    await unlink(target.id).click();
    await expect(page.locator("output.error")).not.toBeEmpty();
    assert.deepEqual(db.snapshot(), before, "dialog failure preserves data");
    await page.screenshot({ path: root + "/error-narrow.png" });
    const invalid = await page.evaluate(() =>
      window.hub.call("unlinkProject", { id: "missing-project" }),
    );
    assert.equal(invalid.ok, false, "unknown ID is rejected");
    await app.evaluate(() => {
      globalThis.unlinkResponse = 1;
    });
    await unlink(target.id).click();
    await expect(unlink(target.id)).toHaveCount(0);
    await expect(unlink(other.id)).toBeVisible();
    await expect(page.locator('.folders [data-action="folder"]')).toBeFocused();
    const after = db.snapshot();
    assert.deepEqual(
      after.projects.map((p) => p.id),
      [other.id],
    );
    assert.deepEqual(
      after.sessions,
      before.sessions.filter((s) => s.projectId === other.id),
      "other project sessions are unchanged",
    );
    assert.deepEqual(
      folders.map(contents),
      folderBefore,
      "project files and settings are unchanged",
    );
    await app.close();
    app = null;
    await start();
    await settingsNav().click();
    await expect(unlink(target.id)).toHaveCount(0);
    await expect(unlink(other.id)).toBeVisible();
    await app.evaluate(() => {
      globalThis.unlinkResponse = 1;
    });
    await unlink(other.id).click();
    await expect(page.locator('[data-action="unlinkProject"]')).toHaveCount(0);
    await expect(page.locator('.folders [data-action="folder"]')).toBeVisible();
    assert.equal(db.snapshot().projects.length, 0);
    assert.equal(db.snapshot().sessions.length, 0);
    assert.deepEqual(
      folders.map(contents),
      folderBefore,
      "all project folders survive the empty state",
    );
    await page.screenshot({ path: root + "/settings-empty.png" });
    assert.deepEqual(errors, []);
    console.log(
      "PASS cancellation, confirmation defaults, keyboard focus, dialog error, invalid ID, scoped deletion, project-folder preservation, narrow layout, restart, empty state, offline",
    );
    console.log("Screenshots: " + root);
  } finally {
    if (app) await app.close();
    db.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
