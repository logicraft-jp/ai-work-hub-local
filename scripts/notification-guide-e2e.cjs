"use strict";
const { _electron } = require("playwright");
const { expect } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");

async function run() {
  const root = fs.mkdtempSync("/private/tmp/awh-guide-");
  let app;
  try {
    app = await _electron.launch({
      executablePath: path.resolve(
        process.env.AWH_APP || "dist/AI Work Hub Local.app",
        "Contents/MacOS/AI Work Hub Local",
      ),
      env: {
        ...process.env,
        AWH_LOCAL_DIR: root + "/data",
        AWH_LOCAL_NO_SCAN: "1",
        AWH_CODEX_HOME: root + "/codex",
        AWH_CLAUDE_CONFIG_DIR: root + "/claude",
      },
    });
    const page = await app.firstWindow();
    await page
      .locator("#notificationGuide")
      .waitFor({ state: "attached", timeout: 5000 });
    page.setDefaultTimeout(5000);
    const guide = page.locator("#notificationGuide");
    const action = page.locator("#notificationAction");
    const current = await page.evaluate(() =>
      window.hub.call("notificationStatus"),
    );
    console.log("macOS", current);
    expect(["denied", "undetermined", "granted"]).toContain(current.value);
    if (current.value !== "granted") await expect(guide).toBeVisible();
    await app.evaluate(({ shell }) => {
      const cache = process.mainModule.require("node:module")._cache;
      const entry = Object.values(cache).find((m) =>
        m.filename.endsWith("/notification-permission.node"),
      );
      const native = (entry.exports = {});
      global.guideState = "denied";
      global.guideRequests = 0;
      global.guideLinks = [];
      native.status = async () => global.guideState;
      native.request = async () => {
        global.guideRequests++;
        return (global.guideState = "granted");
      };
      shell.openExternal = async (url) => {
        global.guideLinks.push(url);
        if (global.guideLinks.length > 1) throw Error("test");
      };
    });
    const focus = async (state) => {
      await app.evaluate((_, value) => {
        global.guideState = value;
      }, state);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    };
    await focus("denied");
    await expect(action).toHaveText("通知設定を開く");
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().endsWith("/index.html"))
        .setSize(480, 600),
    );
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(480);
    expect(
      await guide.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBeTruthy();
    const close = page.locator("#dismissNotificationGuide");
    expect((await close.boundingBox()).x).toBeGreaterThan(
      (await action.boundingBox()).x,
    );
    if (process.env.AWH_GUIDE_PREVIEW)
      await guide.screenshot({ path: process.env.AWH_GUIDE_PREVIEW });
    await action.click();
    await expect
      .poll(() => app.evaluate(() => global.guideLinks))
      .toEqual([
        "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=jp.logicraft.aiworkhub.local",
      ]);
    await action.click();
    await expect(guide).toContainText("通知設定を開けませんでした");
    await focus("granted");
    await expect(guide).toBeHidden();
    await focus("undetermined");
    await expect(action).toHaveText("通知を許可");
    expect(await app.evaluate(() => global.guideRequests)).toBe(0);
    await action.click();
    await expect(guide).toBeHidden();
    expect(await app.evaluate(() => global.guideRequests)).toBe(1);
    await focus("denied");
    await expect(guide).toBeVisible();
    await focus("unknown");
    await expect(guide).toBeHidden();
    await focus("denied");
    await page.locator("#dismissNotificationGuide").click();
    await focus("denied");
    await expect(guide).toBeHidden();
    console.log("PASS notification guide");
  } finally {
    await app?.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
