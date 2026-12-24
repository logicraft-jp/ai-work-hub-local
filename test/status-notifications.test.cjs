"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { EventEmitter } = require("node:events");
const { DatabaseSync } = require("node:sqlite");
const { openStore } = require("../src/store.cjs");
const {
  createStatusNotifications,
} = require("../src/status-notifications.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "awh-notifications-"));
  const dir = path.join(root, "data"),
    cwd = path.join(root, "project");
  fs.mkdirSync(cwd);
  const db = openStore(dir),
    project = db.action("folder", { path: cwd, name: "見本" });
  require("../src/discovery.cjs").save(dir, { mode: "registered", paused: [] });
  let sequence = 0;
  const event = (provider, kind, extra = {}) =>
    db.ingest(provider, {
      cwd,
      session_id: provider + "-one",
      hook_event_name: kind,
      turn_id: "turn-1",
      timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, sequence)).toISOString(),
      observation_id: "event-" + sequence++,
      ...extra,
    });
  const sent = [],
    opened = [];
  class Notification extends EventEmitter {
    static isSupported() {
      return true;
    }
    constructor(options) {
      super();
      this.options = options;
    }
    show() {
      sent.push(this);
    }
    close() {
      this.emit("close");
    }
  }
  t.after(() => {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    dir,
    cwd,
    db,
    project,
    event,
    sent,
    opened,
    Notification,
    create() {
      return createStatusNotifications({
        dir,
        db,
        Notification,
        showSession: (target) => opened.push(target),
      });
    },
  };
}
test("both providers retain rapid transitions and omit history, duplicates and stale events", (t) => {
  const f = fixture(t);
  f.event("codex", "SessionStart");
  const notifier = f.create();
  for (const provider of ["codex", "claude"]) {
    f.event(provider, "UserPromptSubmit");
    f.event(provider, "PermissionRequest");
    f.event(provider, "Stop");
    f.event(provider, "Stop", { observation_id: "duplicate-stop-" + provider });
    f.event(provider, "SessionEnd");
    f.event(provider, "SessionEnd", { timestamp: "2020-01-01T00:00:00Z" });
  }
  notifier.poll();
  assert.deepEqual(
    f.sent.map((n) => n.options.body),
    [
      "Codex · 処理中",
      "Codex · 承認待ち",
      "Codex · 応答完了",
      "Codex · 終了",
      "Claude Code · 処理中",
      "Claude Code · 承認待ち",
      "Claude Code · 応答完了",
      "Claude Code · 終了",
    ],
  );
  assert.ok(
    f.sent.every(
      (n) => n.options.silent && !JSON.stringify(n.options).includes(f.cwd),
    ),
  );
  f.sent[0].emit("click");
  assert.equal(
    f.opened[0].id,
    f.db.snapshot().sessions.find((s) => s.provider === "codex").id,
  );
  notifier.poll();
  assert.equal(f.sent.length, 8);
  notifier.dispose();
});
test("startup, reset, pause and notification failure do not replay or interrupt", (t) => {
  const f = fixture(t);
  f.event("codex", "UserPromptSubmit");
  const notifier = f.create();
  notifier.poll();
  assert.equal(f.sent.length, 0);
  f.event("codex", "Stop");
  notifier.reset();
  notifier.poll();
  assert.equal(f.sent.length, 0);
  require("../src/discovery.cjs").save(f.dir, {
    mode: "registered",
    paused: [f.project.id],
  });
  f.event("claude", "UserPromptSubmit");
  notifier.poll();
  assert.equal(f.sent.length, 0);
  require("../src/discovery.cjs").save(f.dir, {
    mode: "registered",
    paused: [],
  });
  f.Notification.prototype.show = function () {
    this.emit("failed", {}, "denied");
    throw Error("denied");
  };
  f.event("claude", "Stop");
  assert.doesNotThrow(() => notifier.poll());
});
test("v9 migration and backup restoration preserve transitions", (t) => {
  const f = fixture(t);
  f.event("codex", "UserPromptSubmit");
  const backup = f.db.action("backup");
  f.event("codex", "Stop");
  f.db.action("restore", { path: backup.path });
  assert.deepEqual(
    f.db.notificationBatch(0).items.map((x) => x.status),
    ["running"],
  );
  const raw = new DatabaseSync(f.db.filename);
  raw.exec(
    "ALTER TABLE observations DROP COLUMN notification_status; PRAGMA user_version=9",
  );
  raw.close();
  const legacyBackup = path.join(f.dir, "backups", "legacy-v9.sqlite");
  fs.copyFileSync(f.db.filename, legacyBackup);
  assert.deepEqual(f.db.notificationBatch(0).items, []);
  f.db.action("restore", { path: legacyBackup });
  assert.deepEqual(f.db.notificationBatch(0).items, []);
  f.event("codex", "Stop");
  assert.equal(f.db.notificationBatch(0).items[0].status, "observed");
});
