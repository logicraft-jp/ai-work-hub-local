const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { list } = require("../src/collect.cjs");
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "awh-collect-"));
  const cwd = fs.realpathSync(dir);
  return { dir, cwd };
}
test("Codex pages active/archive and only returns explicit names", async () => {
  const { dir, cwd } = fixture();
  const executable = path.join(dir, "codex");
  fs.writeFileSync(
    executable,
    `#!${process.execPath}\nconst readline=require('node:readline');readline.createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(!m.id)return;const result=m.method==='initialize'?{}:m.params.archived?{data:[],nextCursor:null}:m.params.cursor?{data:[{id:'child',cwd:${JSON.stringify(cwd)},preview:'SECRET',name:'後着名',updatedAt:22}],nextCursor:null}:{data:[{id:'parent',cwd:${JSON.stringify(cwd)},preview:'SECRET',updatedAt:21}],nextCursor:'next'};console.log(JSON.stringify({id:m.id,result}));});`,
    { mode: 0o700 },
  );
  try {
    const rows = await list("codex", cwd, { executable, config: dir });
    assert.equal(rows.length, 2);
    assert.equal(rows[0].title, undefined);
    assert.equal(rows[1].title, "後着名");
    assert.equal(JSON.stringify(rows).includes("SECRET"), false);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
test("Codex scope escape fails entire inventory", async () => {
  const { dir, cwd } = fixture();
  const executable = path.join(dir, "codex");
  fs.writeFileSync(
    executable,
    `#!${process.execPath}\nrequire('node:readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(m.id)console.log(JSON.stringify({id:m.id,result:m.method==='initialize'?{}:{data:[{id:'outside',cwd:'/private/tmp'}],nextCursor:null}}));});`,
    { mode: 0o700 },
  );
  try {
    await assert.rejects(
      list("codex", cwd, { executable, config: dir }),
      /SCOPE_MISMATCH/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
test("Claude customTitle only, individual subagent identity, scoped options", async () => {
  const { dir, cwd } = fixture();
  const sdk = path.join(dir, "sdk.mjs");
  fs.writeFileSync(
    sdk,
    `export async function listSessions(o){if(o.includeWorktrees!==false||o.dir!==${JSON.stringify(cwd)})throw Error();return [{sessionId:'11111111-1111-4111-8111-111111111111',cwd:o.dir,summary:'SECRET',customTitle:'レビュー',lastModified:44}];}export async function listSubagents(){return ['agent-a'];}`,
  );
  try {
    const rows = await list("claude", cwd, { sdk, config: dir });
    assert.equal(rows.length, 2);
    assert.notEqual(rows[0].id, rows[1].id);
    assert.equal(rows[1].parentId, rows[0].id);
    assert.equal(JSON.stringify(rows).includes("SECRET"), false);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
test("invalid provider and relative scope rejected", async () => {
  await assert.rejects(list("codex", "relative"), /SCOPE_INVALID/);
  await assert.rejects(list("other", "/private/tmp"), /PROVIDER_INVALID/);
});

test("Codex inventory retains explicit kind and immediate subagent parent only", async () => {
  const { dir, cwd } = fixture(),
    executable = path.join(dir, "codex");
  const rows = [
    {
      id: "child",
      source: {
        subAgent: { thread_spawn: { parent_thread_id: "parent", depth: 2 } },
      },
    },
    {
      id: "child-new",
      source: { subagent: "review" },
      parentThreadId: "immediate-parent",
    },
    { id: "command", source: "exec" },
    {
      id: "conversation",
      source: "vscode",
      parentThreadId: "untrusted-parent",
    },
    { id: "unknown", source: "unknown", parentThreadId: "untrusted-parent" },
    {
      id: "bad-parent",
      source: { subagent: "review" },
      parentThreadId: "SECRET BODY",
    },
    { id: "other", source: { subAgent: { other: "unlinked" } } },
  ].map((row) => ({ ...row, cwd, preview: "SECRET BODY", updatedAt: 1 }));
  fs.writeFileSync(
    executable,
    `#!${process.execPath}\nrequire('node:readline').createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id)console.log(JSON.stringify({id:m.id,result:m.method==='initialize'?{}:{data:m.params.archived?[]:${JSON.stringify(rows)},nextCursor:null}}));});`,
    { mode: 0o700 },
  );
  try {
    const actual = await list("codex", cwd, { executable, config: dir });
    assert.equal(actual[0].kind, "subagent");
    assert.equal(actual[0].parentId, "parent");
    assert.equal(actual[1].parentId, "immediate-parent");
    assert.equal(actual[2].kind, "exec");
    assert.equal(actual[3].kind, "normal");
    assert(!Object.hasOwn(actual[3], "parentId"));
    assert(!Object.hasOwn(actual[4], "kind"));
    assert(!Object.hasOwn(actual[4], "parentId"));
    assert.equal(actual[5].kind, "subagent");
    assert.equal(actual[6].kind, "subagent");
    assert(!Object.hasOwn(actual[6], "parentId"));
    assert(!Object.hasOwn(actual[5], "parentId"));
    assert(!JSON.stringify(actual).includes("SECRET BODY"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
