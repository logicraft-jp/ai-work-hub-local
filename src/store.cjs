"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const VERSION = 10;
const fail = (code) => {
  const error = new Error(code);
  error.code = code;
  throw error;
};
const text = (value, max = 20000) =>
  typeof value === "string" && [...value].length <= max
    ? value
    : fail("INVALID_TEXT");
const native = (value) =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(value)
    ? value
    : null;
const stamp = (value) =>
  typeof value === "string" && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString()
    : null;
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
// A more specific registration owns its scope. Only hashes are retained.
function pathExcluded(folder, projects, excludedPaths) {
  if (!excludedPaths.length) return false;
  const owner = [...projects]
    .sort((a, b) => b.path.length - a.path.length)
    .find((p) => folder === p.path || folder.startsWith(p.path + path.sep));
  const excluded = new Set(excludedPaths);
  let current = folder;
  while (true) {
    if (owner && current === owner.path) return false;
    if (excluded.has(hash(current))) return true;
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}
const completedSchema = `CREATE TABLE completed_next(id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES sessions(id),text TEXT NOT NULL,completed_at TEXT NOT NULL); CREATE INDEX completed_next_session ON completed_next(session_id);`;
const pendingSchema = `CREATE TABLE pending_next(id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES sessions(id),text TEXT NOT NULL,position INTEGER NOT NULL); CREATE INDEX pending_next_session ON pending_next(session_id,position);`;
const schema = `
CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT NOT NULL,path TEXT UNIQUE NOT NULL);
CREATE TABLE sessions(id TEXT PRIMARY KEY,provider TEXT NOT NULL CHECK(provider IN ('codex','claude')),native_id TEXT NOT NULL,namespace TEXT NOT NULL,folder TEXT NOT NULL,project_id TEXT REFERENCES projects(id),assignment_mode TEXT NOT NULL DEFAULT 'auto',assignment_revision INTEGER NOT NULL DEFAULT 0,title TEXT,source_updated_at TEXT,archived INTEGER,display_name TEXT,status TEXT NOT NULL DEFAULT 'unknown',last_observed_at TEXT,current_run TEXT,current_source_at TEXT,result_revision INTEGER NOT NULL DEFAULT 0,reviewed_revision INTEGER NOT NULL DEFAULT 0,free_note TEXT NOT NULL DEFAULT '',next_note TEXT NOT NULL DEFAULT '',note_revision INTEGER NOT NULL DEFAULT 0,UNIQUE(provider,namespace,folder,native_id));
CREATE TABLE observations(id TEXT PRIMARY KEY,provider TEXT NOT NULL,folder TEXT NOT NULL,session_id TEXT REFERENCES sessions(id),native_id TEXT,group_id TEXT,agent_id TEXT,run_id TEXT,event TEXT NOT NULL,source_at TEXT,received_at TEXT NOT NULL,resolved INTEGER NOT NULL DEFAULT 1);
CREATE TABLE runs(session_id TEXT NOT NULL REFERENCES sessions(id),native_id TEXT NOT NULL,status TEXT NOT NULL,source_at TEXT,PRIMARY KEY(session_id,native_id));
CREATE TABLE results(session_id TEXT NOT NULL REFERENCES sessions(id),revision INTEGER NOT NULL,observation_id TEXT UNIQUE NOT NULL REFERENCES observations(id),PRIMARY KEY(session_id,revision));
CREATE TABLE reviews(session_id TEXT NOT NULL REFERENCES sessions(id),revision INTEGER NOT NULL,reviewed_at TEXT NOT NULL,PRIMARY KEY(session_id,revision));
CREATE TABLE note_versions(session_id TEXT NOT NULL REFERENCES sessions(id),revision INTEGER NOT NULL,free_note TEXT NOT NULL,next_note TEXT NOT NULL,saved_at TEXT NOT NULL,PRIMARY KEY(session_id,revision));
CREATE TABLE tasks(id TEXT PRIMARY KEY,title TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('todo','doing','done')),project_id TEXT REFERENCES projects(id),session_id TEXT REFERENCES sessions(id),revision INTEGER NOT NULL DEFAULT 1);
CREATE TABLE connections(provider TEXT NOT NULL,folder TEXT NOT NULL,last_success_at TEXT,last_hook_at TEXT,error TEXT,PRIMARY KEY(provider,folder));
CREATE TABLE moves(id TEXT PRIMARY KEY,before_json TEXT NOT NULL,after_json TEXT NOT NULL,undone INTEGER NOT NULL DEFAULT 0);
CREATE TABLE mutations(id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,result_json TEXT NOT NULL);
CREATE INDEX sessions_project ON sessions(project_id);
CREATE INDEX observations_unresolved ON observations(resolved);
${completedSchema}
${pendingSchema}
PRAGMA user_version=4;`;
function openStore(directory) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  fs.chmodSync(directory, 0o700);
  const root = fs.realpathSync(directory),
    filename = path.join(root, "hub.sqlite");
  if (fs.existsSync(filename) && fs.lstatSync(filename).isSymbolicLink())
    fail("DB_SYMLINK");
  let db;
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  function connect() {
    db = new DatabaseSync(filename);
    fs.chmodSync(filename, 0o600);
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;",
    );
    const version = get("PRAGMA user_version").user_version;
    if (version > VERSION) {
      db.close();
      fail("NEWER_SCHEMA");
    }
    if (version < VERSION) {
      if (version > 0 || fs.statSync(filename).size > 4096)
        backup("before-migration");
      db.exec("BEGIN IMMEDIATE");
      try {
        if (version === 0) db.exec(schema);
        else if (version < 4) {
          if (version === 1)
            db.exec(
              "ALTER TABLE sessions ADD COLUMN source_updated_at TEXT; ALTER TABLE sessions ADD COLUMN archived INTEGER;",
            );
          if (version < 3) db.exec(completedSchema);
          db.exec(pendingSchema);
          for (const session of all("SELECT id,next_note FROM sessions")) {
            let position = 0;
            for (const line of session.next_note.split(/\r\n|\n|\r/))
              if (line.trim())
                run(
                  "INSERT INTO pending_next VALUES(?,?,?,?)",
                  randomUUID(),
                  session.id,
                  line,
                  position++,
                );
          }
          db.exec("PRAGMA user_version=4;");
        }
        if (version < 5) migrateIdentity();
        if (version < 6)
          db.exec(`ALTER TABLE sessions ADD COLUMN kind TEXT NOT NULL DEFAULT 'normal'
            CHECK(kind IN ('normal','subagent','exec'));
          ALTER TABLE sessions ADD COLUMN parent_native_id TEXT;
          UPDATE sessions SET kind='subagent' WHERE namespace IN ('codex-subagent','claude-subagent');
          UPDATE sessions SET parent_native_id=substr(native_id,1,instr(native_id,'/')-1)
            WHERE namespace='claude-subagent' AND instr(native_id,'/')>1;
          PRAGMA user_version=6;`);
        if (version < 7)
          db.exec(`ALTER TABLE sessions ADD COLUMN status_revision INTEGER NOT NULL DEFAULT 0;
          ALTER TABLE sessions ADD COLUMN read_status_revision INTEGER NOT NULL DEFAULT 0;
          PRAGMA user_version=7;`);
        if (version < 8)
          db.exec(
            "CREATE TABLE excluded_paths(path_hash TEXT PRIMARY KEY); PRAGMA user_version=8;",
          );
        if (version < 9) {
          db.exec(
            "ALTER TABLE tasks ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;",
          );
          db.exec("UPDATE tasks SET sort_order=-rowid;");
          db.exec("PRAGMA user_version=9;");
        }
        if (version < 10)
          db.exec(
            "ALTER TABLE observations ADD COLUMN notification_status TEXT; PRAGMA user_version=10;",
          );
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
  }
  function migrateIdentity() {
    db.exec(
      "ALTER TABLE sessions ADD COLUMN source_project_id TEXT REFERENCES projects(id)",
    );
    // Use saved paths, including offline volumes. Display assignments can be manual.
    const projects = all(
      "SELECT id,path FROM projects ORDER BY length(path) DESC",
    );
    const assign = db.prepare(
      "UPDATE sessions SET source_project_id=? WHERE id=?",
    );
    for (const s of all("SELECT id,folder FROM sessions")) {
      const owner = projects.find(
        (p) => s.folder === p.path || s.folder.startsWith(p.path + path.sep),
      );
      if (!owner) fail("MISSING_SOURCE_PROJECT");
      assign.run(owner.id, s.id);
    }
    const duplicates =
      all(`SELECT source_project_id,provider,native_id FROM sessions
      GROUP BY source_project_id,provider,native_id HAVING count(*)>1`);
    const merge = require("./merge-sessions.cjs");
    for (const group of duplicates) {
      merge(
        db,
        all(
          "SELECT rowid,* FROM sessions WHERE source_project_id=? AND provider=? AND native_id=? ORDER BY rowid",
          group.source_project_id,
          group.provider,
          group.native_id,
        ),
      );
    }
    db.exec(
      "CREATE UNIQUE INDEX sessions_identity ON sessions(source_project_id,provider,native_id)",
    );
    if (get("PRAGMA foreign_key_check")) fail("MIGRATION_FOREIGN_KEY");
    db.exec("PRAGMA user_version=5");
  }
  function tx(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  function backup(prefix = "backup") {
    const folder = path.join(root, "backups");
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    const destination = path.join(
      folder,
      `${prefix}-${Date.now()}-${randomUUID()}.sqlite`,
    );
    db.exec(`VACUUM INTO '${destination.replaceAll("'", "''")}'`);
    fs.chmodSync(destination, 0o600);
    return { path: destination };
  }
  function folderFor(input) {
    let real;
    try {
      real = fs.realpathSync(text(input, 4096));
    } catch {
      fail("FOLDER_UNAVAILABLE");
    }
    const projects = all("SELECT * FROM projects ORDER BY length(path) DESC");
    if (pathExcluded(real, projects, excludedPaths()))
      fail("OUTSIDE_SELECTED_FOLDERS");
    const project = projects.find(
      (p) => real === p.path || real.startsWith(p.path + path.sep),
    );
    if (!project) fail("OUTSIDE_SELECTED_FOLDERS");
    return { real, project };
  }
  function session(id) {
    const row = get("SELECT * FROM sessions WHERE id=?", id);
    if (!row) fail("SESSION_NOT_FOUND");
    return row;
  }
  function ensureSession(
    provider,
    namespace,
    folder,
    id,
    projectId,
    existingOnly = false,
  ) {
    const found = get(
      "SELECT * FROM sessions WHERE source_project_id=? AND provider=? AND native_id=?",
      projectId,
      provider,
      id,
    );
    if (found) {
      // Codex inventory lists child threads as ordinary threads. Keep their
      // stricter resume policy regardless of which source arrived first.
      if (namespace === "codex-subagent" && found.namespace !== namespace) {
        run("UPDATE sessions SET namespace=? WHERE id=?", namespace, found.id);
        found.namespace = namespace;
      }
      return { row: found, created: false };
    }
    if (existingOnly) return { row: null, created: false };
    const sid = randomUUID();
    run(
      "INSERT INTO sessions(id,provider,namespace,folder,native_id,project_id,source_project_id) VALUES(?,?,?,?,?,?,?)",
      sid,
      provider,
      namespace,
      folder,
      id,
      projectId,
      projectId,
    );
    return { row: session(sid), created: true };
  }
  // A parent can arrive after its children. Resolve the native ID in the
  // same collection scope at read time, independent of display assignment.
  function applySource(s, item) {
    const isChild =
      s.namespace.endsWith("-subagent") || item.kind === "subagent";
    const kind = isChild ? "subagent" : item.kind;
    if (!kind) return;
    if (!["normal", "subagent", "exec"].includes(kind))
      fail("INVALID_SOURCE_KIND");
    const parent =
      isChild && native(item.parentId) && item.parentId !== s.native_id
        ? item.parentId
        : s.parent_native_id;
    if (s.kind === kind && s.parent_native_id === parent) return;
    run(
      "UPDATE sessions SET kind=?,parent_native_id=?,namespace=? WHERE id=?",
      kind,
      parent,
      isChild ? s.provider + "-subagent" : s.namespace,
      s.id,
    );
  }
  function excludedPaths() {
    return all("SELECT path_hash FROM excluded_paths").map((r) => r.path_hash);
  }
  function snapshot() {
    const pending = new Map();
    for (const item of all(
      "SELECT id,session_id,text FROM pending_next ORDER BY position,rowid",
    )) {
      if (!pending.has(item.session_id)) pending.set(item.session_id, []);
      pending.get(item.session_id).push({ id: item.id, text: item.text });
    }
    return {
      projects: all("SELECT * FROM projects ORDER BY name"),
      excludedPaths: excludedPaths(),
      sessions: all(
        `SELECT s.*,p.id AS parent_session_id FROM sessions s
         LEFT JOIN sessions p ON p.source_project_id=s.source_project_id AND p.provider=s.provider
           AND p.native_id=s.parent_native_id AND p.id<>s.id
         ORDER BY s.last_observed_at IS NULL,COALESCE(s.last_observed_at,s.source_updated_at) DESC,s.id`,
      ).map((s) => ({
        id: s.id,
        provider: s.provider,
        nativeId: s.native_id,
        namespace: s.namespace,
        kind: s.kind,
        parentSessionId: s.parent_session_id,
        projectId: s.project_id,
        sourceProjectId: s.source_project_id,
        folder: s.folder,
        title: s.title,
        sourceUpdatedAt: s.source_updated_at,
        archived: s.archived === null ? null : !!s.archived,
        displayName: s.display_name,
        status: s.status,
        lastObservedAt: s.last_observed_at,
        statusRevision: s.status_revision,
        unread: s.status_revision > s.read_status_revision,
        resultRevision: s.result_revision,
        reviewedRevision: s.reviewed_revision,
        assignmentRevision: s.assignment_revision,
        assignmentMode: s.assignment_mode,
        nextItems: pending.get(s.id) || [],
        notes: { free: s.free_note, next: s.next_note },
        noteRevision: s.note_revision,
        // Keep earlier results unreviewed while the current turn is running.
        attention:
          s.status !== "running" && s.result_revision > s.reviewed_revision,
      })),
      completedNext: all(
        "SELECT id,session_id AS sessionId,text,completed_at AS completedAt FROM completed_next ORDER BY completed_at DESC,rowid DESC",
      ),
      tasks: all(
        "SELECT id,title,status,project_id AS projectId,session_id AS sessionId,revision FROM tasks ORDER BY sort_order,rowid DESC",
      ),
      connections: all(
        "SELECT provider,folder AS path,last_success_at AS lastSuccessAt,last_hook_at AS lastHookAt,error FROM connections",
      ),
      unresolved: get("SELECT count(*) AS n FROM observations WHERE resolved=0")
        .n,
      schemaVersion: VERSION,
    };
  }
  // A session shutdown may skip Stop. Close the run without inventing a
  // response, review item or unread revision. Reuse the same rules on restore.
  function endParentRun(s, end) {
    if (
      !["codex", "claude"].includes(s.namespace) ||
      s.kind === "subagent" ||
      s.status !== "running" ||
      (end.run_id && end.run_id !== s.current_run) ||
      (end.source_at &&
        s.current_source_at &&
        end.source_at < s.current_source_at)
    )
      return;
    const submit = get(
      `SELECT received_at FROM observations WHERE session_id=? AND
       event='UserPromptSubmit' AND run_id IS ? ORDER BY rowid DESC LIMIT 1`,
      s.id,
      s.current_run,
    );
    if (!submit || end.received_at < submit.received_at) return;
    run("UPDATE sessions SET status='unknown' WHERE id=?", s.id);
    run(
      "UPDATE runs SET status='observed' WHERE session_id=? AND native_id=?",
      s.id,
      s.current_run,
    );
  }
  function repairParentEnds() {
    const candidates = all(
      `SELECT s.id,s.namespace,s.kind,s.status,s.current_run,s.current_source_at,
              o.run_id,o.source_at,o.received_at
       FROM sessions s JOIN observations o ON o.rowid=(
         SELECT rowid FROM observations WHERE session_id=s.id
         AND event IN ('UserPromptSubmit','SessionEnd','SessionStart','Stop','BackgroundPending')
         ORDER BY rowid DESC LIMIT 1)
       WHERE s.namespace IN ('codex','claude') AND s.status='running' AND o.event='SessionEnd'`,
    );
    if (candidates.length)
      tx(() => {
        for (const row of candidates) endParentRun(row, row);
      });
  }
  function recordNotification(s, oid, event, sourceAt, runId) {
    if (sourceAt && s.current_source_at && sourceAt < s.current_source_at)
      return;
    if (
      runId &&
      s.current_run &&
      runId !== s.current_run &&
      event !== "UserPromptSubmit"
    )
      return;
    if (event === "SessionEnd") {
      if (!["running", "waiting", "observed"].includes(s.status)) return;
      const previous = get(
        "SELECT notification_status AS status FROM observations WHERE session_id=? AND notification_status IS NOT NULL ORDER BY rowid DESC LIMIT 1",
        s.id,
      );
      if (previous?.status === "ended") return;
    }
    const current = session(s.id);
    const status = event === "SessionEnd" ? "ended" : current.status;
    if (
      event !== "SessionEnd" &&
      (status === s.status ||
        !["running", "waiting", "observed"].includes(status))
    )
      return;
    if (
      ![
        "UserPromptSubmit",
        "PermissionRequest",
        "Stop",
        "SubagentStop",
        "BackgroundPending",
        "SessionEnd",
      ].includes(event)
    )
      return;
    run(
      "UPDATE observations SET notification_status=? WHERE id=?",
      status,
      oid,
    );
  }
  function ingest(provider, raw) {
    if (
      !["codex", "claude"].includes(provider) ||
      !raw ||
      typeof raw !== "object" ||
      Array.isArray(raw)
    )
      fail("INVALID_HOOK");
    const hook = raw.hook_event_name;
    if (
      ![
        "SessionStart",
        "UserPromptSubmit",
        "Stop",
        "SessionEnd",
        "SubagentStart",
        "SubagentStop",
        "PermissionRequest",
        "Notification",
      ].includes(hook)
    )
      fail("UNSUPPORTED_EVENT");
    const { real: folder, project } = folderFor(raw.cwd);
    const group = native(raw.session_id),
      agent = native(raw.agent_id),
      runId = native(raw.turn_id);
    const child = hook.startsWith("Subagent") || !!agent;
    // A Claude Stop can pause the parent until a background task wakes it.
    // Keep only the boundary type, never task descriptions or commands.
    const pending =
      provider === "claude" &&
      hook === "Stop" &&
      !child &&
      Array.isArray(raw.background_tasks) &&
      raw.background_tasks.some(
        (task) =>
          typeof task?.status === "string" &&
          task.status &&
          ![
            "completed",
            "failed",
            "killed",
            "cancelled",
            "canceled",
            "stopped",
          ].includes(task.status),
      );
    const event = pending ? "BackgroundPending" : hook;
    const namespace = child ? `${provider}-subagent` : provider;
    // Codex group identity cannot establish the individual child conversation.
    const id = child
      ? provider === "claude" && group && agent
        ? `${group}/${agent}`
        : native(raw.thread_id)
      : native(raw.thread_id) || group;
    const sourceAt = stamp(raw.timestamp || raw.occurred_at),
      receivedAt = stamp(raw.observed_at) || new Date().toISOString();
    const safe = { provider, folder, id, group, agent, runId, event, sourceAt };
    // Claude omits both turn and source time. Use the preceding boundary
    // to distinguish a new submit/stop pair from a consecutive redelivery.
    let oid = native(raw.observation_id);
    if (
      !oid &&
      provider === "claude" &&
      !runId &&
      !sourceAt &&
      id &&
      ["UserPromptSubmit", "Stop", "BackgroundPending", "SessionEnd"].includes(
        event,
      )
    ) {
      const prior = get(
        // A new submit may follow an interrupted turn. A repeated Stop
        // after shutdown must still match the last completed Stop.
        `SELECT o.id,o.event FROM observations o JOIN sessions s ON s.id=o.session_id
         WHERE s.provider=? AND s.source_project_id=? AND s.native_id=?
         AND (o.event IN ('UserPromptSubmit','Stop','BackgroundPending') OR o.event=?)
         ORDER BY o.rowid DESC LIMIT 1`,
        provider,
        project.id,
        id,
        event === "Stop" ? null : "SessionEnd",
      );
      // A delayed intermediate Stop must not reopen a completed turn.
      if (pending && ["Stop", "SessionEnd"].includes(prior?.event))
        return { status: "duplicate", observationId: prior.id };
      oid =
        prior?.event === event ? prior.id : hash({ ...safe, after: prior?.id });
    }
    // Untimed SessionEnd hooks otherwise hash identically across turns.
    if (
      !oid &&
      namespace === "codex" &&
      id &&
      event === "SessionEnd" &&
      !runId &&
      !sourceAt
    ) {
      const current = get(
        "SELECT current_run FROM sessions WHERE namespace=? AND source_project_id=? AND native_id=?",
        namespace,
        project.id,
        id,
      );
      if (current?.current_run)
        oid = hash({ ...safe, after: current.current_run });
    }
    oid ||= hash(safe);
    return tx(() => {
      if (folderFor(raw.cwd).project.id !== project.id)
        fail("OUTSIDE_SELECTED_FOLDERS");
      if (get("SELECT id FROM observations WHERE id=?", oid))
        return { status: "duplicate", observationId: oid };
      const s = id
        ? ensureSession(provider, namespace, folder, id, project.id).row
        : null;
      if (s && child)
        applySource(s, {
          kind: "subagent",
          parentId: provider === "claude" && agent ? group : null,
        });
      run(
        "INSERT INTO observations(id,provider,folder,session_id,native_id,group_id,agent_id,run_id,event,source_at,received_at,resolved) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        oid,
        provider,
        folder,
        s?.id || null,
        id,
        group,
        agent,
        runId,
        event,
        sourceAt,
        receivedAt,
        s ? 1 : 0,
      );
      run(
        "INSERT INTO connections(provider,folder,last_hook_at) VALUES(?,?,?) ON CONFLICT(provider,folder) DO UPDATE SET last_hook_at=excluded.last_hook_at",
        provider,
        project.path,
        receivedAt,
      );
      if (!s) return { status: "unresolved", observationId: oid };
      run(
        "UPDATE sessions SET last_observed_at=? WHERE id=?",
        receivedAt,
        s.id,
      );
      if (!child && event === "SessionEnd") {
        endParentRun(s, {
          run_id: runId,
          source_at: sourceAt,
          received_at: receivedAt,
        });
        recordNotification(s, oid, event, sourceAt, runId);
        return { status: "accepted", observationId: oid, sessionId: s.id };
      }
      const submitted = event === "UserPromptSubmit";
      const stopped = event === "Stop" || event === "SubagentStop";
      const previousRun =
        runId &&
        get(
          "SELECT status FROM runs WHERE session_id=? AND native_id=?",
          s.id,
          runId,
        );
      if (runId && (submitted || stopped)) {
        run(
          "INSERT INTO runs(session_id,native_id,status,source_at) VALUES(?,?,?,?) ON CONFLICT(session_id,native_id) DO UPDATE SET status=CASE WHEN runs.status='observed' THEN runs.status ELSE excluded.status END,source_at=COALESCE(excluded.source_at,runs.source_at)",
          s.id,
          runId,
          stopped ? "observed" : "running",
          sourceAt,
        );
      }
      const notOlder =
        !s.current_source_at || (sourceAt && sourceAt >= s.current_source_at);
      if (pending) {
        if (
          s.status !== "waiting" &&
          (!s.current_run || s.current_run === runId) &&
          previousRun?.status !== "observed" &&
          (!sourceAt || notOlder) &&
          (s.status !== "observed" ||
            runId ||
            (sourceAt &&
              (!s.current_source_at || sourceAt > s.current_source_at)))
        )
          run(
            "UPDATE sessions SET status='running',current_source_at=COALESCE(?,current_source_at) WHERE id=?",
            sourceAt,
            s.id,
          );
      } else if (
        submitted &&
        (!s.current_run ||
          (sourceAt && notOlder) ||
          s.current_run === runId ||
          (!sourceAt && !previousRun))
      ) {
        const known =
          runId &&
          get(
            "SELECT status FROM runs WHERE session_id=? AND native_id=?",
            s.id,
            runId,
          );
        run(
          "UPDATE sessions SET status=?,current_run=?,current_source_at=? WHERE id=?",
          known?.status || "running",
          runId,
          sourceAt,
          s.id,
        );
      } else if (
        stopped &&
        !(provider === "claude" && !runId && sourceAt && !notOlder) &&
        (!s.current_run || (runId && s.current_run === runId))
      ) {
        run(
          "UPDATE sessions SET status=?,current_source_at=COALESCE(?,current_source_at) WHERE id=?",
          "observed",
          sourceAt,
          s.id,
        );
      } else if (event === "PermissionRequest")
        run("UPDATE sessions SET status=? WHERE id=?", "waiting", s.id);
      run(
        "UPDATE sessions SET status_revision=status_revision+1 WHERE id=? AND status<>?",
        s.id,
        s.status,
      );
      if (stopped) {
        const revision = s.result_revision + 1;
        run("UPDATE sessions SET result_revision=? WHERE id=?", revision, s.id);
        run(
          "INSERT INTO results(session_id,revision,observation_id) VALUES(?,?,?)",
          s.id,
          revision,
          oid,
        );
      }
      recordNotification(s, oid, event, sourceAt, runId);
      return { status: "accepted", observationId: oid, sessionId: s.id };
    });
  }
  function action(op, args = {}) {
    if (op === "backup") return backup();
    if (op === "restore") {
      const source = fs.realpathSync(text(args.path, 4096));
      if (!source.startsWith(path.join(root, "backups") + path.sep))
        fail("INVALID_BACKUP");
      const probe = new DatabaseSync(source, { readOnly: true });
      try {
        if (
          probe.prepare("PRAGMA integrity_check").get().integrity_check !==
            "ok" ||
          ![1, 2, 3, 4, 5, 6, 7, 8, 9, VERSION].includes(
            probe.prepare("PRAGMA user_version").get().user_version,
          )
        )
          fail("INVALID_BACKUP");
        for (const table of [
          "projects",
          "sessions",
          "observations",
          "runs",
          "results",
          "reviews",
          "note_versions",
          "tasks",
          "connections",
          "moves",
          "mutations",
        ])
          probe.prepare(`SELECT * FROM ${table} LIMIT 0`).all();
        if (probe.prepare("PRAGMA user_version").get().user_version >= 10)
          probe
            .prepare("SELECT notification_status FROM observations LIMIT 0")
            .all();
        if (probe.prepare("PRAGMA user_version").get().user_version >= 9)
          probe.prepare("SELECT sort_order FROM tasks LIMIT 0").all();
        if (probe.prepare("PRAGMA user_version").get().user_version >= 8)
          probe.prepare("SELECT path_hash FROM excluded_paths LIMIT 0").all();
        if (probe.prepare("PRAGMA user_version").get().user_version >= 7)
          probe
            .prepare(
              "SELECT status_revision,read_status_revision FROM sessions LIMIT 0",
            )
            .all();
        if (probe.prepare("PRAGMA user_version").get().user_version >= 6)
          probe
            .prepare("SELECT kind,parent_native_id FROM sessions LIMIT 0")
            .all();
        if (probe.prepare("PRAGMA user_version").get().user_version >= 3)
          probe
            .prepare(
              "SELECT id,session_id,text,completed_at FROM completed_next LIMIT 0",
            )
            .all();
        if (probe.prepare("PRAGMA user_version").get().user_version >= 4)
          probe
            .prepare(
              "SELECT id,session_id,text,position FROM pending_next LIMIT 0",
            )
            .all();
      } finally {
        probe.close();
      }
      const previous = backup("before-restore");
      const staged = filename + ".restore-" + randomUUID();
      fs.copyFileSync(source, staged);
      fs.chmodSync(staged, 0o600);
      const handle = fs.openSync(staged, "r");
      try {
        fs.fsyncSync(handle);
      } finally {
        fs.closeSync(handle);
      }
      db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      db.close();
      for (const suffix of ["-wal", "-shm"]) {
        try {
          fs.unlinkSync(filename + suffix);
        } catch {}
      }
      fs.renameSync(staged, filename);
      try {
        connect();
        repairParentEnds();
      } catch (error) {
        fs.copyFileSync(previous.path, filename);
        connect();
        throw error;
      }
      return { restored: true, previous: previous.path };
    }
    return tx(() => {
      const fingerprint = hash({ op, args });
      if (args.mutationId) {
        text(args.mutationId, 200);
        const previous = get(
          "SELECT * FROM mutations WHERE id=?",
          args.mutationId,
        );
        if (previous) {
          if (previous.fingerprint !== fingerprint)
            fail("IDEMPOTENCY_CONFLICT");
          return JSON.parse(previous.result_json);
        }
      }
      const result = mutate(op, args);
      if (args.mutationId)
        run(
          "INSERT INTO mutations VALUES(?,?,?)",
          args.mutationId,
          fingerprint,
          JSON.stringify(result),
        );
      return result;
    });
  }
  function unlinkProject(a) {
    if (typeof a.id !== "string" || !a.id || a.id.length > 200)
      fail("PROJECT_NOT_FOUND");
    const project = get("SELECT * FROM projects WHERE id=?", a.id);
    if (!project) fail("PROJECT_NOT_FOUND");
    const projects = all("SELECT * FROM projects ORDER BY length(path) DESC");
    const owned = (folder) =>
      projects.find(
        (p) => folder === p.path || folder.startsWith(p.path + path.sep),
      )?.id === project.id;
    const sessions = all(
      "SELECT id FROM sessions WHERE source_project_id=?",
      project.id,
    );
    const ids = new Set(sessions.map((s) => s.id));
    const taskIds = all("SELECT id,project_id,session_id FROM tasks")
      .filter((t) => t.project_id === project.id || ids.has(t.session_id))
      .map((t) => t.id);
    const references = new Set([project.id, ...ids, ...taskIds]);
    for (const item of all(
      `SELECT id FROM pending_next WHERE session_id IN (SELECT id FROM sessions WHERE source_project_id=?)
       UNION ALL SELECT id FROM completed_next WHERE session_id IN (SELECT id FROM sessions WHERE source_project_id=?)`,
      project.id,
      project.id,
    ))
      references.add(item.id);
    const relates = (value) =>
      typeof value === "string"
        ? references.has(value) || owned(value)
        : value &&
          typeof value === "object" &&
          Object.values(value).some(relates);
    for (const row of all("SELECT * FROM moves"))
      if (
        relates(JSON.parse(row.before_json)) ||
        relates(JSON.parse(row.after_json))
      ) {
        references.add(row.id);
        run("DELETE FROM moves WHERE id=?", row.id);
      }
    for (const row of all("SELECT id,result_json FROM mutations"))
      if (relates(JSON.parse(row.result_json)))
        run("DELETE FROM mutations WHERE id=?", row.id);
    // Keep deletion sets in temporary tables so each child table is scanned once.
    run(
      "CREATE TEMP TABLE unlink_sessions AS SELECT id FROM sessions WHERE source_project_id=?",
      project.id,
    );
    db.exec("CREATE UNIQUE INDEX unlink_sessions_id ON unlink_sessions(id)");
    run(
      `CREATE TEMP TABLE unlink_observations AS SELECT o.id FROM observations o
      WHERE o.session_id IN (SELECT id FROM unlink_sessions) OR
      (SELECT p.id FROM projects p WHERE o.folder=p.path OR substr(o.folder,1,length(p.path)+1)=p.path||'/' ORDER BY length(p.path) DESC LIMIT 1)=?`,
      project.id,
    );
    db.exec(
      "CREATE UNIQUE INDEX unlink_observations_id ON unlink_observations(id)",
    );
    run(
      "DELETE FROM tasks WHERE project_id=? OR session_id IN (SELECT id FROM unlink_sessions)",
      project.id,
    );
    run(
      "DELETE FROM results WHERE observation_id IN (SELECT id FROM unlink_observations)",
    );
    for (const table of [
      "results",
      "reviews",
      "runs",
      "note_versions",
      "pending_next",
      "completed_next",
    ])
      run(
        `DELETE FROM ${table} WHERE session_id IN (SELECT id FROM unlink_sessions)`,
      );
    run(
      "DELETE FROM observations WHERE id IN (SELECT id FROM unlink_observations)",
    );
    run(
      "UPDATE sessions SET project_id=source_project_id,assignment_mode='auto',assignment_revision=assignment_revision+1 WHERE project_id=? AND source_project_id<>?",
      project.id,
      project.id,
    );
    run("DELETE FROM sessions WHERE id IN (SELECT id FROM unlink_sessions)");
    run(
      `DELETE FROM connections WHERE
      (SELECT p.id FROM projects p WHERE connections.folder=p.path OR substr(connections.folder,1,length(p.path)+1)=p.path||'/' ORDER BY length(p.path) DESC LIMIT 1)=?`,
      project.id,
    );
    run("INSERT OR IGNORE INTO excluded_paths VALUES(?)", hash(project.path));
    run("DELETE FROM projects WHERE id=?", project.id);
    return { unlinked: true };
  }
  function mutate(op, a) {
    if (op === "unlinkProject") return unlinkProject(a);
    const metadataOnly = op === "refreshMetadata";
    if (op === "importProjects" || op === "backfill" || metadataOnly) {
      const backfill = op !== "importProjects";
      const object = (v) => v && typeof v === "object" && !Array.isArray(v);
      const keys = (v, names) =>
        object(v) && Object.keys(v).every((k) => names.includes(k));
      const canonical = (input) => {
        text(input, 4096);
        if (
          !path.isAbsolute(input) ||
          path.resolve(input) !== input ||
          input === path.parse(input).root
        )
          fail("INVALID_IMPORT_PATH");
        try {
          if (
            fs.realpathSync(input) !== input ||
            !fs.statSync(input).isDirectory()
          )
            fail("INVALID_IMPORT_PATH");
        } catch {
          fail("INVALID_IMPORT_PATH");
        }
        return input;
      };
      const contains = (base, folder) =>
        base === folder || folder.startsWith(base + path.sep);
      if (!Array.isArray(a.groups) || (!backfill && !a.groups.length))
        fail("INVALID_IMPORT");
      const existing = all("SELECT * FROM projects");
      const groups = a.groups.map((group) => {
        if (
          !keys(
            group,
            backfill ? ["id", "path", "items"] : ["path", "items"],
          ) ||
          !Array.isArray(group.items)
        )
          fail("INVALID_IMPORT");
        const folder = canonical(group.path);
        if (backfill) {
          if (!existing.some((p) => p.id === group.id && p.path === folder))
            fail("IMPORT_PROJECT_NOT_FOUND");
        } else if (existing.some((p) => contains(p.path, folder)))
          fail("IMPORT_ALREADY_REGISTERED");
        return { id: group.id, path: folder, items: group.items };
      });
      if (new Set(groups.map((g) => g.path)).size !== groups.length)
        fail("INVALID_IMPORT");
      const destinations = [
        ...groups,
        ...existing.filter(
          (p) => !backfill || !groups.some((g) => g.id === p.id),
        ),
      ].sort((x, y) => y.path.length - x.path.length);
      const exclusions = excludedPaths();
      const rows = [],
        identities = new Map();
      for (const group of groups) {
        for (const item of group.items) {
          if (
            !keys(item, [
              "provider",
              "id",
              "path",
              "updatedAt",
              "archived",
              "title",
              "kind",
              "parentId",
            ]) ||
            !["codex", "claude"].includes(item.provider) ||
            (item.kind !== undefined &&
              (item.provider !== "codex" ||
                !["normal", "subagent", "exec"].includes(item.kind))) ||
            (item.parentId !== undefined &&
              (item.kind !== "subagent" || !native(item.parentId))) ||
            !native(item.id)
          )
            fail("INVALID_IMPORT_ITEM");
          const folder = canonical(item.path);
          if (
            pathExcluded(folder, destinations, exclusions) ||
            destinations.find((p) => contains(p.path, folder)) !== group
          )
            fail("IMPORT_OUTSIDE_PROJECT");
          let updatedAt = null;
          if (item.updatedAt !== undefined && item.updatedAt !== null) {
            if (
              typeof item.updatedAt !== "number" ||
              !Number.isFinite(item.updatedAt) ||
              item.updatedAt < 0
            )
              fail("INVALID_IMPORT_ITEM");
            const date = new Date(item.updatedAt);
            if (!Number.isFinite(date.getTime())) fail("INVALID_IMPORT_ITEM");
            updatedAt = date.toISOString();
          }
          if (
            item.archived !== undefined &&
            item.archived !== null &&
            typeof item.archived !== "boolean"
          )
            fail("INVALID_IMPORT_ITEM");
          const title =
            item.title === undefined
              ? null
              : text(item.title, 1000).trim() || null;
          const row = {
            provider: item.provider,
            id: item.id,
            path: folder,
            updatedAt,
            archived: item.archived == null ? null : item.archived ? 1 : 0,
            title,
            kind: item.kind,
            parentId: item.parentId,
            group,
          };
          const identity = JSON.stringify([row.provider, row.path, row.id]),
            previous = identities.get(identity);
          if (previous) {
            if (
              previous.updatedAt !== row.updatedAt ||
              previous.archived !== row.archived ||
              previous.kind !== row.kind ||
              previous.parentId !== row.parentId ||
              previous.title !== row.title
            )
              fail("INVALID_IMPORT_DUPLICATE");
            continue;
          }
          identities.set(identity, row);
          rows.push(row);
        }
      }
      const projects = new Map();
      for (const group of groups) {
        canonical(group.path);
        if (backfill) {
          projects.set(
            group.path,
            existing.find((p) => p.id === group.id),
          );
          continue;
        }
        const base = path.basename(group.path);
        const name = get("SELECT id FROM projects WHERE name=?", base)
          ? path.basename(path.dirname(group.path)) + "/" + base
          : base;
        projects.set(group.path, mutate("folder", { path: group.path, name }));
      }
      let imported = 0;
      const counts = { codex: 0, claude: 0 };
      for (const row of rows) {
        canonical(row.path);
        const { row: s, created } = ensureSession(
          row.provider,
          row.provider,
          row.path,
          row.id,
          projects.get(row.group.path).id,
          metadataOnly,
        );
        if (!s) continue;
        applySource(s, row);
        if (!created) {
          if (
            metadataOnly &&
            !s.source_updated_at &&
            !s.last_observed_at &&
            row.updatedAt
          )
            run(
              "UPDATE sessions SET source_updated_at=? WHERE id=?",
              row.updatedAt,
              s.id,
            );
          // A saved Codex thread can still be unnamed. Keep evidence of
          // the history match even when a hook created the row first.
          if (
            row.provider === "codex" &&
            s.last_observed_at &&
            !s.title &&
            !row.title &&
            !s.source_updated_at &&
            s.archived === null
          )
            run(
              "UPDATE sessions SET archived=?,source_updated_at=? WHERE id=?",
              row.archived,
              row.updatedAt,
              s.id,
            );
          if (!s.title && row.title)
            run(
              "UPDATE sessions SET title=?,folder=? WHERE id=?",
              row.title,
              row.path,
              s.id,
            );
          continue;
        }
        run(
          "UPDATE sessions SET title=?,source_updated_at=?,archived=? WHERE id=?",
          row.title,
          row.updatedAt,
          row.archived,
          s.id,
        );
        imported++;
        counts[row.provider]++;
      }
      return backfill
        ? { imported, ...counts }
        : { registered: groups.length, imported };
    }
    if (op === "folders") {
      if (!Array.isArray(a.paths)) fail("INVALID_FOLDERS");
      return [
        ...new Set(a.paths.map((p) => fs.realpathSync(text(p, 4096)))),
      ].map((p) => {
        if (p === "/") fail("INVALID_FOLDERS");
        const base = path.basename(p);
        const name = get("SELECT id FROM projects WHERE name=?", base)
          ? path.basename(path.dirname(p)) + "/" + base
          : base;
        return mutate("folder", { path: p, name });
      });
    }
    if (op === "folder") {
      const real = fs.realpathSync(text(a.path, 4096));
      if (!fs.statSync(real).isDirectory()) fail("NOT_DIRECTORY");
      run("DELETE FROM excluded_paths WHERE path_hash=?", hash(real));
      const existing = get("SELECT * FROM projects WHERE path=?", real);
      if (existing) return existing;
      const id = randomUUID(),
        name = text(a.name || path.basename(real), 200);
      if (!name.trim()) fail("EMPTY_NAME");
      run("INSERT INTO projects VALUES(?,?,?)", id, name, real);
      // A newly registered nested root takes ownership only of paths that
      // were previously under a less specific registration.
      run(
        `UPDATE sessions SET source_project_id=?
        WHERE (folder=? OR substr(folder,1,length(?))=?)
        AND source_project_id IN (SELECT id FROM projects WHERE length(path)<length(?))`,
        id,
        real,
        real + path.sep,
        real + path.sep,
        real,
      );
      return { id, name, path: real };
    }
    if (op === "inventory") {
      if (!["codex", "claude"].includes(a.provider)) fail("INVALID_PROVIDER");
      const { project } = folderFor(a.path),
        now = new Date().toISOString();
      if (a.error) {
        run(
          "INSERT INTO connections(provider,folder,error) VALUES(?,?,?) ON CONFLICT(provider,folder) DO UPDATE SET error=excluded.error",
          a.provider,
          project.path,
          "一覧の照合に失敗しました",
        );
        return { ok: false };
      }
      if (!Array.isArray(a.items)) fail("INVALID_INVENTORY");
      for (const item of a.items) {
        let id = native(item.id),
          namespace = a.provider;
        if (
          a.provider === "claude" &&
          typeof item.id === "string" &&
          item.parentId
        ) {
          try {
            const parts = JSON.parse(item.id);
            if (
              Array.isArray(parts) &&
              parts.length === 2 &&
              native(parts[0]) &&
              native(parts[1]) &&
              parts[0] === item.parentId
            ) {
              id = parts.join("/");
              namespace = "claude-subagent";
            }
          } catch {}
        }
        if (!id) continue;
        const location = folderFor(item.path || a.path);
        if (location.project.id !== project.id)
          fail("INVENTORY_OUTSIDE_PROJECT");
        const { row: s } = ensureSession(
          a.provider,
          namespace,
          location.real,
          id,
          project.id,
        );
        applySource(s, item);
        if (typeof item.title === "string" && item.title.trim())
          run(
            "UPDATE sessions SET title=?,folder=? WHERE id=?",
            text(item.title, 1000),
            location.real,
            s.id,
          );
        const updatedAt =
          typeof item.updatedAt === "number" && Number.isFinite(item.updatedAt)
            ? stamp(new Date(item.updatedAt).toISOString())
            : stamp(item.updatedAt);
        if (updatedAt)
          run(
            "UPDATE sessions SET source_updated_at=? WHERE id=?",
            updatedAt,
            s.id,
          );
        if (typeof item.archived === "boolean")
          run(
            "UPDATE sessions SET archived=? WHERE id=?",
            item.archived ? 1 : 0,
            s.id,
          );
      }
      run(
        "INSERT INTO connections(provider,folder,last_success_at,error) VALUES(?,?,?,NULL) ON CONFLICT(provider,folder) DO UPDATE SET last_success_at=excluded.last_success_at,error=NULL",
        a.provider,
        project.path,
        now,
      );
      return { ok: true, count: a.items.length };
    }
    if (op === "renameSession") {
      session(a.id);
      run(
        "UPDATE sessions SET display_name=? WHERE id=?",
        text(a.displayName, 1000).trim() || null,
        a.id,
      );
      return { ok: true };
    }
    if (
      [
        "note",
        "addNext",
        "editNext",
        "deleteNext",
        "completeNext",
        "reopenNext",
      ].includes(op)
    ) {
      const s = session(a.id);
      if (s.note_revision !== a.expectedRevision) fail("NOTE_CONFLICT");
      let free = s.free_note,
        next = s.next_note,
        itemId;
      const now = new Date().toISOString();
      const nextPosition = () =>
        get(
          "SELECT COALESCE(MAX(position),-1)+1 AS n FROM pending_next WHERE session_id=?",
          s.id,
        ).n;
      const content = () => {
        const value = text(a.text);
        if (!value.trim()) fail("EMPTY_NEXT_ITEM");
        return value;
      };
      if (op === "note") {
        if (Object.hasOwn(a, "next")) fail("NEXT_ITEMS_REQUIRED");
        free = text(a.free, Math.max(20000, [...s.free_note].length));
      } else if (op === "addNext") {
        itemId = randomUUID();
        run(
          "INSERT INTO pending_next VALUES(?,?,?,?)",
          itemId,
          s.id,
          content(),
          nextPosition(),
        );
      } else if (op === "reopenNext") {
        const item = get(
          "SELECT * FROM completed_next WHERE id=? AND session_id=?",
          text(a.itemId, 200),
          s.id,
        );
        if (!item) fail("NEXT_ITEM_NOT_FOUND");
        itemId = item.id;
        run(
          "INSERT INTO pending_next VALUES(?,?,?,?)",
          item.id,
          s.id,
          item.text,
          nextPosition(),
        );
        run(
          "DELETE FROM completed_next WHERE id=? AND session_id=?",
          item.id,
          s.id,
        );
      } else {
        const item = get(
          "SELECT * FROM pending_next WHERE id=? AND session_id=?",
          text(a.itemId, 200),
          s.id,
        );
        if (!item) fail("NEXT_ITEM_NOT_FOUND");
        itemId = item.id;
        if (op === "editNext")
          run(
            "UPDATE pending_next SET text=? WHERE id=? AND session_id=?",
            content(),
            item.id,
            s.id,
          );
        else {
          if (op === "completeNext")
            run(
              "INSERT INTO completed_next VALUES(?,?,?,?)",
              item.id,
              s.id,
              item.text,
              now,
            );
          run(
            "DELETE FROM pending_next WHERE id=? AND session_id=?",
            item.id,
            s.id,
          );
        }
      }
      if (op !== "note")
        next = all(
          "SELECT text FROM pending_next WHERE session_id=? ORDER BY position,rowid",
          s.id,
        )
          .map((item) => item.text)
          .join("\n");
      const revision = s.note_revision + 1;
      run(
        "UPDATE sessions SET free_note=?,next_note=?,note_revision=? WHERE id=?",
        free,
        next,
        revision,
        s.id,
      );
      run(
        "INSERT INTO note_versions VALUES(?,?,?,?,?)",
        s.id,
        revision,
        free,
        next,
        now,
      );
      return itemId ? { revision, itemId } : { revision };
    }
    if (op === "markUnread") {
      const s = session(a.id);
      const revision =
        s.status_revision > s.read_status_revision
          ? s.status_revision
          : s.status_revision + 1;
      run("UPDATE sessions SET status_revision=? WHERE id=?", revision, s.id);
      return { revision };
    }
    if (op === "markRead") {
      const s = session(a.id);
      const revision = a.statusRevision;
      if (
        !Number.isSafeInteger(revision) ||
        revision < 0 ||
        revision > s.status_revision
      )
        fail("INVALID_REVISION");
      run(
        "UPDATE sessions SET read_status_revision=MAX(read_status_revision,?) WHERE id=?",
        revision,
        s.id,
      );
      return { revision };
    }
    if (op === "review") {
      const s = session(a.id);
      const revision = a.resultRevision;
      if (
        !Number.isInteger(revision) ||
        revision < 0 ||
        revision > s.result_revision
      )
        fail("INVALID_REVISION");
      run(
        "INSERT OR IGNORE INTO reviews VALUES(?,?,?)",
        s.id,
        revision,
        new Date().toISOString(),
      );
      run(
        "UPDATE sessions SET reviewed_revision=MAX(reviewed_revision,?) WHERE id=?",
        revision,
        s.id,
      );
      return { revision };
    }
    if (op === "move") {
      if (
        !Array.isArray(a.ids) ||
        a.ids.length === 0 ||
        a.ids.length > 100 ||
        new Set(a.ids).size !== a.ids.length
      )
        fail("INVALID_BATCH");
      if (
        a.projectId !== null &&
        !get("SELECT id FROM projects WHERE id=?", a.projectId)
      )
        fail("PROJECT_NOT_FOUND");
      const before = a.ids.map((id) => session(id));
      if (
        before.some(
          (s) => a.expectedRevisions?.[s.id] !== s.assignment_revision,
        )
      )
        fail("ASSIGNMENT_CONFLICT");
      const id = randomUUID();
      for (const s of before)
        run(
          "UPDATE sessions SET project_id=?,assignment_mode='manual',assignment_revision=assignment_revision+1 WHERE id=?",
          a.projectId,
          s.id,
        );
      const after = a.ids.map((id) => session(id));
      run(
        "INSERT INTO moves VALUES(?,?,?,0)",
        id,
        JSON.stringify(
          before.map((s) => ({
            id: s.id,
            projectId: s.project_id,
            mode: s.assignment_mode,
            revision: s.assignment_revision,
          })),
        ),
        JSON.stringify(
          after.map((s) => ({ id: s.id, revision: s.assignment_revision })),
        ),
      );
      return { operationId: id };
    }
    if (op === "undoMove") {
      const move = get("SELECT * FROM moves WHERE id=?", a.operationId);
      if (!move || move.undone) fail("INVALID_UNDO");
      const after = JSON.parse(move.after_json);
      if (after.some((s) => session(s.id).assignment_revision !== s.revision))
        fail("ASSIGNMENT_CONFLICT");
      for (const s of JSON.parse(move.before_json))
        run(
          "UPDATE sessions SET project_id=?,assignment_mode=?,assignment_revision=assignment_revision+1 WHERE id=?",
          s.projectId,
          s.mode,
          s.id,
        );
      run("UPDATE moves SET undone=1 WHERE id=?", a.operationId);
      return { ok: true };
    }
    if (op === "reorderTasks") {
      if (a.sessionId !== null) session(a.sessionId);
      const current = all(
        "SELECT id,sort_order FROM tasks WHERE ? IS NULL OR session_id=? ORDER BY sort_order,rowid DESC",
        a.sessionId,
        a.sessionId,
      );
      if (
        !Array.isArray(a.expectedIds) ||
        !Array.isArray(a.ids) ||
        a.expectedIds.length !== current.length ||
        a.ids.length !== current.length
      )
        fail("TASK_ORDER_CONFLICT");
      const requested = new Set(a.ids);
      if (
        current.some(
          (t, i) => t.id !== a.expectedIds[i] || !requested.has(t.id),
        )
      )
        fail("TASK_ORDER_CONFLICT");
      // Reuse the visible slots so other sessions keep their positions.
      const update = db.prepare("UPDATE tasks SET sort_order=? WHERE id=?");
      current.forEach((task, i) => {
        if (task.id !== a.ids[i]) update.run(task.sort_order, a.ids[i]);
      });
      return { ok: true };
    }
    if (op === "deleteTask") {
      const old = get("SELECT * FROM tasks WHERE id=?", a.id);
      if (!old) fail("TASK_NOT_FOUND");
      if (old.revision !== a.expectedRevision) fail("TASK_CONFLICT");
      run("DELETE FROM tasks WHERE id=?", old.id);
      return { id: old.id };
    }
    if (op === "linkTasks") {
      const target = session(a.sessionId);
      if (
        a.projectId !== target.project_id ||
        !Array.isArray(a.tasks) ||
        !a.tasks.length
      )
        fail("INVALID_TASK_LINK");
      const seen = new Set();
      const tasks = a.tasks.map((item) => {
        if (!item || typeof item.id !== "string" || seen.has(item.id))
          fail("INVALID_TASK_LINK");
        seen.add(item.id);
        const task = get("SELECT * FROM tasks WHERE id=?", item.id);
        if (!task) fail("TASK_NOT_FOUND");
        if (task.revision !== item.expectedRevision) fail("TASK_CONFLICT");
        if (
          task.session_id !== null ||
          (task.project_id !== null && task.project_id !== target.project_id)
        )
          fail("INVALID_TASK_LINK");
        return task;
      });
      const update = db.prepare(
        "UPDATE tasks SET project_id=?,session_id=?,revision=revision+1 WHERE id=?",
      );
      for (const task of tasks)
        update.run(target.project_id, target.id, task.id);
      return { ok: true };
    }
    if (op === "task") {
      const old = a.id ? get("SELECT * FROM tasks WHERE id=?", a.id) : null;
      if (a.id && !old) fail("TASK_NOT_FOUND");
      if (old && old.revision !== a.expectedRevision) fail("TASK_CONFLICT");
      const id = old?.id || randomUUID(),
        title = text(a.title ?? old?.title, 1000),
        status = a.status || old?.status || "todo",
        projectId =
          a.projectId === undefined ? old?.project_id || null : a.projectId,
        sessionId =
          a.sessionId === undefined ? old?.session_id || null : a.sessionId,
        revision = (old?.revision || 0) + 1;
      if (!title.trim() || !["todo", "doing", "done"].includes(status))
        fail("INVALID_TASK");
      const related = sessionId ? session(sessionId) : null;
      const associationChanged = old
        ? projectId !== old.project_id || sessionId !== old.session_id
        : a.projectId !== undefined && a.sessionId !== undefined;
      if (associationChanged) {
        if (a.projectId === undefined || a.sessionId === undefined)
          fail("INVALID_TASK_LINK");
        if (related && related.project_id !== projectId)
          fail("INVALID_TASK_LINK");
      }
      const sortOrder =
        status === "done" && old?.status !== "done"
          ? (get("SELECT MAX(sort_order) AS n FROM tasks").n ?? 0) + 1
          : (old?.sort_order ??
            (get("SELECT MIN(sort_order) AS n FROM tasks").n ?? 0) - 1);
      run(
        "INSERT INTO tasks(id,title,status,project_id,session_id,revision,sort_order) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,status=excluded.status,project_id=excluded.project_id,session_id=excluded.session_id,revision=excluded.revision,sort_order=excluded.sort_order",
        id,
        title,
        status,
        projectId,
        sessionId,
        revision,
        sortOrder,
      );
      return { id, revision };
    }
    fail("UNKNOWN_ACTION");
  }
  let closed = false;
  const lockPath = path.join(root, ".database-operation.lock");
  const pause = new Int32Array(new SharedArrayBuffer(4));
  function acquire() {
    const deadline = Date.now() + 10000;
    while (true) {
      try {
        fs.mkdirSync(lockPath, { mode: 0o700 });
        fs.writeFileSync(path.join(lockPath, "pid"), String(process.pid), {
          mode: 0o600,
        });
        return;
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        try {
          const pid = Number(
            fs.readFileSync(path.join(lockPath, "pid"), "utf8"),
          );
          if (Number.isInteger(pid) && pid > 0) {
            try {
              process.kill(pid, 0);
            } catch (aliveError) {
              if (aliveError.code === "ESRCH")
                fs.rmSync(lockPath, { recursive: true, force: true });
            }
          }
        } catch {}
        if (Date.now() > deadline) fail("DATABASE_BUSY");
        Atomics.wait(pause, 0, 0, 25);
      }
    }
  }
  function locked(fn) {
    if (closed) fail("STORE_CLOSED");
    acquire();
    try {
      connect();
      return fn();
    } finally {
      try {
        if (db?.isOpen) db.close();
      } finally {
        fs.rmSync(lockPath, { recursive: true, force: true });
      }
    }
  }
  locked(repairParentEnds);
  return {
    // Resolve the original collection scope, independent of display assignment.
    promptSource: (id) =>
      locked(() => {
        const s = session(id);
        if (s.namespace !== s.provider || s.kind !== "normal") return null;
        const { real, project } = folderFor(s.folder);
        if (
          real !== s.folder ||
          project.id !== s.source_project_id ||
          fs.realpathSync(project.path) !== project.path
        )
          return null;
        return {
          provider: s.provider,
          namespace: s.namespace,
          kind: s.kind,
          nativeId: s.native_id,
          folder: real,
          sourceProjectId: project.id,
        };
      }),
    notificationBatch: (after = null) =>
      locked(() => {
        const cursor = get(
          "SELECT COALESCE(MAX(rowid),0) AS cursor FROM observations",
        ).cursor;
        return {
          cursor,
          items:
            after === null
              ? []
              : all(
                  `SELECT o.rowid AS cursor,o.provider,o.session_id AS sessionId,o.notification_status AS status,o.folder
        FROM observations o WHERE o.rowid>? AND o.rowid<=? AND o.notification_status IS NOT NULL ORDER BY o.rowid`,
                  after,
                  cursor,
                ),
        };
      }),
    snapshot: () => locked(snapshot),
    action: (op, args) => locked(() => action(op, args)),
    ingest: (provider, raw) => locked(() => ingest(provider, raw)),
    close() {
      closed = true;
    },
    filename,
  };
}
module.exports = { openStore, pathExcluded };
