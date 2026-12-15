"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const VERSION = 4;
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
      if (fs.statSync(filename).size > 4096) backup("before-migration");
      db.exec("BEGIN IMMEDIATE");
      try {
        if (version === 0) db.exec(schema);
        else {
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
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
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
    const project = all(
      "SELECT * FROM projects ORDER BY length(path) DESC",
    ).find((p) => real === p.path || real.startsWith(p.path + path.sep));
    if (!project) fail("OUTSIDE_SELECTED_FOLDERS");
    return { real, project };
  }
  function session(id) {
    const row = get("SELECT * FROM sessions WHERE id=?", id);
    if (!row) fail("SESSION_NOT_FOUND");
    return row;
  }
  function ensureSession(provider, namespace, folder, id, projectId) {
    const found = get(
      "SELECT * FROM sessions WHERE provider=? AND namespace=? AND folder=? AND native_id=?",
      provider,
      namespace,
      folder,
      id,
    );
    if (found) return found;
    const sid = randomUUID();
    run(
      "INSERT INTO sessions(id,provider,namespace,folder,native_id,project_id) VALUES(?,?,?,?,?,?)",
      sid,
      provider,
      namespace,
      folder,
      id,
      projectId,
    );
    return session(sid);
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
      sessions: all(
        "SELECT * FROM sessions ORDER BY last_observed_at IS NULL,COALESCE(last_observed_at,source_updated_at) DESC,id",
      ).map((s) => ({
        id: s.id,
        provider: s.provider,
        nativeId: s.native_id,
        namespace: s.namespace,
        projectId: s.project_id,
        folder: s.folder,
        title: s.title,
        sourceUpdatedAt: s.source_updated_at,
        archived: s.archived === null ? null : !!s.archived,
        displayName: s.display_name,
        status: s.status,
        lastObservedAt: s.last_observed_at,
        resultRevision: s.result_revision,
        reviewedRevision: s.reviewed_revision,
        assignmentRevision: s.assignment_revision,
        assignmentMode: s.assignment_mode,
        nextItems: pending.get(s.id) || [],
        notes: { free: s.free_note, next: s.next_note },
        noteRevision: s.note_revision,
        attention: s.result_revision > s.reviewed_revision,
      })),
      completedNext: all(
        "SELECT id,session_id AS sessionId,text,completed_at AS completedAt FROM completed_next ORDER BY completed_at DESC,rowid DESC",
      ),
      tasks: all(
        "SELECT id,title,status,project_id AS projectId,session_id AS sessionId,revision FROM tasks ORDER BY rowid DESC",
      ),
      connections: all(
        "SELECT provider,folder AS path,last_success_at AS lastSuccessAt,last_hook_at AS lastHookAt,error FROM connections",
      ),
      unresolved: get("SELECT count(*) AS n FROM observations WHERE resolved=0")
        .n,
      schemaVersion: VERSION,
    };
  }
  function ingest(provider, raw) {
    if (
      !["codex", "claude"].includes(provider) ||
      !raw ||
      typeof raw !== "object" ||
      Array.isArray(raw)
    )
      fail("INVALID_HOOK");
    const event = raw.hook_event_name;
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
      ].includes(event)
    )
      fail("UNSUPPORTED_EVENT");
    const { real: folder, project } = folderFor(raw.cwd);
    const group = native(raw.session_id),
      agent = native(raw.agent_id),
      runId = native(raw.turn_id);
    const child = event.startsWith("Subagent") || !!agent;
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
      ["UserPromptSubmit", "Stop"].includes(event)
    ) {
      const prior = get(
        "SELECT id,event FROM observations WHERE provider=? AND folder=? AND native_id=? AND event IN ('UserPromptSubmit','Stop') ORDER BY rowid DESC LIMIT 1",
        provider,
        folder,
        id,
      );
      oid =
        prior?.event === event ? prior.id : hash({ ...safe, after: prior?.id });
    }
    oid ||= hash(safe);
    return tx(() => {
      if (get("SELECT id FROM observations WHERE id=?", oid))
        return { status: "duplicate", observationId: oid };
      const s = id
        ? ensureSession(provider, namespace, folder, id, project.id)
        : null;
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
      if (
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
          ![1, 2, 3, VERSION].includes(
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
  function mutate(op, a) {
    if (op === "importProjects" || op === "backfill") {
      const backfill = op === "backfill";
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
            ]) ||
            !["codex", "claude"].includes(item.provider) ||
            !native(item.id)
          )
            fail("INVALID_IMPORT_ITEM");
          const folder = canonical(item.path);
          if (destinations.find((p) => contains(p.path, folder)) !== group)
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
            group,
          };
          const identity = JSON.stringify([row.provider, row.path, row.id]),
            previous = identities.get(identity);
          if (previous) {
            if (
              previous.updatedAt !== row.updatedAt ||
              previous.archived !== row.archived ||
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
        if (
          get(
            "SELECT id FROM sessions WHERE provider=? AND namespace=? AND folder=? AND native_id=?",
            row.provider,
            row.provider,
            row.path,
            row.id,
          )
        )
          continue;
        const s = ensureSession(
          row.provider,
          row.provider,
          row.path,
          row.id,
          projects.get(row.group.path).id,
        );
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
      const existing = get("SELECT * FROM projects WHERE path=?", real);
      if (existing) return existing;
      const id = randomUUID(),
        name = text(a.name || path.basename(real), 200);
      if (!name.trim()) fail("EMPTY_NAME");
      run("INSERT INTO projects VALUES(?,?,?)", id, name, real);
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
        const itemFolder = item.path
          ? folderFor(item.path).real
          : fs.realpathSync(a.path);
        const s = ensureSession(
          a.provider,
          namespace,
          itemFolder,
          id,
          project.id,
        );
        if (typeof item.title === "string" && item.title.trim())
          run(
            "UPDATE sessions SET title=? WHERE id=?",
            text(item.title, 1000),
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
        free = text(a.free);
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
      if (sessionId) session(sessionId);
      run(
        "INSERT INTO tasks VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,status=excluded.status,project_id=excluded.project_id,session_id=excluded.session_id,revision=excluded.revision",
        id,
        title,
        status,
        projectId,
        sessionId,
        revision,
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
  locked(() => {});
  return {
    snapshot: () => locked(snapshot),
    action: (op, args) => locked(() => action(op, args)),
    ingest: (provider, raw) => locked(() => ingest(provider, raw)),
    close() {
      closed = true;
    },
    filename,
  };
}
module.exports = { openStore };
