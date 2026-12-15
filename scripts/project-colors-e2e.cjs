"use strict";
const { _electron } = require("playwright"),
  { expect } = require("@playwright/test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-project-colors-"),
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
  db = require("../src/store.cjs").openStore(dir);
for (const [index, name] of ["見本の商品管理", "見本の請求管理"].entries()) {
  const folder = root + "/project-" + index;
  fs.mkdirSync(folder);
  db.action("folder", { name, path: folder });
  db.action("inventory", {
    provider: "codex",
    path: folder,
    items: [{ id: "sample-" + index, title: name + "の表示を確認する" }],
  });
}
require("../src/discovery.cjs").save(dir, { mode: "registered", paused: [] });
const before = db.snapshot(),
  projects = before.projects,
  errors = [];
let app, page;
async function start() {
  app = await _electron.launch({ executablePath, env });
  page = await app.firstWindow();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.context().setOffline(true);
  await page.locator("aside").waitFor();
}
const sidebar = (id) =>
  page.locator('aside [data-action=nav][data-id="' + id + '"] .projectDot');
const background = (locator) =>
  locator.evaluate((element) => getComputedStyle(element).backgroundColor);
async function checkList(id, color) {
  await page.locator("aside [data-action=nav][data-id=all]").click();
  const session = before.sessions.find((row) => row.projectId === id);
  const dot = page.locator(
    '.session[data-id="' + session.id + '"] .projectDot',
  );
  await expect(dot).toHaveCount(1);
  assert.equal(
    await background(dot),
    color,
    "session and sidebar colors agree",
  );
}
async function settings() {
  await page.locator("aside [data-action=nav][data-id=settings]").click();
  await expect(page.locator("select[data-project-color]")).toHaveCount(2);
}
async function run() {
  console.log(root);
  try {
    await start();
    const initial = await Promise.all(
      projects.map((p) => background(sidebar(p.id))),
    );
    assert.notEqual(initial[0], initial[1], "initial project colors differ");
    assert.notEqual(initial[0], "rgba(0, 0, 0, 0)", "project color is visible");
    await checkList(projects[0].id, initial[0]);
    await checkList(projects[1].id, initial[1]);
    await settings();
    const selector = 'select[data-project-color="' + projects[0].id + '"]';
    const choice = page.locator(selector);
    const values = await choice
      .locator("option")
      .evaluateAll((options) => options.map((o) => o.value));
    const previous = await choice.inputValue();
    const value = values.slice(2).find((v) => v !== previous);
    assert.ok(value, "a third or later color is available");
    await choice.focus();
    await choice.selectOption(value);
    await expect(page.locator(selector)).toHaveValue(value);
    await expect(page.locator(selector)).toBeFocused();
    const changed = await background(sidebar(projects[0].id));
    assert.notEqual(changed, initial[0], "chosen color updates sidebar");
    await page.screenshot({ path: root + "/settings-wide.png" });
    await checkList(projects[0].id, changed);
    await page.screenshot({ path: root + "/list-wide.png" });
    await settings();
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(480, 550),
    );
    await page.locator(selector).scrollIntoViewIfNeeded();
    await page.screenshot({ path: root + "/settings-narrow.png" });
    await app.close();
    app = null;
    await start();
    assert.equal(
      await background(sidebar(projects[0].id)),
      changed,
      "color survives restart",
    );
    await settings();
    await expect(page.locator(selector)).toHaveValue(value);
    await checkList(projects[0].id, changed);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(1280, 800),
    );
    await settings();
    const openCustom = async () => {
      await page.locator(selector).selectOption("custom");
      await expect(page.locator("#colorDialog")).toBeVisible();
    };
    const rgbValues = async () =>
      Promise.all(
        ["R", "G", "B"].map((c) => page.locator("#color" + c).inputValue()),
      );
    await openCustom();
    await page.locator("#colorHex").fill("#12ABEF");
    await expect(page.locator("#colorPicker")).toHaveValue("#12abef");
    assert.deepEqual(await rgbValues(), ["18", "171", "239"]);
    assert.equal(
      await background(page.locator("#colorPreview")),
      "rgb(18, 171, 239)",
    );
    await page.locator("#colorCancel").click();
    await expect(page.locator("#colorDialog")).not.toBeVisible();
    assert.equal(
      await background(sidebar(projects[0].id)),
      changed,
      "cancel preserves the saved color",
    );
    await openCustom();
    await page.locator("#colorPicker").fill("#bada55");
    await expect(page.locator("#colorHex")).toHaveValue(/#bada55/i);
    assert.deepEqual(await rgbValues(), ["186", "218", "85"]);
    await page.keyboard.press("Escape");
    await expect(page.locator("#colorDialog")).not.toBeVisible();
    assert.equal(
      await background(sidebar(projects[0].id)),
      changed,
      "Escape preserves the saved color",
    );
    await openCustom();
    await page.locator("#colorHex").fill("#XYZ123");
    await expect(page.locator("#colorError")).not.toBeEmpty();
    await expect(page.locator("#colorSave")).toBeDisabled();
    await page.locator("#colorHex").fill("#123456");
    await expect(page.locator("#colorSave")).toBeEnabled();
    for (const invalid of ["256", "-1", "1.5", ""]) {
      await page.locator("#colorR").fill(invalid);
      await expect(page.locator("#colorSave")).toBeDisabled();
      await expect(page.locator("#colorError")).not.toBeEmpty();
    }
    await page.locator("#colorR").fill("240");
    await page.locator("#colorG").fill("128");
    await page.locator("#colorB").fill("32");
    await expect(page.locator("#colorHex")).toHaveValue(/#f08020/i);
    await expect(page.locator("#colorPicker")).toHaveValue("#f08020");
    assert.equal(
      await background(page.locator("#colorPreview")),
      "rgb(240, 128, 32)",
    );
    await expect(page.locator("#colorSave")).toBeEnabled();
    await page.screenshot({ path: root + "/custom-wide.png" });
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(480, 550),
    );
    await page.screenshot({ path: root + "/custom-narrow.png" });
    await page.locator("#colorSave").click();
    await expect(page.locator("#colorDialog")).not.toBeVisible();
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(1280, 800),
    );
    const custom = "rgb(240, 128, 32)";
    assert.equal(await background(sidebar(projects[0].id)), custom);
    await checkList(projects[0].id, custom);
    await app.close();
    app = null;
    await start();
    assert.equal(
      await background(sidebar(projects[0].id)),
      custom,
      "custom color survives restart",
    );
    await settings();
    await openCustom();
    await expect(page.locator("#colorHex")).toHaveValue(/#f08020/i);
    assert.deepEqual(await rgbValues(), ["240", "128", "32"]);
    await page.locator("#colorCancel").click();
    await page.locator(selector).selectOption(value);
    assert.equal(
      await background(sidebar(projects[0].id)),
      changed,
      "preset can replace a custom color",
    );
    await checkList(projects[0].id, changed);
    assert.deepEqual(
      db.snapshot(),
      before,
      "color preferences leave project and session data unchanged",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS distinct automatic colors, selection, focus, sidebar/list agreement, restart persistence, custom RGB/HEX/picker synchronization, invalid input, cancel, Escape, preset restoration, unchanged database, offline",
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
