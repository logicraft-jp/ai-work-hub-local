"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  { randomUUID } = require("node:crypto"),
  { isDeepStrictEqual } = require("node:util");
const { settings } = require("./discovery.cjs");
const fail = (code) => {
  const e = new Error(code);
  e.code = code;
  throw e;
};
const object = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
function directory(dir) {
  if (!path.isAbsolute(dir)) fail("CONFIG_PATH_INVALID");
  const ancestors = [];
  let p = dir;
  while (true) {
    ancestors.unshift(p);
    const parent = path.dirname(p);
    if (parent === p) break;
    p = parent;
  }
  for (const item of ancestors) {
    let s;
    try {
      s = fs.lstatSync(item);
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      fs.mkdirSync(item, { mode: 0o700 });
      s = fs.lstatSync(item);
    }
    if (!s.isDirectory() || s.isSymbolicLink()) fail("CONFIG_LINK");
  }
}
function read(file) {
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1)
      fail("CONFIG_LINK");
    if (st.size > 2 * 1024 * 1024) fail("CONFIG_INVALID");
    const bytes = fs.readFileSync(file),
      after = fs.lstatSync(file);
    if (
      st.ino !== after.ino ||
      st.mtimeMs !== after.mtimeMs ||
      bytes.length !== after.size
    )
      fail("CONFIG_CHANGED");
    return { bytes, ino: st.ino, mtime: st.mtimeMs, mode: st.mode & 0o777 };
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}
function same(a, b) {
  return a === null
    ? b === null
    : !!b && a.ino === b.ino && a.mtime === b.mtime && a.bytes.equals(b.bytes);
}
function install({ provider, file, exe, receiver, dir }) {
  if (
    !["codex", "claude"].includes(provider) ||
    ![file, exe, receiver, dir].every(
      (p) =>
        typeof p === "string" && path.isAbsolute(p) && path.resolve(p) === p,
    )
  )
    fail("CONFIG_PATH_INVALID");
  directory(path.dirname(file));
  const lock = file + ".awh-lock";
  try {
    fs.mkdirSync(lock, { mode: 0o700 });
  } catch (e) {
    if (e.code === "EEXIST") fail("CONFIG_BUSY");
    throw e;
  }
  let temp,
    backup = null,
    committed = false,
    before,
    output;
  try {
    before = read(file);
    let obj;
    try {
      obj = before ? JSON.parse(before.bytes) : {};
    } catch {
      fail("CONFIG_INVALID");
    }
    if (!object(obj) || (obj.hooks !== undefined && !object(obj.hooks)))
      fail("CONFIG_INVALID");
    const desired = settings(exe, receiver, provider, true).hooks,
      found = new Set();
    const isHub = (command) =>
      /project-hook\.mjs|capture-hook|hook\.cjs['"]?\s+(?:codex|claude)\b|ai[- ]?work[- ]?hub/i.test(
        command,
      );
    for (const [event, groups] of Object.entries(obj.hooks || {})) {
      if (!Array.isArray(groups)) fail("CONFIG_INVALID");
      for (const group of groups) {
        if (!object(group) || !Array.isArray(group.hooks))
          fail("CONFIG_INVALID");
        for (const hook of group.hooks)
          if (
            !object(hook) ||
            typeof hook.type !== "string" ||
            (hook.command !== undefined && typeof hook.command !== "string")
          )
            fail("CONFIG_INVALID");
        if (!group.hooks.some((h) => isHub(h.command || ""))) continue;
        if (
          !desired[event] ||
          !isDeepStrictEqual(group, desired[event][0]) ||
          found.has(event)
        )
          fail("CONFIG_CONFLICT");
        found.add(event);
      }
    }
    const added = Object.keys(desired).length - found.size;
    if (!added) return { added: 0, backup: null };
    obj.hooks ||= {};
    for (const [event, groups] of Object.entries(desired))
      if (!found.has(event)) (obj.hooks[event] ||= []).push(groups[0]);
    output = Buffer.from(JSON.stringify(obj, null, 2) + "\n");
    const backupDir = path.join(dir, "config-backups");
    directory(backupDir);
    fs.chmodSync(backupDir, 0o700);
    if (before) {
      backup = path.join(
        backupDir,
        provider + "-" + Date.now() + "-" + randomUUID() + ".json",
      );
      fs.writeFileSync(backup, before.bytes, { flag: "wx", mode: 0o600 });
      if (!fs.readFileSync(backup).equals(before.bytes))
        fail("CONFIG_BACKUP_FAILED");
    }
    temp = file + ".awh-" + randomUUID();
    fs.writeFileSync(temp, output, {
      flag: "wx",
      mode: before ? before.mode : 0o600,
    });
    const fd = fs.openSync(temp, "r");
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (!same(before, read(file))) fail("CONFIG_CHANGED");
    fs.renameSync(temp, file);
    temp = null;
    committed = true;
    if (!read(file)?.bytes.equals(output)) fail("CONFIG_VERIFY_FAILED");
    return { added, backup };
  } catch (e) {
    if (committed) {
      const current = read(file);
      // Restore only our own exact write. A later writer's changes must survive.
      if (current?.bytes.equals(output)) {
        if (before) {
          const restore = file + ".awh-" + randomUUID();
          try {
            fs.writeFileSync(restore, before.bytes, {
              flag: "wx",
              mode: before.mode,
            });
            fs.renameSync(restore, file);
          } finally {
            if (fs.existsSync(restore)) fs.unlinkSync(restore);
          }
        } else fs.unlinkSync(file);
      }
    }
    throw e;
  } finally {
    if (temp && fs.existsSync(temp)) fs.unlinkSync(temp);
    fs.rmdirSync(lock);
  }
}
module.exports = { install };
