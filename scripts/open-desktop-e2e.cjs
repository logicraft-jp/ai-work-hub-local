"use strict";
const { _electron } = require("playwright");
const { expect } = require("@playwright/test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-open-desktop-");
const dir = path.join(root, "data"),
  cwd = path.join(root, "project");
fs.mkdirSync(cwd);
const db = require("../src/store.cjs").openStore(dir);
db.action("folder", { name: "見本プロジェクト", path: cwd });
require("../src/discovery.cjs").save(dir, { mode: "registered", paused: [] });
const ids = {
  codex: "11111111-1111-4111-8111-111111111111",
  claude: "22222222-2222-4222-8222-222222222222",
};
for (const provider of Object.keys(ids)) {
  db.action("inventory", {
    provider,
    path: cwd,
    items: [{ id: ids[provider], title: provider + " navigation test" }],
  });
}
const sessions = db.snapshot().sessions;
for (const s of sessions)
  db.action("task", {
    title: s.provider + " の関連作業",
    sessionId: s.id,
    projectId: s.projectId,
    status: "doing",
  });
db.action("task", {
  title: "単独タスク",
  projectId: db.snapshot().projects[0].id,
  status: "todo",
});
async function run() {
  const app = await _electron.launch({
    executablePath: path.resolve(
      process.env.AWH_APP || "dist/AI Work Hub Local.app",
      "Contents/MacOS/AI Work Hub Local",
    ),
    env: {
      ...process.env,
      AWH_LOCAL_DIR: dir,
      AWH_LOCAL_NO_SCAN: "1",
      AWH_CODEX_HOME: root + "/codex-home",
      AWH_CLAUDE_CONFIG_DIR: root + "/claude-config",
    },
  });
  async function screen(suffix) {
    await expect
      .poll(() => app.windows().some((p) => p.url().endsWith(suffix)))
      .toBe(true);
    const p = app.windows().find((p) => p.url().endsWith(suffix));
    p.setDefaultTimeout(6000);
    await p.waitForLoadState("domcontentloaded");
    return p;
  }
  async function shot(page, name) {
    if (process.env.AWH_SCREENSHOTS) {
      fs.mkdirSync(process.env.AWH_SCREENSHOTS, { recursive: true });
      await page.screenshot({
        path: path.join(process.env.AWH_SCREENSHOTS, name + ".png"),
      });
    }
  }
  async function launch(page, selector, s) {
    await app.evaluate(() => {
      globalThis.navigationUrls = [];
    });
    await page.locator(selector).click();
    await expect
      .poll(() => app.evaluate(() => globalThis.navigationUrls))
      .toEqual([
        s.provider === "codex"
          ? "codex://threads/" + ids.codex
          : "claude://resume?session=" + ids.claude,
      ]);
  }
  try {
    await app.evaluate(({ shell }) => {
      globalThis.navigationUrls = [];
      shell.openExternal = async (url) => {
        globalThis.navigationUrls.push(url);
      };
    });
    const main = await screen("index.html");
    await main.locator('nav [data-id="all"]').click();
    await expect(main.locator(".row .desktopOpen")).toHaveCount(2);
    for (const s of sessions) {
      const sel = '[data-open-desktop="' + s.id + '"]';
      const target = main.locator(".row " + sel);
      await main.mouse.move(0, 0);
      await expect(target).toHaveCSS("opacity", "0");
      await target.focus();
      await expect(target).toHaveCSS("opacity", "1");
      await expect(target).toHaveAttribute(
        "title",
        s.provider === "codex" ? "Codexで開く" : "Claudeで開く",
      );
      const selection = await main
        .locator(".row.current .session")
        .getAttribute("data-id");
      await launch(main, ".row " + sel, s);
      await expect(main.locator(".row.current .session")).toHaveAttribute(
        "data-id",
        selection,
      );
      await main
        .locator(".row")
        .filter({ hasText: s.provider + " navigation test" })
        .locator("button.session")
        .click();
      await expect(
        main.getByRole("button", { name: "CLIで開く", exact: true }),
      ).toBeVisible();
      await launch(main, "article " + sel, s);
    }
    assert.equal(
      (
        await main.evaluate(() =>
          window.hub.call("openDesktop", { id: "missing" }),
        )
      ).ok,
      false,
    );
    assert.equal(
      (
        await main.evaluate(() =>
          window.hub.call("openDesktop", { id: "codex://threads/invalid" }),
        )
      ).ok,
      false,
    );
    await main.locator(".row").first().hover();
    await shot(main, "main");
    await main.locator("#desktopPanel").click();
    const panel = await screen("#panel");
    for (const s of sessions) {
      assert.equal(
        (
          await main.evaluate(
            (id) => window.hub.call("markUnread", { id }),
            s.id,
          )
        ).ok,
        true,
      );
    }
    await expect
      .poll(
        async () =>
          (await panel.evaluate(() => window.desktop.call("state"))).rows
            .length,
      )
      .toBe(2);
    await panel.locator(".copyWorkRow [data-op=workPin]").first().click();
    const before = await panel.evaluate(() => window.desktop.call("state"));
    assert.ok(before.pin);
    for (const s of sessions)
      await launch(panel, '.copyWorkRow [data-open-desktop="' + s.id + '"]', s);
    await expect(
      panel.locator(".copyWorkRow").filter({ hasText: "単独タスク" }),
    ).toBeVisible();
    for (const s of sessions)
      await launch(
        panel,
        '.unread [data-open-desktop="' + s.id + '"] >> nth=0',
        s,
      );
    await expect(
      panel
        .locator(".copyWorkRow")
        .filter({ hasText: "単独タスク" })
        .locator("[data-open-desktop]"),
    ).toHaveCount(0);
    await shot(panel, "panel");
    await panel.locator("[data-op=toggleMini]").click();
    const mini = await screen("#mini");
    for (const s of sessions)
      await launch(mini, '[data-open-desktop="' + s.id + '"] >> nth=0', s);
    await expect(
      mini
        .locator(".miniItem")
        .filter({ hasText: "単独タスク" })
        .locator("[data-open-desktop]"),
    ).toHaveCount(0);
    await assert.rejects(
      mini.evaluate(() =>
        window.desktop.call("openDesktop", { id: "missing" }),
      ),
    );
    const after = await mini.evaluate(() => window.desktop.call("state"));
    assert.equal(after.pin, before.pin);
    assert.deepEqual(
      after.rows.map((r) => [r.id, r.kind]),
      before.rows.map((r) => [r.id, r.kind]),
    );
    await shot(mini, "mini");
    await app.evaluate(({ shell }) => {
      shell.openExternal = async () => {
        throw Error("unavailable");
      };
    });
    await mini.locator("[data-open-desktop]").first().click();
    await expect(mini.locator("#titleCopyStatus")).toContainText(
      "開けませんでした",
    );
    await expect(mini.locator("[data-open-desktop]").first()).toBeEnabled();
    console.log(
      "PASS desktop navigation URLs, detail/list/panel/mini, standalone exclusion, invalid IPC and state preservation",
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
