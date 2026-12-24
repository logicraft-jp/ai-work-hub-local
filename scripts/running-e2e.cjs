"use strict";
const { _electron } = require("playwright"),
  { expect } = require("@playwright/test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const root = fs.mkdtempSync("/private/tmp/awh-running-"),
  dir = root + "/data",
  cwd = root + "/project",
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
  };
fs.mkdirSync(cwd);
const db = require("../src/store.cjs").openStore(dir);
db.action("folder", { name: "見本プロジェクト", path: cwd });
require("../src/discovery.cjs").save(dir, { mode: "registered", paused: [] });
let sequence = 0;
const event = (provider, id, kind, extra = {}) =>
  db.ingest(provider, {
    cwd,
    session_id: id,
    turn_id: "turn-1",
    hook_event_name: kind,
    timestamp: new Date(Date.now() + sequence++).toISOString(),
    observation_id: "event-" + sequence,
    ...extra,
  });
for (const [provider, id, title] of [
  ["codex", "codex-one", "商品一覧の見直し"],
  ["codex", "codex-two", "印刷レイアウトの確認"],
  ["claude", "claude-one", "資料の余白調整"],
  ["claude", "claude-idle", "作業待ちの見本"],
]) {
  db.action("inventory", {
    provider,
    path: cwd,
    items: [{ id, title }],
  });
}
async function run() {
  console.log(root);
  const app = await _electron.launch({ executablePath, env });
  const errors = [];
  try {
    const p = await app.firstWindow();
    p.setDefaultTimeout(8000);
    p.on("pageerror", (error) => errors.push(error.message));
    await p.context().setOffline(true);
    await p.locator("aside").waitFor();
    const active = (provider) =>
      p.locator('header [data-action=runningAI][data-id="' + provider + '"]');
    await expect(p.locator("header [data-action=runningAI]")).toHaveCount(0);
    event("codex", "codex-one", "Stop", { turn_id: "previous-turn" });
    event("codex", "codex-one", "UserPromptSubmit");
    await expect(active("codex")).toBeVisible();
    await expect(active("codex")).toContainText("Codex");
    await expect(active("codex")).toContainText("1");
    await expect(active("claude")).toHaveCount(0);
    event("codex", "codex-two", "UserPromptSubmit");
    event("claude", "claude-one", "UserPromptSubmit");
    await expect(active("codex")).toContainText("2");
    await expect(active("claude")).toContainText("Claude Code");
    await expect(active("claude")).toContainText("1");
    await active("codex").click();
    await expect(p.locator("#filter")).toHaveValue("running-codex");
    await expect(p.locator(".session")).toHaveCount(2);
    for (const badge of await p.locator(".session em.running").all())
      await expect(badge).toHaveText("Codex 処理中");
    const parent = db
      .snapshot()
      .sessions.find((s) => s.nativeId === "codex-one");
    const parentRow = p.locator('.session[data-id="' + parent.id + '"]');
    await parentRow.click();
    await expect(p.locator("article em.running")).toHaveText("Codex 処理中");
    const reviewTab = p.locator("aside [data-action=nav][data-id=review]");
    await expect(reviewTab.locator("small")).toHaveText("0");
    for (const kind of ["SubagentStart", "SubagentStop"]) {
      event("codex", "codex-one", kind, {
        agent_id: "child",
        thread_id: "child-thread",
      });
      await expect(
        p.locator(".session").getByText("確認待ち", { exact: true }),
      ).toHaveCount(0);
      await expect(
        p.locator("article").getByText("確認待ち", { exact: true }),
      ).toHaveCount(0);
      await expect(p.locator("article [data-action=review]")).toHaveCount(0);
      assert.equal(
        db.snapshot().sessions.find((s) => s.nativeId === "codex-one").status,
        "running",
      );
    }
    await expect(reviewTab.locator("small")).toHaveText("1");
    await reviewTab.click();
    await expect(parentRow).toHaveCount(0);
    await active("claude").click();
    await expect(p.locator("#filter")).toHaveValue("running-claude");
    await expect(p.locator(".session")).toHaveCount(1);
    await expect(p.locator(".session em.running")).toHaveText(
      "Claude Code 処理中",
    );
    await expect(p.locator("article em.running")).toHaveText(
      "Claude Code 処理中",
    );
    const backgroundStop = {
      observation_id: "claude-background-stop",
      background_tasks: [
        {
          id: "shell-task",
          type: "shell",
          status: "running",
          command: "FORBIDDEN_COMMAND",
        },
        { id: "agent-task", type: "subagent", status: "running" },
      ],
    };
    const claudeSession = () =>
      db.snapshot().sessions.find((s) => s.nativeId === "claude-one");
    event("claude", "claude-one", "Stop", backgroundStop);
    event("claude", "claude-one", "Stop", backgroundStop);
    await expect(active("claude")).toContainText("1");
    await expect(p.locator(".session em.running")).toHaveText(
      "Claude Code 処理中",
    );
    await expect(
      p.locator(".session").getByText("確認待ち", { exact: true }),
    ).toHaveCount(0);
    await expect(
      p.locator("article").getByText("確認待ち", { exact: true }),
    ).toHaveCount(0);
    await expect(p.locator("article [data-action=review]")).toHaveCount(0);
    assert.equal(claudeSession().resultRevision, 0);
    await p.screenshot({ path: root + "/wide.png" });
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(480, 550),
    );
    await p.waitForFunction(() => innerWidth === 480);
    const menu = await p.locator("#menu").boundingBox();
    assert(menu);
    const areas = [];
    for (const provider of ["codex", "claude"]) {
      const rect = await active(provider).boundingBox();
      assert(rect && rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 480);
      assert(
        rect.x >= menu.x + menu.width ||
          rect.x + rect.width <= menu.x ||
          rect.y >= menu.y + menu.height ||
          rect.y + rect.height <= menu.y,
        "running provider button overlaps menu",
      );
      areas.push(rect);
      await active(provider).click();
      await expect(p.locator("#filter")).toHaveValue("running-" + provider);
      await expect(p.locator(".session")).toHaveCount(
        provider === "codex" ? 2 : 1,
      );
    }
    assert(
      areas[0].x + areas[0].width <= areas[1].x ||
        areas[1].x + areas[1].width <= areas[0].x ||
        areas[0].y + areas[0].height <= areas[1].y ||
        areas[1].y + areas[1].height <= areas[0].y,
      "running provider buttons overlap",
    );
    await p.screenshot({ path: root + "/small.png" });
    event("claude", "claude-one", "Stop", { background_tasks: [] });
    await expect(active("claude")).toHaveCount(0);
    await expect(p.locator(".session")).toHaveCount(0);
    for (let turn = 0; turn < 2; turn++) {
      event("claude", "claude-idle", "UserPromptSubmit", {
        turn_id: null,
        timestamp: null,
        observation_id: null,
      });
      await expect(active("claude")).toContainText("1");
      await expect(p.locator(".session em.running")).toHaveText(
        "Claude Code 処理中",
      );
      event("claude", "claude-idle", "SessionEnd", {
        turn_id: null,
        timestamp: null,
        observation_id: null,
      });
      await expect(active("claude")).toHaveCount(0);
      await expect(p.locator(".session")).toHaveCount(0);
      const ended = db
        .snapshot()
        .sessions.find((s) => s.nativeId === "claude-idle");
      assert.equal(ended.status, "unknown");
      assert.equal(ended.resultRevision, 0);
    }
    await p.screenshot({ path: root + "/claude-ended.png" });
    event("codex", "codex-one", "Stop");
    await expect(active("codex")).toContainText("1");
    event("codex", "codex-two", "SessionEnd", {
      turn_id: null,
      timestamp: null,
    });
    await expect(p.locator("header [data-action=runningAI]")).toHaveCount(0);
    await p.locator("#menu").click();
    await reviewTab.click();
    const claudeRow = p.locator(
      '.session[data-id="' + claudeSession().id + '"]',
    );
    await expect(claudeRow).toContainText("確認待ち");
    await claudeRow.click();
    await expect(
      p.locator("article").getByText("確認待ち", { exact: true }),
    ).toHaveCount(1);
    assert.equal(claudeSession().resultRevision, 1);
    await p.keyboard.press("Escape");
    await expect(parentRow).toContainText("確認待ち");
    await parentRow.click();
    await expect(
      p.locator("article").getByText("確認待ち", { exact: true }),
    ).toHaveCount(1);
    await expect(p.locator("article [data-action=review]")).toHaveCount(1);
    assert.deepEqual(errors, []);
    assert.equal(
      db.snapshot().sessions.filter((s) => s.status === "running").length,
      0,
    );
    console.log(
      "PASS provider running counts, hook updates, provider filters, list/detail badges, stop, idle exclusion, offline, 480px menu and provider buttons",
    );
  } finally {
    await app.close();
    db.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
