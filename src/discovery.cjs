"use strict";
const fs = require("node:fs"),
  path = require("node:path");
function rootFor(dir) {
  const file = path.join(dir, "discovery.json");
  if (!fs.existsSync(file)) return null;
  try {
    const { mode, paused = [] } = JSON.parse(fs.readFileSync(file, "utf8"));
    if (
      mode === "registered" &&
      Array.isArray(paused) &&
      paused.every((r) => typeof r === "string")
    )
      return { mode, paused };
  } catch {}
  return { mode: "disabled", paused: [] };
}
function save(dir, config) {
  const file = path.join(dir, "discovery.json"),
    tmp = file + "." + require("crypto").randomUUID();
  fs.writeFileSync(tmp, JSON.stringify(config), { mode: 0o600, flag: "wx" });
  fs.renameSync(tmp, file);
}
function includesFolder(config, cwd, projects, excludedPaths = []) {
  try {
    if (
      config?.mode !== "registered" ||
      typeof cwd !== "string" ||
      !path.isAbsolute(cwd) ||
      !fs.statSync(cwd).isDirectory()
    )
      return false;
    const real = fs.realpathSync(cwd);
    const match = (p) =>
      projects
        .filter((r) => p === r.path || p.startsWith(r.path + "/"))
        .sort((a, b) => b.path.length - a.path.length)[0];
    const project = match(real);
    return (
      !!project &&
      !require("./store.cjs").pathExcluded(real, projects, excludedPaths) &&
      match(path.resolve(cwd))?.id === project.id &&
      !config.paused.includes(project.id) &&
      fs.realpathSync(project.path) === project.path
    );
  } catch {
    return false;
  }
}
const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'";
function settings(exe, receiver, provider, global) {
  const command =
    "ELECTRON_RUN_AS_NODE=1 " +
    quote(exe) +
    " " +
    quote(receiver) +
    " " +
    provider +
    (global ? " --registered" : "");
  return {
    hooks: Object.fromEntries(
      ["SessionStart", "UserPromptSubmit", "Stop", "SessionEnd"].map(
        (event) => [event, [{ hooks: [{ type: "command", command }] }]],
      ),
    ),
  };
}
module.exports = { rootFor, save, includesFolder, settings };
