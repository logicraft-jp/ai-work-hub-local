"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { spawn } = require("node:child_process");
const { isDeepStrictEqual } = require("node:util");
const { settings } = require("./discovery.cjs");
const events = {
  SessionStart: "sessionStart",
  UserPromptSubmit: "userPromptSubmit",
  Stop: "stop",
  SessionEnd: "sessionEnd",
};
const hubCommand = (command) =>
  /(?:project-hook\.mjs|capture-hook|ai-work-hub.*(?:codex|claude).*hook|hook\.cjs['"]?\s+(?:codex|claude)\b)/i.test(
    command,
  );
function read(file) {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return { invalid: true };
    const json = JSON.parse(fs.readFileSync(file, "utf8"));
    if (
      !json ||
      typeof json !== "object" ||
      Array.isArray(json) ||
      (json.hooks !== undefined &&
        (!json.hooks ||
          typeof json.hooks !== "object" ||
          Array.isArray(json.hooks)))
    )
      return { invalid: true };
    for (const groups of Object.values(json.hooks || {})) {
      if (!Array.isArray(groups)) return { invalid: true };
      for (const group of groups) {
        if (!group || typeof group !== "object" || !Array.isArray(group.hooks))
          return { invalid: true };
        for (const entry of group.hooks)
          if (
            !entry ||
            typeof entry !== "object" ||
            typeof entry.type !== "string" ||
            (entry.type === "command" && typeof entry.command !== "string")
          )
            return { invalid: true };
      }
    }
    return { json };
  } catch (error) {
    return error.code === "ENOENT" ? { json: {} } : { invalid: true };
  }
}
function inspect(file, expected, common) {
  const value = read(file);
  if (value.invalid) return { status: "invalid", count: 0 };
  let count = 0,
    conflict = false;
  const found = new Set();
  for (const [event, groups] of Object.entries(value.json.hooks || {})) {
    for (const group of groups)
      for (const entry of group.hooks) {
        if (typeof entry.command !== "string" || !hubCommand(entry.command))
          continue;
        if (
          common &&
          expected[event] &&
          isDeepStrictEqual(group, expected[event][0]) &&
          !found.has(event)
        ) {
          count++;
          found.add(event);
        } else conflict = true;
      }
  }
  return {
    count,
    status: conflict
      ? "conflict"
      : value.json.disableAllHooks === true
        ? "disabled"
        : "ready",
  };
}
function localFiles(provider, cwd, common) {
  const files = new Set();
  for (
    let current = cwd;
    path.isAbsolute(current);
    current = path.dirname(current)
  ) {
    const names =
      provider === "codex"
        ? [".codex/hooks.json"]
        : [".claude/settings.json", ".claude/settings.local.json"];
    for (const name of names) {
      const file = path.join(current, name);
      if (file !== common) files.add(file);
    }
    if (path.dirname(current) === current) break;
  }
  return files;
}
async function listHooks(executable, file, projects) {
  const cwds = [...new Set(projects.map((project) => project.path))];
  const child = spawn(
    "/usr/bin/sandbox-exec",
    [
      "-p",
      "(version 1)(allow default)(deny network*)",
      executable,
      "app-server",
      "--stdio",
      "-c",
      "analytics.enabled=false",
      "-c",
      "feedback.enabled=false",
    ],
    {
      cwd: cwds[0],
      env: {
        PATH: "/Library/Developer/CommandLineTools/usr/bin:/usr/bin:/bin:/usr/sbin:/sbin",
        HOME: os.homedir(),
        CODEX_HOME: path.dirname(file),
        DEVELOPER_DIR: "/Library/Developer/CommandLineTools",
        LANG: "en_US.UTF-8",
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  const waiting = new Map();
  let sequence = 0,
    buffer = "",
    failed = false;
  const fail = () => {
    failed = true;
    for (const value of waiting.values()) {
      clearTimeout(value.timer);
      value.reject(Error("DIAGNOSIS_UNAVAILABLE"));
    }
    waiting.clear();
  };
  child.stderr.resume();
  child.once("error", fail);
  child.once("exit", fail);
  child.stdin.on("error", fail);
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    if (Buffer.byteLength(buffer) > 4 * 1024 * 1024) {
      fail();
      child.kill();
      return;
    }
    let at;
    while ((at = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 1);
      if (!line.trim()) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        fail();
        continue;
      }
      if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
        fail();
        continue;
      }
      const pending = waiting.get(msg.id);
      if (pending) {
        waiting.delete(msg.id);
        clearTimeout(pending.timer);
        if (msg.error || !("result" in msg))
          pending.reject(Error("DIAGNOSIS_UNAVAILABLE"));
        else pending.resolve(msg.result);
      }
    }
  });
  const send = (value) => child.stdin.write(JSON.stringify(value) + "\n");
  const call = (method, params) =>
    new Promise((resolve, reject) => {
      if (failed) {
        reject(Error("DIAGNOSIS_UNAVAILABLE"));
        return;
      }
      const id = ++sequence;
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(Error("DIAGNOSIS_UNAVAILABLE"));
      }, 6000);
      waiting.set(id, { resolve, reject, timer });
      send({ id, method, params });
    });
  try {
    await call("initialize", {
      clientInfo: { name: "ai_work_hub_diagnosis", version: "0.3.0" },
      capabilities: { experimentalApi: true },
    });
    send({ method: "initialized", params: {} });
    return await call("hooks/list", { cwds });
  } finally {
    fail();
    child.stdin.end();
    child.kill("SIGTERM");
  }
}
function classifyHooks(result, projects, file, expected) {
  const issues = [],
    trusted = new Set(Object.keys(events));
  let status = "ready";
  const priority = {
    ready: 0,
    untrusted: 1,
    disabled: 2,
    unknown: 3,
    conflict: 4,
  };
  for (const project of projects) {
    let projectStatus = "ready";
    const data = Array.isArray(result?.data)
      ? result.data.find((row) => row.cwd === project.path)
      : null;
    if (
      !data ||
      !Array.isArray(data.hooks) ||
      !Array.isArray(data.errors) ||
      data.errors.length
    )
      projectStatus = "unknown";
    if (projectStatus === "ready") {
      const related = data.hooks.filter(
        (hook) => typeof hook.command === "string" && hubCommand(hook.command),
      );
      if (
        related.some(
          (hook) =>
            hook.sourcePath !== file ||
            !Object.entries(events).some(
              ([event, name]) =>
                name === hook.eventName &&
                hook.handlerType === "command" &&
                hook.command === expected[event][0].hooks[0].command &&
                (hook.matcher === null ||
                  hook.matcher === undefined ||
                  hook.matcher === ""),
            ),
        )
      )
        projectStatus = "conflict";
      for (const [event, name] of Object.entries(events)) {
        const matches = related.filter(
          (hook) =>
            hook.sourcePath === file &&
            hook.eventName === name &&
            hook.command === expected[event][0].hooks[0].command,
        );
        const hook = matches[0];
        if (matches.length !== 1) {
          projectStatus =
            matches.length > 1
              ? "conflict"
              : priority[projectStatus] < priority.unknown
                ? "unknown"
                : projectStatus;
          trusted.delete(event);
        } else if (!hook.enabled) {
          if (priority[projectStatus] < priority.disabled)
            projectStatus = "disabled";
          trusted.delete(event);
        } else if (hook.trustStatus !== "trusted") {
          if (priority[projectStatus] < priority.untrusted)
            projectStatus = "untrusted";
          trusted.delete(event);
        }
      }
    } else trusted.clear();
    if (projectStatus !== "ready")
      issues.push({ id: project.id, status: projectStatus });
    if (priority[projectStatus] > priority[status]) status = projectStatus;
  }
  return { status, trusted: trusted.size, issues };
}
async function diagnose(options) {
  const { provider, projects, file, exe, receiver, installed, executable } =
    options;
  if (
    !["codex", "claude"].includes(provider) ||
    !Array.isArray(projects) ||
    !path.isAbsolute(file) ||
    !path.isAbsolute(exe) ||
    !path.isAbsolute(receiver)
  )
    return { status: "invalid", count: 0, trusted: 0, issues: [] };
  const expected = settings(exe, receiver, provider, true).hooks;
  const common = inspect(file, expected, true);
  const result = {
    status: common.status,
    count: common.count,
    trusted: 0,
    issues: [],
  };
  for (const project of projects) {
    if (
      typeof project.id !== "string" ||
      typeof project.path !== "string" ||
      !path.isAbsolute(project.path)
    ) {
      result.issues.push({ id: project.id, status: "invalid" });
      continue;
    }
    for (const local of localFiles(provider, project.path, file)) {
      const value = inspect(local, expected, false);
      if (value.status !== "ready") {
        result.issues.push({ id: project.id, status: value.status });
        break;
      }
    }
  }
  if (result.status === "invalid" || result.status === "conflict")
    return result;
  if (result.issues.length) {
    result.status = result.issues.some((issue) => issue.status === "invalid")
      ? "invalid"
      : result.issues.some((issue) => issue.status === "conflict")
        ? "conflict"
        : "disabled";
    return result;
  }
  if (result.status === "disabled") return result;
  if (!installed) {
    result.status = "uninstalled";
    return result;
  }
  if (result.count !== 4) {
    result.status = "missing";
    return result;
  }
  if (provider === "claude") return result;
  if (
    !projects.length ||
    typeof executable !== "string" ||
    !path.isAbsolute(executable)
  ) {
    result.status = "unknown";
    return result;
  }
  try {
    Object.assign(
      result,
      classifyHooks(
        await listHooks(executable, file, projects),
        projects,
        file,
        expected,
      ),
    );
  } catch {
    result.status = "unknown";
  }
  return result;
}
module.exports = { diagnose, classifyHooks };
