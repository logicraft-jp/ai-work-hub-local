"use strict";
// Adapted from the readonly Codex/Claude adapters.
const { spawn, execFile } = require("node:child_process");
const { realpathSync, statSync } = require("node:fs");
const { homedir } = require("node:os");
const { join, isAbsolute } = require("node:path");
const { pathToFileURL } = require("node:url");
const CODEX =
  "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex";
const { codexMetadata } = require("./session-metadata.cjs");
const MAX = 8 * 1024 * 1024;
function scope(path) {
  if (typeof path !== "string" || !isAbsolute(path))
    throw Error("COLLECT_SCOPE_INVALID");
  const dir = realpathSync(path);
  if (!statSync(dir).isDirectory()) throw Error("COLLECT_SCOPE_INVALID");
  return dir;
}
function validId(id) {
  return (
    typeof id === "string" &&
    id.length > 0 &&
    id.length <= 1000 &&
    !/[\x00-\x1f\x7f]/.test(id)
  );
}
function title(value) {
  return typeof value === "string" && value.trim() && value.length <= 500
    ? value
    : undefined;
}
function safeEnv(config, provider) {
  return {
    PATH: "/Library/Developer/CommandLineTools/usr/bin:/usr/bin:/bin:/usr/sbin:/sbin",
    HOME: homedir(),
    DEVELOPER_DIR: "/Library/Developer/CommandLineTools",
    LANG: "en_US.UTF-8",
    ELECTRON_RUN_AS_NODE: "1",
    ...(provider === "codex"
      ? { CODEX_HOME: config }
      : {
          CLAUDE_CONFIG_DIR: config,
          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        }),
  };
}
class Rpc {
  constructor(executable, cwd, config) {
    this.sequence = 0;
    this.pending = new Map();
    this.buffer = "";
    this.failure = null;
    this.child = spawn(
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
      { cwd, env: safeEnv(config, "codex"), stdio: ["pipe", "pipe", "pipe"] },
    );
    this.child.stderr.resume();
    this.child.stdin.on("error", () => this.fail("CODEX_PROCESS_FAILED"));
    this.child.once("error", () => this.fail("CODEX_UNAVAILABLE"));
    this.closed = new Promise((resolve) =>
      this.child.once("close", () => {
        this.fail("CODEX_PROCESS_EXITED");
        resolve();
      }),
    );
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk) => {
      this.buffer += chunk;
      if (Buffer.byteLength(this.buffer) > MAX) {
        this.fail("CODEX_OUTPUT_LIMIT");
        this.child.kill();
        return;
      }
      let at;
      while ((at = this.buffer.indexOf("\n")) >= 0) {
        const line = this.buffer.slice(0, at);
        this.buffer = this.buffer.slice(at + 1);
        if (!line.trim()) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          this.fail("CODEX_INVALID_RESPONSE");
          continue;
        }
        if (msg.id === undefined && msg.method) continue;
        const p = this.pending.get(msg.id);
        if (!p || msg.method) {
          this.fail("CODEX_INVALID_RESPONSE");
          continue;
        }
        clearTimeout(p.timer);
        this.pending.delete(msg.id);
        if (msg.error || !("result" in msg))
          p.reject(Error("CODEX_REQUEST_FAILED"));
        else p.resolve(msg.result);
      }
    });
  }
  fail(code) {
    this.failure ||= code;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(Error(code));
    }
    this.pending.clear();
  }
  request(method, params) {
    if (this.failure) return Promise.reject(Error(this.failure));
    return new Promise((resolve, reject) => {
      const id = ++this.sequence;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(Error("CODEX_TIMEOUT"));
      }, 15000);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify({ id, method, params }) + "\n");
    });
  }
  async close() {
    this.child.stdin.end();
    this.child.kill();
    const timer = setTimeout(() => this.child.kill("SIGKILL"), 500);
    await this.closed;
    clearTimeout(timer);
  }
}
async function codexList(cwd, options) {
  const rpc = new Rpc(
    options.executable || process.env.AWH_CODEX_EXECUTABLE || CODEX,
    cwd,
    options.config || process.env.AWH_CODEX_HOME || join(homedir(), ".codex"),
  );
  const items = new Map();
  try {
    await rpc.request("initialize", {
      clientInfo: { name: "ai_work_hub_local_readonly", version: "0.1.0" },
      capabilities: { experimentalApi: true },
    });
    rpc.child.stdin.write('{"method":"initialized","params":{}}\n');
    for (const archived of [false, true]) {
      let cursor = null;
      const seen = new Set();
      do {
        const data = await rpc.request("thread/list", {
          cwd,
          archived,
          limit: 100,
          useStateDbOnly: true,
          modelProviders: [],
          sourceKinds: [
            "cli",
            "vscode",
            "exec",
            "appServer",
            "subAgent",
            "subAgentReview",
            "subAgentCompact",
            "subAgentThreadSpawn",
            "subAgentOther",
            "unknown",
          ],
          ...(cursor ? { cursor } : {}),
        });
        if (
          !data ||
          !Array.isArray(data.data) ||
          data.data.length > 100 ||
          !(data.nextCursor === null || validId(data.nextCursor))
        )
          throw Error("CODEX_INVALID_RESPONSE");
        for (const row of data.data) {
          if (
            !validId(row.id) ||
            typeof row.cwd !== "string" ||
            scope(row.cwd) !== cwd
          )
            throw Error("CODEX_SCOPE_MISMATCH");
          const item = {
            id: row.id,
            ...codexMetadata(row),
            title: title(row.name),
            updatedAt: Number.isFinite(row.updatedAt)
              ? row.updatedAt * 1000
              : null,
            archived,
          };
          if (
            items.has(item.id) &&
            JSON.stringify(items.get(item.id)) !== JSON.stringify(item)
          )
            throw Error("CODEX_INVENTORY_CHANGED");
          items.set(item.id, item);
        }
        cursor = data.nextCursor;
        if (cursor && (seen.has(cursor) || seen.size >= 10000))
          throw Error("CODEX_CURSOR_INVALID");
        seen.add(cursor);
      } while (cursor);
    }
    return [...items.values()];
  } finally {
    await rpc.close();
  }
}
const claudeWorker = String.raw`
let input=''; for await (const c of process.stdin) input+=c;
try {
 const o=JSON.parse(input), sdk=await import(o.sdk), fs=await import('node:fs');
 const rows=await sdk.listSessions({dir:o.cwd,includeWorktrees:false,includeProgrammatic:true,limit:50,offset:o.offset});
 if(!Array.isArray(rows)||rows.length>50)throw Error();
 const items=[];
 for(const r of rows){
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(r.sessionId)||r.cwd && fs.realpathSync(r.cwd)!==o.cwd)throw Error();
  items.push({id:r.sessionId,title:typeof r.customTitle==='string'&&r.customTitle.trim()&&r.customTitle.length<=500?r.customTitle:undefined,updatedAt:Number.isFinite(r.lastModified)?r.lastModified:null,archived:r.archived??null});
  for(const a of await sdk.listSubagents(r.sessionId,{dir:o.cwd})){
   if(typeof a!=='string'||!/^[a-zA-Z0-9_-]{1,200}$/.test(a))throw Error();
   items.push({id:JSON.stringify([r.sessionId,a]),parentId:r.sessionId,kind:'subagent',updatedAt:null,archived:null});
  }
 }
 process.stdout.write(JSON.stringify({count:rows.length,items}));
} catch { process.exitCode=1; }
`;
async function claudeList(cwd, options) {
  const sdk = options.sdk || require.resolve("@anthropic-ai/claude-agent-sdk");
  const config =
    options.config ||
    process.env.AWH_CLAUDE_CONFIG_DIR ||
    join(homedir(), ".claude");
  const result = new Map();
  for (let offset = 0; offset < 400000; offset += 40) {
    const page = await new Promise((resolve, reject) => {
      const child = execFile(
        "/usr/bin/sandbox-exec",
        [
          "-p",
          "(version 1)(allow default)(deny network*)",
          options.node || process.env.AWH_NODE_EXECUTABLE || process.execPath,
          "--input-type=module",
          "--eval",
          claudeWorker,
        ],
        { cwd, env: safeEnv(config, "claude"), timeout: 30000, maxBuffer: MAX },
        (error, stdout) => {
          if (error) return reject(Error("CLAUDE_INVENTORY_FAILED"));
          try {
            const p = JSON.parse(stdout);
            if (!Number.isInteger(p.count) || !Array.isArray(p.items))
              throw Error();
            resolve(p);
          } catch {
            reject(Error("CLAUDE_INVALID_RESPONSE"));
          }
        },
      );
      child.stdin.end(
        JSON.stringify({ sdk: pathToFileURL(sdk).href, cwd, offset }),
      );
    });
    let added = 0;
    for (const item of page.items) {
      if (!validId(item.id)) throw Error("CLAUDE_INVALID_RESPONSE");
      if (!result.has(item.id)) {
        result.set(item.id, item);
        added++;
      }
    }
    if (page.count < 50) return [...result.values()];
    if (!added) throw Error("CLAUDE_INVENTORY_CHANGED");
  }
  throw Error("CLAUDE_INVENTORY_LIMIT");
}
async function list(provider, path, options = {}) {
  const cwd = scope(path);
  if (provider === "codex") return codexList(cwd, options);
  if (provider === "claude") return claudeList(cwd, options);
  throw Error("COLLECT_PROVIDER_INVALID");
}
module.exports = { list };

