"use strict";
const discovery = require("./discovery.cjs");
const labels = {
  running: "処理中",
  waiting: "承認待ち",
  observed: "応答完了",
  ended: "終了",
};
function createStatusNotifications({ db, dir, Notification, showSession }) {
  let cursor = db.notificationBatch().cursor;
  const active = new Set();
  function reset() {
    cursor = db.notificationBatch().cursor;
  }
  function poll() {
    const batch = db.notificationBatch(cursor);
    if (batch.cursor < cursor) {
      cursor = batch.cursor;
      return;
    }
    cursor = batch.cursor;
    if (!batch.items.length) return;
    const root = discovery.rootFor(dir);
    const snapshot = db.snapshot();
    for (const item of batch.items) {
      if (
        !labels[item.status] ||
        !snapshot.sessions.some((s) => s.id === item.sessionId)
      )
        continue;
      if (
        root &&
        !discovery.includesFolder(
          root,
          item.folder,
          snapshot.projects,
          snapshot.excludedPaths,
        )
      )
        continue;
      if (!Notification.isSupported()) continue;
      try {
        const notification = new Notification({
          title: "AI Work Hub Local",
          body: `${item.provider === "codex" ? "Codex" : "Claude Code"} · ${labels[item.status]}`,
          silent: true,
        });
        active.add(notification);
        notification.on("click", () => {
          const s = db.snapshot().sessions.find((s) => s.id === item.sessionId);
          if (s) showSession({ id: s.id, statusRevision: s.statusRevision });
        });
        notification.on("close", () => active.delete(notification));
        notification.on("failed", () => active.delete(notification));
        notification.show();
      } catch {
        /* Notification failures must not interrupt collection. */
      }
    }
  }
  return {
    poll,
    reset,
    dispose() {
      for (const n of active) n.close();
      active.clear();
    },
  };
}
module.exports = { createStatusNotifications };
