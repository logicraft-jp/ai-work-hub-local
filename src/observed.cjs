"use strict";
const key = (s) => JSON.stringify([s.provider, s.folder]);
function plan(snapshot, dirty, manual, now = Date.now()) {
  const groups = new Map();
  for (const s of snapshot.sessions) {
    if (!s.lastObservedAt) continue;
    if (
      dirty
        ? !dirty.has(key(s))
        : !manual && !(Date.parse(s.lastObservedAt) >= now - 30 * 60000)
    )
      continue;
    const k = key(s);
    if (!groups.has(k))
      groups.set(k, { provider: s.provider, path: s.folder, ids: new Set() });
    groups.get(k).ids.add(s.nativeId);
  }
  return [...groups.values()];
}
function matched(target, rows) {
  return rows
    .filter((row) => target.ids.has(row.id))
    .map((row) => ({ ...row, path: target.path }));
}
module.exports = { key, plan, matched };
