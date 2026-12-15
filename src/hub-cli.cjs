"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const discovery = require("./discovery.cjs");
const providers = ["codex", "claude"];
const fail = (code) => {
  const error = Error(code);
  error.code = code;
  throw error;
};
const contains = (root, cwd) => root === cwd || cwd.startsWith(root + path.sep);
async function run(args, options = {}) {
  const [command, provider, ...extra] = args;
  if (
    !["status", "register", "pause", "resume", "repair"].includes(command) ||
    extra.length ||
    (provider !== undefined && !providers.includes(provider)) ||
    (command !== "repair" && provider !== undefined) ||
    (command === "repair" && !provider)
  )
    fail("INVALID_COMMAND");
  const dir = options.dir || require("./paths.cjs");
  const filename = path.join(dir, "hub.sqlite");
  if (
    !fs.existsSync(filename) ||
    !fs.lstatSync(filename).isFile() ||
    fs.lstatSync(filename).isSymbolicLink()
  )
    fail("HUB_NOT_READY");
  const config = discovery.rootFor(dir);
  if (config?.mode !== "registered") fail("HUB_NOT_READY");
  const cwd = fs.realpathSync(options.cwd || process.cwd());
  if (!fs.statSync(cwd).isDirectory()) fail("INVALID_FOLDER");
  const db = require("./store.cjs").openStore(dir);
  const diagnose = options.diagnose || require("./diagnose.cjs").diagnose;
  const context = options.context || require("./setup.cjs").context;
  try {
    const snapshot = db.snapshot();
    const excluded = (snap) =>
      require("./store.cjs").pathExcluded(
        cwd,
        snap.projects,
        snap.excludedPaths,
      );
    const project = excluded(snapshot)
      ? undefined
      : snapshot.projects
          .filter((p) => contains(p.path, cwd))
          .sort((a, b) => b.path.length - a.path.length)[0];
    const projects = [
      { id: project?.id || "current", path: cwd, name: path.basename(cwd) },
    ];
    if (command === "status") {
      const integrations = {};
      for (const p of providers) {
        let result;
        try {
          result = await diagnose(context(p, dir, projects));
        } catch {
          result = { status: "unknown" };
        }
        const received = project
          ? snapshot.connections
              .filter((c) => c.provider === p && c.path === project.path)
              .map((c) => c.lastHookAt)
              .filter(Boolean)
              .sort()
              .at(-1) || null
          : null;
        integrations[p] = {
          status: result.status,
          count: result.count || 0,
          trusted: result.trusted || 0,
          lastReceivedAt: received,
        };
      }
      return {
        ok: true,
        action: command,
        registered: !!project,
        paused: project ? config.paused.includes(project.id) : false,
        project: project ? { name: project.name, path: project.path } : null,
        integrations,
      };
    }
    if (command === "register") {
      if (project)
        return { ok: true, action: command, changed: false, registered: true };
      const resolve =
        options.resolve || require("./project-search.cjs").resolveProject;
      const location = await resolve(cwd);
      if (
        !location ||
        fs.realpathSync(location.root) !== location.root ||
        !contains(location.root, cwd)
      )
        fail("INVALID_FOLDER");
      const latest = db.snapshot();
      if (
        !excluded(latest) &&
        latest.projects.some((p) => contains(p.path, cwd))
      )
        return { ok: true, action: command, changed: false, registered: true };
      const [added] = db.action("folders", {
        paths: [excluded(latest) ? cwd : location.root],
      });
      let history;
      try {
        history = await require("./history-sync.cjs").syncHistory(dir, db, {
          ids: [added.id],
          days: 0,
          read: options.read,
        });
      } catch {
        history = { imported: 0, codex: 0, claude: 0, failed: [...providers] };
      }
      return {
        ok: true,
        action: command,
        changed: true,
        registered: true,
        history,
      };
    }
    if (command === "pause" || command === "resume") {
      if (!project) fail("PROJECT_NOT_REGISTERED");
      if (project.path !== cwd) fail("USE_PROJECT_ROOT");
      const lock = path.join(dir, ".skill-settings.lock");
      try {
        fs.mkdirSync(lock, { mode: 0o700 });
      } catch {
        fail("SETTINGS_BUSY");
      }
      try {
        const fresh = discovery.rootFor(dir);
        if (fresh?.mode !== "registered") fail("HUB_NOT_READY");
        const paused = fresh.paused.includes(project.id),
          next = command === "pause";
        if (paused !== next) {
          fresh.paused = next
            ? [...fresh.paused, project.id]
            : fresh.paused.filter((id) => id !== project.id);
          discovery.save(dir, fresh);
        }
        return {
          ok: true,
          action: command,
          changed: paused !== next,
          paused: next,
        };
      } finally {
        fs.rmdirSync(lock);
      }
    }
    const opt = context(provider, dir, [
        ...projects,
        ...snapshot.projects.filter((p) => p.path !== cwd),
      ]),
      result = await diagnose(opt);
    if (result.status === "ready" || result.status === "untrusted")
      return {
        ok: true,
        action: command,
        provider,
        changed: false,
        status: result.status,
      };
    if (result.status !== "missing") fail("REPAIR_REQUIRES_REVIEW");
    const installer = options.install || require("./install-hooks.cjs").install;
    const { added } = installer(opt);
    const after = await diagnose(opt);
    return {
      ok: true,
      action: command,
      provider,
      changed: added > 0,
      added,
      status: after.status,
    };
  } finally {
    db.close();
  }
}
if (require.main === module) {
  process.umask(0o077);
  run(process.argv.slice(2))
    .then((result) => process.stdout.write(JSON.stringify(result) + "\n"))
    .catch((error) => {
      const code =
        typeof error.code === "string" && /^[A-Z_]+$/.test(error.code)
          ? error.code
          : "HUB_OPERATION_FAILED";
      process.stdout.write(JSON.stringify({ ok: false, error: code }) + "\n");
      process.exitCode = 1;
    });
}
module.exports = { run };
