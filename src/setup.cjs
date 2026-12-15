"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const discovery = require("./discovery.cjs");
const providers = ["codex", "claude"];
function context(provider, dir, projects) {
  if (!providers.includes(provider)) throw Error();
  const codex = provider === "codex",
    isolated = !!process.env.AWH_LOCAL_DIR;
  const home = isolated ? dir : os.homedir();
  const folder =
    (isolated &&
      (codex
        ? process.env.AWH_CODEX_HOME
        : process.env.AWH_CLAUDE_CONFIG_DIR)) ||
    path.join(home, codex ? ".codex" : ".claude");
  const file = path.join(folder, codex ? "hooks.json" : "settings.json");
  let executable,
    installed = false;
  try {
    executable = require("./resume.cjs").binary(provider);
    fs.accessSync(executable, fs.constants.X_OK);
    installed = true;
  } catch {
    for (const exe of [
      path.join(os.homedir(), ".local/bin/claude"),
      "/opt/homebrew/bin/claude",
      "/usr/local/bin/claude",
    ]) {
      if (codex) break;
      try {
        fs.accessSync(exe, fs.constants.X_OK);
        executable = exe;
        installed = true;
        break;
      } catch {}
    }
  }
  return {
    provider,
    dir,
    projects,
    file,
    exe: process.execPath,
    receiver: path.join(__dirname, "hook.cjs"),
    installed,
    executable,
  };
}
function setup(dir, db, notify) {
  const marker = path.join(dir, "setup-pending");
  if (!db.snapshot().projects.length) {
    if (!discovery.rootFor(dir))
      discovery.save(dir, { mode: "registered", paused: [] });
    fs.writeFileSync(marker, "1", { mode: 0o600 });
  }
  const choice = path.join(dir, "setup-deferred.json");
  let deferred = [];
  try {
    const existing = JSON.parse(fs.readFileSync(choice, "utf8"));
    if (Array.isArray(existing))
      deferred = providers.filter((p) => existing.includes(p));
  } catch {}
  function remember(list) {
    fs.writeFileSync(choice, JSON.stringify(list), { mode: 0o600 });
    deferred = list;
  }
  let busy = false,
    again = false,
    results = {},
    checkedAt = null;
  function state() {
    return {
      pending: fs.existsSync(marker),
      busy,
      results,
      checkedAt,
      deferred,
    };
  }
  function active() {
    const paused = discovery.rootFor(dir)?.paused || [];
    return db.snapshot().projects.filter((p) => !paused.includes(p.id));
  }
  async function inspect(p) {
    const projects = active();
    if (!projects.length) return { status: "paused" };
    const config = discovery.rootFor(dir);
    if (config?.mode === "disabled") return { status: "broken" };
    try {
      const options = context(p, dir, projects);
      const r = await require("./diagnose.cjs").diagnose(options);
      if (!config && r.status === "ready") return { ...r, status: "legacy" };
      return r;
    } catch {
      return { status: "unknown" };
    }
  }
  async function run() {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    notify();
    try {
      do {
        again = false;
        const entries = await Promise.all(
          providers.map(async (p) => [p, await inspect(p)]),
        );
        results = Object.fromEntries(entries);
        checkedAt = new Date().toISOString();
      } while (again);
    } finally {
      busy = false;
      notify();
    }
  }
  async function install(p, confirm) {
    if (!providers.includes(p) || busy) return false;
    const options = context(p, dir, active());
    if (!(await confirm(p, options.file))) return false;
    if ((await inspect(p)).status !== "missing") {
      await run();
      return false;
    }
    // Legacy inventory-only installs must explicitly switch to registered scope.
    if (!discovery.rootFor(dir))
      discovery.save(dir, { mode: "registered", paused: [] });
    try {
      const { added } = require("./install-hooks.cjs").install(options);
      if (added && deferred.includes(p))
        remember(deferred.filter((x) => x !== p));
      return added > 0;
    } finally {
      await run();
    }
  }
  function finish() {
    if (!active().length) throw Error();
    remember(
      providers.filter(
        (p) =>
          ["missing", "uninstalled"].includes(results[p]?.status) &&
          !results[p]?.count,
      ),
    );
    fs.rmSync(marker, { force: true });
  }
  return {
    state,
    run,
    install,
    finish,
    context: (p) => context(p, dir, active()),
  };
}
module.exports = { setup, context };
