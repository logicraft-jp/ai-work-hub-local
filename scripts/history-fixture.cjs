"use strict";
const { _electron } = require("playwright"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { randomUUID } = require("node:crypto");
const root = fs.mkdtempSync("/private/tmp/hub-search-"),
  dir = root + "/data",
  first = root + "/北風商店",
  nested = first + "/src",
  second = root + "/秋色デザイン",
  third = root + "/春の便り",
  codex = root + "/codex",
  claude = root + "/claude",
  cli = root + "/fake";
for (const folder of [first + "/.git", nested, second, third, codex, claude])
  fs.mkdirSync(folder, { recursive: true });
const rows = [
  {
    id: "demo-a",
    cwd: nested,
    updatedAt: Date.now() / 1000,
    name: "在庫表示の見直し",
    preview: "SECRET_TEXT",
  },
  { id: "demo-b", cwd: second, updatedAt: Date.now() / 1000 - 86400 * 40 },
  { id: "demo-c", cwd: third, updatedAt: Date.now() / 1000 - 86400 * 2 },
];
fs.writeFileSync(
  cli,
  `#!${process.execPath}
require("readline").createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(!m.id)return;
const result=m.method==="initialize"?{}:{data:m.params.archived?[]:${JSON.stringify(rows)},nextCursor:null};console.log(JSON.stringify({id:m.id,result}))})`,
  { mode: 0o700 },
);
const id = randomUUID(),
  project = claude + "/projects/" + first.replace(/[^a-z0-9]/gi, "-");
fs.mkdirSync(project, { recursive: true });
fs.writeFileSync(
  project + "/" + id + ".jsonl",
  JSON.stringify({
    type: "user",
    sessionId: id,
    cwd: first,
    message: { role: "user", content: "SECRET_TEXT" },
    timestamp: new Date().toISOString(),
    uuid: randomUUID(),
  }) + "\n",
);
const executablePath = path.resolve(
  process.env.AWH_APP || "dist/AI Work Hub Local.app",
  "Contents/MacOS/AI Work Hub Local",
);
const env = {
  ...process.env,
  AWH_LOCAL_DIR: dir,
  AWH_LOCAL_NO_SCAN: "1",
  AWH_CODEX_EXECUTABLE: cli,
  AWH_CODEX_HOME: codex,
  AWH_CLAUDE_CONFIG_DIR: claude,
};
module.exports = { root, dir, first, second, third, env, executablePath };
