"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  { metadata } = require("./session-metadata.cjs"),
  discovery = require("./discovery.cjs"),
  { history } = require("./collect.cjs");

function checkCancelled(signal) {
  if (signal?.aborted) signal.throwIfAborted();
}
function selectedProjects(dir, db, ids) {
  const config = discovery.rootFor(dir);
  if (config?.mode !== "registered") throw Error("HISTORY_SCOPE_DISABLED");
  const { projects, excludedPaths } = db.snapshot();
  return {
    config,
    projects,
    excludedPaths,
    selected: new Set(ids ?? projects.map((p) => p.id)),
  };
}
async function syncHistory(dir, db, options = {}) {
  const {
    ids = null,
    days = 0,
    signal,
    read = history,
    metadataOnly = false,
  } = options;
  if (
    typeof metadataOnly !== "boolean" ||
    ![0, 7, 30, 90].includes(days) ||
    (ids !== null &&
      (!Array.isArray(ids) ||
        !ids.every((id) => typeof id === "string" && id.length > 0) ||
        new Set(ids).size !== ids.length)) ||
    typeof read !== "function"
  )
    throw Error("HISTORY_OPTIONS_INVALID");
  checkCancelled(signal);
  const initial = selectedProjects(dir, db, ids);
  if (ids?.some((id) => !initial.projects.some((p) => p.id === id)))
    throw Error("HISTORY_OPTIONS_INVALID");
  const empty = { imported: 0, codex: 0, claude: 0, failed: [] };
  if (
    !initial.projects.some(
      (p) =>
        initial.selected.has(p.id) && !initial.config.paused.includes(p.id),
    )
  )
    return empty;
  const providers = ["codex", "claude"],
    since = Date.now() - days * 86400000,
    results = await Promise.allSettled(
      providers.map((provider) =>
        Promise.resolve().then(() => read(provider, { signal })),
      ),
    );
  checkCancelled(signal);
  const current = selectedProjects(dir, db, ids),
    groups = new Map(),
    locations = new Map(),
    failed = [];
  for (const [index, result] of results.entries()) {
    const provider = providers[index];
    if (result.status === "rejected" || !Array.isArray(result.value)) {
      failed.push(provider);
      continue;
    }
    for (const row of result.value) {
      checkCancelled(signal);
      if (
        !row ||
        typeof row.id !== "string" ||
        !/^[a-zA-Z0-9_-]{1,200}$/.test(row.id) ||
        typeof row.path !== "string" ||
        row.path.length > 4096 ||
        /[\x00-\x1f\x7f]/.test(row.path) ||
        !path.isAbsolute(row.path)
      )
        continue;
      const updatedAt =
        typeof row.updatedAt === "number" &&
        Number.isFinite(row.updatedAt) &&
        row.updatedAt >= 0 &&
        Number.isFinite(new Date(row.updatedAt).getTime())
          ? row.updatedAt
          : null;
      if (days && (updatedAt === null || updatedAt < since)) continue;
      if (!locations.has(row.path)) {
        let location = null;
        if (
          discovery.includesFolder(
            current.config,
            row.path,
            current.projects,
            current.excludedPaths,
          )
        ) {
          const real = fs.realpathSync(row.path),
            owner = current.projects
              .filter((p) => real === p.path || real.startsWith(p.path + "/"))
              .sort((a, b) => b.path.length - a.path.length)[0];
          if (
            owner &&
            current.selected.has(owner.id) &&
            initial.selected.has(owner.id)
          )
            location = { real, owner };
        }
        locations.set(row.path, location);
      }
      const location = locations.get(row.path);
      if (!location) continue;
      const { real, owner } = location;
      if (!groups.has(owner.id))
        groups.set(owner.id, { id: owner.id, path: owner.path, items: [] });
      const item = {
        provider,
        id: row.id,
        ...metadata(row),
        path: real,
        updatedAt,
        archived: typeof row.archived === "boolean" ? row.archived : null,
      };
      if (
        typeof row.title === "string" &&
        row.title.trim() &&
        row.title.length <= 500
      )
        item.title = row.title;
      groups.get(owner.id).items.push(item);
    }
  }
  checkCancelled(signal);
  const summary = groups.size
    ? db.action(metadataOnly ? "refreshMetadata" : "backfill", {
        groups: [...groups.values()],
      })
    : empty;
  return {
    imported: summary.imported,
    codex: summary.codex,
    claude: summary.claude,
    failed,
  };
}
module.exports = { syncHistory };
