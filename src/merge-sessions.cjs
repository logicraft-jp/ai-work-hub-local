"use strict";

// The caller owns the transaction and has already established that these rows
// refer to one conversation within the same collection scope.
module.exports = function mergeSessions(db, rows) {
  if (!rows.length) throw new Error("EMPTY_SESSION_MERGE");
  if (rows.length === 1) return rows[0].id;
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const ordered = [...rows].sort((a, b) => a.rowid - b.rowid);
  const ids = ordered.map((s) => s.id);
  const placeholders = ids.map(() => "?").join(",");
  const where = `session_id IN (${placeholders})`;
  const manual = ordered.filter((s) => s.assignment_mode === "manual");
  const latest = (items, clock) =>
    [...items].sort(
      (a, b) =>
        String(clock(b) || "").localeCompare(String(clock(a) || "")) ||
        b.rowid - a.rowid,
    )[0];
  const assignment = latest(manual, (s) =>
    String(s.assignment_revision).padStart(16, "0"),
  );
  const keeper = assignment || ordered.find((s) => s.title) || ordered[0];
  const metadata = latest(
    ordered.filter((s) => s.title),
    (s) => s.source_updated_at,
  );
  const source = latest(ordered, (s) => s.source_updated_at);
  const statusOwner =
    latest(
      ordered.filter((s) => s.last_observed_at || s.current_source_at),
      (s) => s.current_source_at || s.last_observed_at,
    ) || keeper;
  const namespace = ordered.some((s) => s.namespace === "codex-subagent")
    ? "codex-subagent"
    : keeper.namespace;
  const results = all(
    `SELECT r.*,o.source_at,o.received_at FROM results r JOIN observations o ON o.id=r.observation_id WHERE r.${where} ORDER BY COALESCE(o.source_at,o.received_at),o.rowid`,
    ...ids,
  );
  const sessions = new Map(ordered.map((s) => [s.id, s]));
  const isReviewed = (r) =>
    r.revision <= sessions.get(r.session_id).reviewed_revision;
  const sortedResults = [
    ...results.filter(isReviewed),
    ...results.filter((r) => !isReviewed(r)),
  ];
  const resultMap = new Map();
  sortedResults.forEach((r, i) =>
    resultMap.set(`${r.session_id}/${r.revision}`, i + 1),
  );
  const reviewed = sortedResults.filter(isReviewed).length;
  const reviews = all(
    `SELECT rowid,* FROM reviews WHERE ${where} ORDER BY reviewed_at,rowid`,
    ...ids,
  );
  const notes = all(
    `SELECT rowid,* FROM note_versions WHERE ${where} ORDER BY saved_at,rowid`,
    ...ids,
  );
  const pending = all(
    `SELECT rowid,* FROM pending_next WHERE ${where} ORDER BY position,rowid`,
    ...ids,
  );
  // Keep the order within each old record, then append the next record's items.
  pending.sort(
    (a, b) =>
      ids.indexOf(a.session_id) - ids.indexOf(b.session_id) ||
      a.position - b.position ||
      a.rowid - b.rowid,
  );
  const runs = all(
    `SELECT rowid,* FROM runs WHERE ${where} ORDER BY rowid`,
    ...ids,
  );
  const combinedRuns = new Map();
  for (const r of runs) {
    const old = combinedRuns.get(r.native_id);
    if (
      !old ||
      r.status === "observed" ||
      (old.status !== "observed" &&
        String(r.source_at || "") >= String(old.source_at || ""))
    )
      combinedRuns.set(r.native_id, r);
  }
  const unique = (values) => [...new Set(values.filter(Boolean))];
  const free = unique(ordered.map((s) => s.free_note)).join("\n\n");
  const next = pending.map((item) => item.text).join("\n");
  // Retain every prior note version, including each record's current contents
  // when they are absent from its saved versions.
  for (const s of ordered) {
    if (
      (s.free_note || s.next_note) &&
      !notes.some(
        (n) =>
          n.session_id === s.id &&
          n.free_note === s.free_note &&
          n.next_note === s.next_note,
      )
    )
      notes.push({
        session_id: s.id,
        free_note: s.free_note,
        next_note: s.next_note,
        saved_at:
          s.last_observed_at ||
          s.source_updated_at ||
          "1970-01-01T00:00:00.000Z",
      });
  }
  for (const table of ["results", "reviews", "note_versions", "runs"])
    run(`DELETE FROM ${table} WHERE ${where}`, ...ids);
  for (const table of [
    "observations",
    "tasks",
    "completed_next",
    "pending_next",
  ])
    run(`UPDATE ${table} SET session_id=? WHERE ${where}`, keeper.id, ...ids);
  pending.forEach((item, position) =>
    run("UPDATE pending_next SET position=? WHERE id=?", position, item.id),
  );
  for (const move of all("SELECT * FROM moves WHERE undone=0")) {
    const touched = [
      ...JSON.parse(move.before_json),
      ...JSON.parse(move.after_json),
    ].some((s) => ids.includes(s.id));
    if (touched) run("UPDATE moves SET undone=1 WHERE id=?", move.id);
  }
  for (const s of ordered)
    if (s.id !== keeper.id) run("DELETE FROM sessions WHERE id=?", s.id);
  for (const [i, r] of sortedResults.entries())
    run(
      "INSERT INTO results VALUES(?,?,?)",
      keeper.id,
      i + 1,
      r.observation_id,
    );
  const mergedReviews = new Map();
  for (const r of reviews) {
    // Each old review covered the prefix of its old result history. Since all
    // reviewed results now form the first prefix, its new boundary is safe.
    const boundary = Math.max(
      0,
      ...results
        .filter(
          (v) => v.session_id === r.session_id && v.revision <= r.revision,
        )
        .map((v) => resultMap.get(`${v.session_id}/${v.revision}`)),
    );
    const old = mergedReviews.get(boundary);
    if (!old || r.reviewed_at > old) mergedReviews.set(boundary, r.reviewed_at);
  }
  for (const [revision, when] of mergedReviews)
    run("INSERT INTO reviews VALUES(?,?,?)", keeper.id, revision, when);
  for (const r of combinedRuns.values())
    run(
      "INSERT INTO runs VALUES(?,?,?,?)",
      keeper.id,
      r.native_id,
      r.status,
      r.source_at,
    );
  let noteRevision = Math.max(...ordered.map((s) => s.note_revision));
  for (const n of notes)
    run(
      "INSERT INTO note_versions VALUES(?,?,?,?,?)",
      keeper.id,
      ++noteRevision,
      n.free_note,
      n.next_note,
      n.saved_at,
    );
  if (notes.length || free || next)
    run(
      "INSERT INTO note_versions VALUES(?,?,?,?,?)",
      keeper.id,
      ++noteRevision,
      free,
      next,
      new Date().toISOString(),
    );
  const current =
    statusOwner.current_run && combinedRuns.get(statusOwner.current_run);
  const status =
    statusOwner.status === "running" && current?.status === "observed"
      ? "observed"
      : statusOwner.status;
  run(
    `UPDATE sessions SET namespace=?,folder=?,project_id=?,assignment_mode=?,assignment_revision=?,title=?,source_updated_at=?,archived=?,display_name=?,status=?,last_observed_at=?,current_run=?,current_source_at=?,result_revision=?,reviewed_revision=?,free_note=?,next_note=?,note_revision=? WHERE id=?`,
    namespace,
    (metadata || keeper).folder,
    assignment ? assignment.project_id : keeper.project_id,
    assignment ? "manual" : keeper.assignment_mode,
    Math.max(...ordered.map((s) => s.assignment_revision)) + 1,
    metadata?.title || null,
    source.source_updated_at,
    source.archived,
    keeper.display_name ||
      ordered.find((s) => s.display_name)?.display_name ||
      null,
    status,
    latest(ordered, (s) => s.last_observed_at).last_observed_at,
    statusOwner.current_run,
    statusOwner.current_source_at,
    sortedResults.length,
    reviewed,
    free,
    next,
    noteRevision,
    keeper.id,
  );
  return keeper.id;
};
