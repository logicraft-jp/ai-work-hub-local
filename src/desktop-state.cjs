"use strict";
const sessionLabel = require("./session-label.js");
const { desktopProvider, activeProjects } = require("./resume.cjs");
function launchTarget(s) {
  return { sessionId: s?.id ?? null, desktopProvider: desktopProvider(s) };
}
function projectDesktop(snapshot, config, prefs = {}) {
  const projects = new Map(snapshot.projects.map((p) => [p.id, p.name]));
  const active = activeProjects(snapshot, config);
  const linked = new Set([
    ...snapshot.tasks.map((t) => t.sessionId),
    ...snapshot.completedNext.map((n) => n.sessionId),
    ...snapshot.sessions.map((s) => s.parentSessionId),
  ]);
  const sessions = snapshot.sessions.filter(
    (s) =>
      active.has(s.sourceProjectId ?? s.projectId) &&
      (s.provider !== "codex" ||
        s.kind !== "normal" ||
        !s.lastObservedAt ||
        s.title ||
        s.sourceUpdatedAt ||
        s.archived !== null ||
        s.displayName ||
        s.assignmentMode === "manual" ||
        s.notes?.free ||
        s.notes?.next ||
        s.nextItems.length ||
        linked.has(s.id)),
  );
  const project = (id) => projects.get(id) || "未分類";
  const sessionsById = new Map(sessions.map((s) => [s.id, s]));
  const choices = snapshot.tasks
    .filter(
      (t) =>
        t.status !== "done" &&
        (t.projectId == null || active.has(t.projectId)) &&
        (!t.sessionId || sessionsById.has(t.sessionId)),
    )
    .map((t) => ({
      ...launchTarget(sessionsById.get(t.sessionId)),
      key: "task:" + t.id,
      revision: t.revision,
      status: t.status,
      title: t.title,
      sessionTitle: t.sessionId
        ? sessionLabel(sessionsById.get(t.sessionId))
        : null,
      projectId: t.projectId,
      project: project(t.projectId),
      source: t.status === "doing" ? "進行中のタスク" : "未着手のタスク",
    }));
  const recent = [...sessions].sort((a, b) =>
    (b.lastObservedAt || b.sourceUpdatedAt || "").localeCompare(
      a.lastObservedAt || a.sourceUpdatedAt || "",
    ),
  );
  for (const s of recent)
    for (const n of s.nextItems)
      choices.push({
        ...launchTarget(s),
        key: "next:" + s.id + ":" + n.id,
        title: n.text,
        sessionTitle: sessionLabel(s),
        projectId: s.projectId,
        project: project(s.projectId),
        source: "次回メモ",
      });
  const byKey = new Map(choices.map((c) => [c.key, c]));
  const pin = byKey.has(prefs.pin) ? prefs.pin : null;
  const priority = (choice) =>
    choice.key === pin
      ? 0
      : choice.source === "進行中のタスク"
        ? 1
        : choice.source === "次回メモ"
          ? 2
          : 3;
  const ordered = [...choices].sort((a, b) => priority(a) - priority(b));
  const grouped = new Map();
  for (const choice of ordered) {
    const id = choice.projectId ?? null;
    if (!grouped.has(id))
      grouped.set(id, { projectId: id, project: choice.project, items: [] });
    grouped.get(id).items.push(choice);
  }
  const groups = [...grouped.values()];
  const focus = ordered[0] || null;
  const rows = sessions
    .map((s) => {
      const kind = s.unread
        ? "unread"
        : ["waiting", "running"].includes(s.status)
          ? s.status
          : null;
      return (
        kind && {
          ...launchTarget(s),
          id: s.id,
          title: sessionLabel(s),
          projectId: s.projectId,
          project: project(s.projectId),
          ai: s.provider === "codex" ? "Codex" : "Claude Code",
          time: s.lastObservedAt || s.sourceUpdatedAt,
          kind,
          status: s.status,
          next: byKey.get("next:" + s.id + ":" + s.nextItems[0]?.id) || null,
          statusRevision: s.statusRevision,
        }
      );
    })
    .filter(Boolean)
    .sort(
      (a, b) =>
        ["unread", "waiting", "running"].indexOf(a.kind) -
          ["unread", "waiting", "running"].indexOf(b.kind) ||
        (b.time || "").localeCompare(a.time || ""),
    );
  const runningByAI = {};
  let running = 0;
  for (const row of rows) {
    if (row.status !== "running") continue;
    running++;
    runningByAI[row.ai] = (runningByAI[row.ai] || 0) + 1;
  }
  const waiting = rows.filter((r) => r.kind === "waiting").length;
  const unread = rows.filter((r) => r.kind === "unread").length;
  return {
    state: {
      mini: prefs.mini === true,
      pin,
      focus,
      choices,
      groups,
      projectOptions: snapshot.projects
        .filter((p) => active.has(p.id))
        .map(({ id, name }) => ({ projectId: id, project: name })),
      rows,
      runningByAI,
      running,
      unread,
    },
    title: unread
      ? "未読 " + unread
      : waiting
        ? "承認待ち " + waiting
        : running
          ? "処理中 " + running
          : "",
  };
}
module.exports = { projectDesktop };
