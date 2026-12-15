"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  net = require("node:net");
const { randomUUID } = require("node:crypto");
const {
  resolveProject,
  within,
  temporary,
  hash,
  hideList,
} = require("./project-search.cjs");
const { rootFor } = require("./discovery.cjs");
const socketFile = (dir) => path.join(dir, "invite.sock");
const enabled = (dir) => !fs.existsSync(path.join(dir, "invites-off"));
function setEnabled(dir, value) {
  const file = path.join(dir, "invites-off");
  if (value) fs.rmSync(file, { force: true });
  else if (enabled(dir))
    fs.writeFileSync(file, "", { flag: "wx", mode: 0o600 });
}
async function candidate(dir, cwd, projects) {
  if (
    !enabled(dir) ||
    rootFor(dir)?.mode !== "registered" ||
    typeof cwd !== "string" ||
    cwd.length > 4096 ||
    !path.isAbsolute(cwd)
  )
    return null;
  const loc = await resolveProject(cwd);
  if (
    !loc ||
    path.resolve(cwd) !== loc.real ||
    temporary.some((p) => within(loc.real, p)) ||
    projects.some(
      (p) => within(loc.real, p.path) || within(loc.root, p.path),
    ) ||
    hideList(dir).load().has(hash(loc.root))
  )
    return null;
  return loc.root;
}
function send(dir, message) {
  return new Promise((resolve) => {
    const socket = net.createConnection(socketFile(dir));
    const done = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(250, () => done("offline"));
    socket.once("error", () => done("offline"));
    socket.once("close", () => resolve("offline"));
    socket.once("connect", () => socket.write(JSON.stringify(message) + "\n"));
    socket.once("data", (buf) => done(buf.toString()));
  });
}
async function invite(dir, provider, input, projects) {
  if (
    input?.hook_event_name !== "SessionStart" ||
    input.agent_id ||
    input.parent_session_id ||
    !["startup", "resume", undefined, null].includes(input.source)
  )
    return null;
  try {
    const root = await candidate(dir, input.cwd, projects);
    if (!root) return null;
    const ticket = input.session_id
      ? hash(JSON.stringify([provider, input.session_id, root]))
      : randomUUID();
    const result = await send(dir, { root, provider, ticket });
    if (result === "ignore") return null;
    const skill = provider === "codex" ? "$ai-work-hub" : "/ai-work-hub";
    const hint =
      require("./skill-install.cjs").status(provider) === "ready"
        ? skill + " で「このプロジェクトを登録」と依頼できます。"
        : "Hub の「連携状況」からフォルダを登録できます。";
    return {
      systemMessage:
        "AI Work Hub 未登録の作業場所です。" +
        (result === "ok" ? "Hub で登録・スキップ・非表示を選べます。" : "") +
        hint,
    };
  } catch {
    return null;
  }
}
function inbox(dir, db, notify) {
  const pending = new Map(),
    seen = new Set(),
    file = socketFile(dir);
  let stopped = false;
  function prune(projects) {
    for (const [id, row] of pending)
      if (
        !enabled(dir) ||
        Date.now() - row.time > 3600000 ||
        projects.some((p) => within(row.root, p.path)) ||
        hideList(dir).load().has(hash(row.root))
      )
        pending.delete(id);
  }
  function first(projects) {
    try {
      prune(projects);
      const item = pending.values().next().value;
      return item ? { ...item, count: pending.size } : null;
    } catch {
      return null;
    }
  }
  async function receive({ root, provider, ticket }) {
    if (
      stopped ||
      !["codex", "claude"].includes(provider) ||
      typeof ticket !== "string" ||
      !/^[a-f0-9-]{36,64}$/.test(ticket) ||
      seen.has(ticket)
    )
      return "ignore";
    const projects = db.snapshot().projects;
    if (!root || (await candidate(dir, root, projects)) !== root || stopped)
      return "ignore";
    prune(projects);
    if (seen.has(ticket)) return "ignore";
    seen.add(ticket);
    if (seen.size > 1024) seen.delete(seen.values().next().value);
    if ([...pending.values()].some((r) => r.root === root)) return "ok";
    if (pending.size >= 20) pending.delete(pending.keys().next().value);
    const id = randomUUID();
    pending.set(id, { id, root, provider, time: Date.now() });
    notify();
    return "ok";
  }
  const server = net.createServer((socket) => {
    let body = "";
    socket.on("error", () => {});
    socket.setTimeout(1200, () => socket.destroy());
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      body += chunk;
      if (body.length > 8500) return socket.destroy();
      if (!body.includes("\n")) return;
      socket.pause();
      try {
        receive(JSON.parse(body))
          .then((reply) => socket.end(reply))
          .catch(() => socket.destroy());
      } catch {
        socket.destroy();
      }
    });
  });
  server.on("error", () => {});
  try {
    if (Buffer.byteLength(file) < 103) {
      if (fs.existsSync(file) && fs.lstatSync(file).isSocket())
        fs.unlinkSync(file);
      if (!fs.existsSync(file))
        server.listen(file, () => {
          try {
            fs.chmodSync(file, 0o600);
          } catch {
            server.close();
          }
        });
    }
  } catch {}
  async function decide(id, choice) {
    const item = pending.get(id);
    if (!item || !["register", "skip", "hide"].includes(choice)) throw Error();
    if (choice !== "skip") {
      const root = await candidate(dir, item.root, db.snapshot().projects);
      if (!root || root !== item.root || pending.get(id) !== item) {
        pending.delete(id);
        notify();
        throw Error();
      }
      if (choice === "register")
        db.action("importProjects", { groups: [{ path: root, items: [] }] });
      else {
        const hidden = hideList(dir),
          list = hidden.load();
        list.add(hash(root));
        hidden.write(list);
      }
    }
    pending.delete(id);
    notify();
    if (choice === "register") return item.root;
  }
  return {
    first,
    decide,
    clear() {
      pending.clear();
    },
    close() {
      stopped = true;
      pending.clear();
      server.close();
    },
  };
}
module.exports = { enabled, setEnabled, inbox, invite, candidate };
