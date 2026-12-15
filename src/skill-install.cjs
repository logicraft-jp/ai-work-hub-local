"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}
function files(provider) {
  if (!["codex", "claude"].includes(provider)) fail("SKILL_PROVIDER_INVALID");
  return provider === "codex"
    ? ["SKILL.md", "agents/openai.yaml"]
    : ["SKILL.md"];
}
function destination(provider) {
  files(provider);
  const home = process.env.AWH_LOCAL_DIR || os.homedir();
  if (!path.isAbsolute(home) || path.resolve(home) !== home)
    fail("SKILL_HOME_INVALID");
  return path.join(
    home,
    provider === "codex"
      ? ".agents/skills/ai-work-hub"
      : ".claude/skills/ai-work-hub",
  );
}
function directories(dir, create = false) {
  const parts = [];
  for (let next = dir; ; next = path.dirname(next)) {
    parts.unshift(next);
    if (path.dirname(next) === next) break;
  }
  for (const next of parts) {
    let stat;
    try {
      stat = fs.lstatSync(next);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      if (!create) return false;
      fs.mkdirSync(next, { mode: 0o700 });
      stat = fs.lstatSync(next);
    }
    if (!stat.isDirectory() || stat.isSymbolicLink()) fail("SKILL_LINK");
  }
  return true;
}
function read(file) {
  const before = fs.lstatSync(file);
  if (
    !before.isFile() ||
    before.isSymbolicLink() ||
    before.nlink !== 1 ||
    before.size > 1024 * 1024
  )
    fail("SKILL_FILE_INVALID");
  const bytes = fs.readFileSync(file),
    after = fs.lstatSync(file);
  if (
    before.ino !== after.ino ||
    before.mtimeMs !== after.mtimeMs ||
    bytes.length !== after.size
  )
    fail("SKILL_CHANGED");
  return bytes;
}
function expected(provider) {
  const source = path.join(__dirname, "ai-work-hub");
  if (!directories(source)) fail("SKILL_SOURCE_MISSING");
  return new Map(
    files(provider).map((file) => {
      if (!directories(path.dirname(path.join(source, file))))
        fail("SKILL_SOURCE_MISSING");
      return [file, read(path.join(source, file))];
    }),
  );
}
function compare(target, desired) {
  if (!directories(target)) return "missing";
  const actual = [];
  for (const name of fs.readdirSync(target)) {
    const full = path.join(target, name),
      stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) return "conflict";
    if (stat.isDirectory()) {
      if (
        name !== "agents" ||
        ![...desired.keys()].some((file) => file.startsWith("agents/"))
      )
        return "conflict";
      for (const child of fs.readdirSync(full)) actual.push(name + "/" + child);
    } else actual.push(name);
  }
  if (
    actual.length !== desired.size ||
    actual.some((name) => !desired.has(name))
  )
    return "conflict";
  for (const [file, bytes] of desired)
    if (!read(path.join(target, file)).equals(bytes)) return "conflict";
  return "ready";
}
function status(provider) {
  try {
    return compare(destination(provider), expected(provider));
  } catch {
    return "conflict";
  }
}
function install(provider) {
  const target = destination(provider),
    desired = expected(provider),
    parent = path.dirname(target);
  directories(parent, true);
  const lock = target + ".awh-lock";
  try {
    fs.mkdirSync(lock, { mode: 0o700 });
  } catch (error) {
    if (error.code === "EEXIST") fail("SKILL_BUSY");
    throw error;
  }
  const created = [];
  let identity;
  try {
    const current = compare(target, desired);
    if (current === "ready") return "ready";
    if (current !== "missing") fail("SKILL_CONFLICT");
    // Exclusive creation preserves a folder created by another installer or the user.
    fs.mkdirSync(target, { mode: 0o700 });
    identity = fs.lstatSync(target).ino;
    if (desired.has("agents/openai.yaml")) {
      fs.mkdirSync(path.join(target, "agents"), { mode: 0o700 });
      created.push(["dir", path.join(target, "agents")]);
    }
    for (const [file, bytes] of desired) {
      directories(path.dirname(path.join(target, file)));
      const dest = path.join(target, file);
      fs.writeFileSync(dest, bytes, { mode: 0o600, flag: "wx" });
      created.push(["file", dest]);
    }
    if (compare(target, desired) !== "ready") fail("SKILL_VERIFY_FAILED");
    return "ready";
  } catch (error) {
    if (identity && fs.lstatSync(target).ino === identity) {
      for (const [type, file] of created.reverse()) {
        try {
          if (type === "file") fs.unlinkSync(file);
          else fs.rmdirSync(file);
        } catch {}
      }
      try {
        fs.rmdirSync(target);
      } catch {}
    }
    throw error;
  } finally {
    fs.rmdirSync(lock);
  }
}
module.exports = { status, install };