function cancelled(signal) {
  if (signal?.aborted) throw Error("HISTORY_CANCELLED");
}
function historyConfig(provider, options) {
  return (
    options.config ||
    (provider === "codex"
      ? process.env.AWH_CODEX_HOME
      : process.env.AWH_CLAUDE_CONFIG_DIR) ||
    (process.env.AWH_LOCAL_DIR
      ? join(
          process.env.AWH_LOCAL_DIR,
          provider === "codex" ? "codex-home" : "claude-config",
        )
      : join(homedir(), provider === "codex" ? ".codex" : ".claude"))
  );
}
function historyItem(row, provider, archived) {
  const id = provider === "codex" ? row?.id : row?.sessionId;
  const cwd = row?.cwd;
  if (
    typeof id !== "string" ||
    !/^[a-zA-Z0-9_-]{1,200}$/.test(id) ||
    (provider === "claude" &&
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
        id,
      )) ||
    typeof cwd !== "string" ||
    !isAbsolute(cwd) ||
    cwd.length > 4096 ||
    /[\x00-\x1f\x7f]/.test(cwd)
  )
    return null;
  const raw = provider === "codex" ? row.updatedAt * 1000 : row.lastModified;
  const date =
    typeof (provider === "codex" ? row.updatedAt : row.lastModified) ===
      "number" &&
    Number.isFinite(raw) &&
    raw >= 0 &&
    Number.isFinite(new Date(raw).getTime())
      ? raw
      : null;
  return {
    id,
    ...(provider === "codex" ? codexMetadata(row) : {}),
    path: cwd,
    updatedAt: date,
    archived: typeof archived === "boolean" ? archived : null,
    title: title(provider === "codex" ? row.name : row.customTitle),
  };
}
async function codexHistory(options) {
  cancelled(options.signal);
  const rpc = new Rpc(
    options.executable || process.env.AWH_CODEX_EXECUTABLE || CODEX,
    "/",
    historyConfig("codex", options),
  );
  const abort = () => {
    rpc.fail("HISTORY_CANCELLED");
    rpc.child.kill();
  };
  options.signal?.addEventListener("abort", abort, { once: true });
  const items = new Map();
  try {
    cancelled(options.signal);
    await rpc.request("initialize", {
      clientInfo: { name: "ai_work_hub_history", version: "0.4.0" },
      capabilities: { experimentalApi: true },
    });
    rpc.child.stdin.write('{"method":"initialized","params":{}}\n');
    for (const archived of [false, true]) {
      let cursor;
      const seen = new Set();
      do {
        cancelled(options.signal);
        const data = await rpc.request("thread/list", {
          archived,
          limit: 100,
          useStateDbOnly: true,
          modelProviders: [],
          sourceKinds: [
            "cli",
            "vscode",
            "exec",
            "appServer",
            "subAgent",
            "subAgentReview",
            "subAgentCompact",
            "subAgentThreadSpawn",
            "subAgentOther",
            "unknown",
          ],
          ...(cursor ? { cursor } : {}),
        });
        if (
          !data ||
          !Array.isArray(data.data) ||
          data.data.length > 100 ||
          !(data.nextCursor === null || validId(data.nextCursor))
        )
          throw Error("CODEX_INVALID_RESPONSE");
        for (const row of data.data) {
          const item = historyItem(row, "codex", archived);
          if (!item) continue;
          const prior = items.get(item.id);
          if (!prior || (item.updatedAt ?? -1) >= (prior.updatedAt ?? -1))
            items.set(item.id, item);
        }
        cursor = data.nextCursor;
        if (cursor && (seen.has(cursor) || seen.size >= 10000))
          throw Error("CODEX_CURSOR_INVALID");
        seen.add(cursor);
      } while (cursor);
    }
    cancelled(options.signal);
    return [...items.values()];
  } finally {
    options.signal?.removeEventListener("abort", abort);
    await rpc.close();
  }
}
const claudeHistoryWorker = String.raw`
let input=''; for await (const c of process.stdin) input+=c;
try {
 const o=JSON.parse(input),sdk=await import(o.sdk);
 const rows=await sdk.listSessions({includeWorktrees:false,includeProgrammatic:true,limit:50,offset:o.offset});
 if(!Array.isArray(rows)||rows.length>50)throw Error();
 const items=rows.map(value=>{const r=value??{};return {sessionId:r.sessionId,cwd:r.cwd,customTitle:typeof r.customTitle==='string'&&r.customTitle.length<=500?r.customTitle:undefined,lastModified:r.lastModified,archived:typeof r.archived==='boolean'?r.archived:null}});
 process.stdout.write(JSON.stringify({count:rows.length,items}));
} catch {process.exitCode=1;}
`;
async function claudeHistory(options) {
  cancelled(options.signal);
  const sdk = options.sdk || require.resolve("@anthropic-ai/claude-agent-sdk");
  const result = new Map(),
    seen = new Set();
  for (let offset = 0; offset < 400000; offset += 40) {
    cancelled(options.signal);
    const page = await new Promise((resolve, reject) => {
      const child = execFile(
        "/usr/bin/sandbox-exec",
        [
          "-p",
          "(version 1)(allow default)(deny network*)",
          options.node || process.env.AWH_NODE_EXECUTABLE || process.execPath,
          "--input-type=module",
          "--eval",
          claudeHistoryWorker,
        ],
        {
          cwd: "/",
          env: safeEnv(historyConfig("claude", options), "claude"),
          timeout: 30000,
          maxBuffer: MAX,
        },
        (error, stdout) => {
          options.signal?.removeEventListener("abort", abort);
          if (options.signal?.aborted)
            return reject(Error("HISTORY_CANCELLED"));
          if (error) return reject(Error("CLAUDE_INVENTORY_FAILED"));
          try {
            const p = JSON.parse(stdout);
            if (
              !Number.isInteger(p.count) ||
              p.count < 0 ||
              p.count > 50 ||
              !Array.isArray(p.items) ||
              p.items.length !== p.count
            )
              throw Error();
            resolve(p);
          } catch {
            reject(Error("CLAUDE_INVALID_RESPONSE"));
          }
        },
      );
      const abort = () => child.kill();
      options.signal?.addEventListener("abort", abort, { once: true });
      if (options.signal?.aborted) abort();
      child.stdin.on("error", () => {});
      child.stdin.end(JSON.stringify({ sdk: pathToFileURL(sdk).href, offset }));
    });
    const fingerprint = JSON.stringify(
      page.items.map((r) => [r?.sessionId, r?.cwd, r?.lastModified]),
    );
    if (page.count === 50 && seen.has(fingerprint))
      throw Error("CLAUDE_INVENTORY_CHANGED");
    seen.add(fingerprint);
    for (const row of page.items) {
      const item = historyItem(row, "claude", row?.archived);
      if (!item) continue;
      const prior = result.get(item.id);
      if (!prior || (item.updatedAt ?? -1) >= (prior.updatedAt ?? -1))
        result.set(item.id, item);
    }
    if (page.count < 50) {
      cancelled(options.signal);
      return [...result.values()];
    }
  }
  throw Error("CLAUDE_INVENTORY_LIMIT");
}
async function history(provider, options = {}) {
  cancelled(options.signal);
  if (provider === "codex") return codexHistory(options);
  if (provider === "claude") return claudeHistory(options);
  throw Error("COLLECT_PROVIDER_INVALID");
}
module.exports.history = history;

