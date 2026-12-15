"use strict";
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { randomUUID, createHash } = require("node:crypto");
const { metadata } = require("./session-metadata.cjs");
const hash = (s) => createHash("sha256").update(s).digest("hex");
const within = (p, r) => p === r || p.startsWith(r + path.sep);
const temporary = [
  "/private/tmp",
  "/private/var/tmp",
  "/private/var/folders",
  "/tmp",
  "/var/tmp",
  "/var/folders",
  os.tmpdir(),
];
const home = os.homedir();
function hideList(dir) {
  const file = path.join(dir, "hidden-projects.json");
  function load() {
    try {
      const saved = JSON.parse(fs.readFileSync(file, "utf8"));
      if (
        !Array.isArray(saved) ||
        saved.some((k) => typeof k !== "string" || !/^[a-f0-9]{64}$/.test(k))
      )
        throw Error();
      return new Set(saved);
    } catch (e) {
      if (e.code === "ENOENT") return new Set();
      throw e;
    }
  }
  function write(keys) {
    const tmp = file + "." + randomUUID();
    fs.writeFileSync(tmp, JSON.stringify([...keys]), {
      flag: "wx",
      mode: 0o600,
    });
    fs.renameSync(tmp, file);
  }
  return { load, write };
}
async function resolveProject(cwd) {
  if (
    typeof cwd !== "string" ||
    !path.isAbsolute(cwd) ||
    /[\x00-\x1f]/.test(cwd)
  )
    return null;
  const real = await fs.promises.realpath(cwd);
  if (
    real === home ||
    real === "/" ||
    !(await fs.promises.stat(real)).isDirectory()
  )
    return null;
  // Inspect only ancestors of a recorded working directory, never enumerate a volume.
  for (let p = real; p !== "/" && p !== home; p = path.dirname(p)) {
    try {
      const marker = await fs.promises.lstat(path.join(p, ".git"));
      if (marker.isDirectory() || marker.isFile()) return { real, root: p };
    } catch (e) {
      if (e.code !== "ENOENT" && e.code !== "ENOTDIR") break;
    }
  }
  return { real, root: real };
}
function projectSearch(
  dir,
  db,
  read = (...args) => require("./collect.cjs").history(...args),
) {
  const hidden = hideList(dir);
  let current;
  function cancel() {
    current?.controller.abort();
    current = null;
  }
  async function search({ provider, days, includeTemp = false }) {
    if (
      !["all", "codex", "claude"].includes(provider) ||
      ![0, 7, 30, 90].includes(days) ||
      typeof includeTemp !== "boolean"
    )
      throw Error();
    cancel();
    const job = (current = {
        controller: new AbortController(),
        byId: new Map(),
      }),
      { signal } = job.controller;
    const providers = provider === "all" ? ["codex", "claude"] : [provider];
    const since = Date.now() - days * 86400000;
    const results = await Promise.allSettled(
      providers.map((p) => read(p, { signal })),
    );
    signal.throwIfAborted();
    const { projects, excludedPaths = [] } = db.snapshot();
    const known = projects.map((p) => p.path);
    const ignored = hidden.load(),
      byPath = new Map(),
      locations = new Map(),
      failed = [];
    let skipped = 0,
      temporaryCount = 0,
      hiddenCount = 0;
    for (const [i, res] of results.entries()) {
      const ai = providers[i];
      if (res.status === "rejected") {
        failed.push(ai);
        continue;
      }
      for (const row of res.value) {
        signal.throwIfAborted();
        if (days && (!Number.isFinite(row.updatedAt) || row.updatedAt < since))
          continue;
        if (!locations.has(row.path))
          locations.set(
            row.path,
            await resolveProject(row.path).catch(() => null),
          );
        const loc = locations.get(row.path);
        if (!loc) {
          skipped++;
          continue;
        }
        const { real, root } = loc;
        if (known.some((k) => within(real, k) || within(root, k))) continue;
        // Registering a repository must not silently import an unlinked subtree.
        if (
          require("./store.cjs").pathExcluded(
            real,
            [{ path: root }],
            excludedPaths,
          )
        )
          continue;
        if (!includeTemp && temporary.some((k) => within(real, k))) {
          temporaryCount++;
          continue;
        }
        if (ignored.has(hash(root))) {
          hiddenCount++;
          continue;
        }
        if (!byPath.has(root))
          byPath.set(root, {
            id: randomUUID(),
            path: root,
            name: path.basename(root),
            codex: 0,
            claude: 0,
            latest: null,
            items: new Map(),
          });
        const group = byPath.get(root),
          key = ai + "/" + row.id;
        if (group.items.has(key)) continue;
        group.items.set(key, {
          provider: ai,
          id: row.id,
          ...metadata(row),
          path: real,
          title: row.title,
          updatedAt: row.updatedAt,
          archived: row.archived,
        });
        group[ai]++;
        if (
          Number.isFinite(row.updatedAt) &&
          (group.latest === null || row.updatedAt > group.latest)
        )
          group.latest = row.updatedAt;
      }
    }
    signal.throwIfAborted();
    const rows = [...byPath.values()].sort(
      (a, b) => b.latest - a.latest || a.path.localeCompare(b.path, "ja"),
    );
    job.byId = new Map(rows.map((r) => [r.id, r]));
    return {
      rows: rows.map(({ items, ...summary }) => summary),
      failed,
      skipped,
      temporaryCount,
      hiddenCount,
      hiddenTotal: ignored.size,
    };
  }
  function select(ids) {
    if (
      !current ||
      !Array.isArray(ids) ||
      !ids.length ||
      new Set(ids).size !== ids.length
    )
      throw Error();
    return ids.map((key) => {
      const row = current.byId.get(key);
      if (!row) throw Error();
      return row;
    });
  }
  function hide(ids) {
    const list = hidden.load();
    for (const row of select(ids)) {
      list.add(hash(row.path));
    }
    hidden.write(list);
    for (const key of ids) current.byId.delete(key);
    return list.size;
  }
  function register({ ids, includeHistory }) {
    if (typeof includeHistory !== "boolean") throw Error();
    const groups = select(ids).map((row) => ({
      path: row.path,
      items: includeHistory ? [...row.items.values()] : [],
    }));
    const result = db.action("importProjects", { groups });
    cancel();
    return result;
  }
  return {
    search,
    cancel,
    register,
    hide,
    reset() {
      hidden.write(new Set());
    },
  };
}
module.exports = {
  projectSearch,
  resolveProject,
  hideList,
  hash,
  temporary,
  within,
};