function codexPromptText(item) {
  if (!Array.isArray(item.content)) return null;
  const text = item.content
    .filter((x) => x.type === "text" && typeof x.text === "string")
    .map((x) => x.text)
    .join("\n");
  return text.trim() && Buffer.byteLength(text) <= MAX ? text : null;
}
// Read only on explicit detail access. Never add prompt text to inventory rows.
async function codexLastPrompt(session, options = {}) {
  if (
    !session ||
    session.provider !== "codex" ||
    session.namespace !== "codex" ||
    session.kind === "subagent" ||
    !validId(session.nativeId)
  )
    return null;
  let rpc;
  let timer;
  try {
    const cwd = scope(session.folder);
    rpc = new Rpc(
      options.executable || process.env.AWH_CODEX_EXECUTABLE || CODEX,
      cwd,
      historyConfig("codex", options),
    );
    timer = setTimeout(() => {
      rpc.fail("CODEX_TIMEOUT");
      rpc.child.kill();
    }, 20000);
    await rpc.request("initialize", {
      clientInfo: { name: "ai_work_hub_local_readonly", version: "0.1.0" },
      capabilities: { experimentalApi: true },
    });
    rpc.child.stdin.write('{"method":"initialized","params":{}}\n');
    const { thread } = await rpc.request("thread/read", {
      threadId: session.nativeId,
      includeTurns: false,
    });
    if (
      thread?.id !== session.nativeId ||
      scope(thread.cwd) !== cwd ||
      codexMetadata(thread).kind === "subagent"
    )
      return null;
    if (thread.historyMode === "legacy" || !thread.historyMode) {
      const loaded = await rpc.request("thread/read", {
        threadId: session.nativeId,
        includeTurns: true,
      });
      if (
        loaded.thread?.id !== session.nativeId ||
        scope(loaded.thread.cwd) !== cwd
      )
        return null;
      for (const turn of loaded.thread.turns.toReversed()) {
        for (const item of turn.items.toReversed()) {
          if (item.type !== "userMessage") continue;
          return codexPromptText(item);
        }
      }
      return null;
    }
    let cursor = null;
    const seen = new Set();
    for (let page = 0; page < 100; page++) {
      const result = await rpc.request("thread/items/list", {
        threadId: session.nativeId,
        limit: 100,
        sortDirection: "desc",
        cursor,
      });
      if (!Array.isArray(result.data)) return null;
      for (const entry of result.data) {
        const item = entry.item;
        if (item?.type !== "userMessage") continue;
        return codexPromptText(item);
      }
      if (!result.nextCursor) return null;
      if (seen.has(result.nextCursor)) return null;
      seen.add(result.nextCursor);
      cursor = result.nextCursor;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (rpc) await rpc.close();
  }
}
module.exports.codexLastPrompt = codexLastPrompt;
