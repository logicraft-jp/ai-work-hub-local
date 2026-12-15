"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { history } = require("../src/collect.cjs");
function fixture(t) {
  const dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "awh-history-")),
  );
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function codex(dir, body) {
  const file = path.join(dir, "codex");
  fs.writeFileSync(
    file,
    `#!${process.execPath}\nconst readline=require('node:readline');readline.createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(!m.id)return;if(m.method==='initialize'){console.log(JSON.stringify({id:m.id,result:{}}));return;} ${body}\n});`,
    { mode: 0o700 },
  );
  return file;
}
function sdk(dir, source) {
  const file = path.join(dir, "sdk.mjs");
  fs.writeFileSync(file, source);
  return file;
}
const uuid = (n) => "11111111-1111-4111-8111-" + String(n).padStart(12, "0");
test("Codex history scans all active and archived pages without retaining body fields", async (t) => {
  const dir = fixture(t),
    executable = codex(
      dir,
      `if('cwd' in m.params||m.params.useStateDbOnly!==true||m.params.modelProviders.length!==0)throw Error();const result=m.params.archived?{data:[{id:'archived',cwd:'/deleted/project',updatedAt:6,name:'Saved name'}],nextCursor:null}:m.params.cursor?{data:[{id:'valid',cwd:'/work/b',updatedAt:3,name:'New name'},{id:'missing-cwd',updatedAt:1},{id:'relative',cwd:'relative',updatedAt:1},{id:'bad-id/',cwd:'/work/b'},{id:'bad-date',cwd:'/work/c',updatedAt:'25'}],nextCursor:null}:{data:[{id:'valid',cwd:'/work/a',updatedAt:2,preview:'SECRET_BODY'},{id:'unnamed',cwd:'/work/a',updatedAt:4,summary:'SECRET_BODY'}],nextCursor:'next'};console.log(JSON.stringify({id:m.id,result}));`,
    );
  const rows = await history("codex", { executable, config: dir });
  assert.equal(rows.length, 4);
  assert.equal(rows.find((r) => r.id === "valid").path, "/work/b");
  assert.equal(rows.find((r) => r.id === "valid").updatedAt, 3000);
  assert.equal(rows.find((r) => r.id === "archived").archived, true);
  assert.equal(rows.find((r) => r.id === "unnamed").title, undefined);
  assert.equal(rows.find((r) => r.id === "bad-date").updatedAt, null);
  assert(!JSON.stringify(rows).includes("SECRET_BODY"));
  for (const r of rows)
    assert.deepEqual(Object.keys(r).sort(), [
      "archived",
      "id",
      "path",
      "title",
      "updatedAt",
    ]);
});
test("Codex history rejects a repeating cursor", async (t) => {
  const dir = fixture(t),
    executable = codex(
      dir,
      `console.log(JSON.stringify({id:m.id,result:{data:[],nextCursor:'repeat'}}));`,
    );
  await assert.rejects(
    history("codex", { executable, config: dir }),
    /CURSOR_INVALID/,
  );
});
test("Claude history omits dir, pages across projects and discards prompt-derived fields", async (t) => {
  const dir = fixture(t),
    module = sdk(
      dir,
      `export async function listSessions(o){if('dir' in o||o.includeWorktrees!==false||o.includeProgrammatic!==true)throw Error();if(o.offset===0)return Array.from({length:50},(_,i)=>({sessionId:'11111111-1111-4111-8111-'+String(i).padStart(12,'0'),cwd:'/work/'+i,lastModified:i+1,summary:'SECRET_BODY',firstPrompt:'SECRET_BODY',customTitle:i===0?'Explicit name':undefined}));if(o.offset===40)return [{sessionId:'${uuid(49)}',cwd:'/work/49',lastModified:50},{sessionId:'${uuid(50)}',cwd:'/deleted/project',lastModified:51,archived:true},{sessionId:'${uuid(51)}',lastModified:52},{sessionId:'not-uuid',cwd:'/work/error'},{sessionId:'${uuid(52)}',cwd:'/work/c',lastModified:Infinity}];throw Error()}`,
    );
  const rows = await history("claude", { sdk: module, config: dir });
  assert.equal(rows.length, 52);
  assert.equal(rows[0].title, "Explicit name");
  assert.equal(rows.find((r) => r.id === uuid(52)).updatedAt, null);
  assert.equal(rows.find((r) => r.id === uuid(50)).archived, true);
  assert(!JSON.stringify(rows).includes("SECRET_BODY"));
  for (const r of rows)
    assert.deepEqual(Object.keys(r).sort(), [
      "archived",
      "id",
      "path",
      "title",
      "updatedAt",
    ]);
});
test("Claude history detects an SDK ignoring offsets", async (t) => {
  const dir = fixture(t),
    module = sdk(
      dir,
      `export async function listSessions(){return Array.from({length:50},()=>({sessionId:'${uuid(1)}',cwd:'/work/a',lastModified:1}))}`,
    );
  await assert.rejects(
    history("claude", { sdk: module, config: dir }),
    /INVENTORY_CHANGED/,
  );
});
test("history cancellation stops both readers during pending requests", async (t) => {
  const dir = fixture(t),
    executable = codex(dir, ""),
    module = sdk(
      dir,
      "export async function listSessions(){await new Promise(r=>setTimeout(r,20000));return []}",
    );
  for (const [provider, options] of [
    ["codex", { executable }],
    ["claude", { sdk: module }],
  ]) {
    const controller = new AbortController(),
      start = Date.now(),
      promise = history(provider, {
        ...options,
        config: dir,
        signal: controller.signal,
      });
    setTimeout(() => controller.abort(), 100);
    await assert.rejects(promise, /HISTORY_CANCELLED/);
    assert(Date.now() - start < 3000);
  }
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    history("codex", { signal: controller.signal }),
    /HISTORY_CANCELLED/,
  );
});
test("isolated history defaults cannot read the normal user configuration", async (t) => {
  const dir = fixture(t),
    saved = {
      local: process.env.AWH_LOCAL_DIR,
      codex: process.env.AWH_CODEX_HOME,
      claude: process.env.AWH_CLAUDE_CONFIG_DIR,
    };
  process.env.AWH_LOCAL_DIR = dir;
  delete process.env.AWH_CODEX_HOME;
  delete process.env.AWH_CLAUDE_CONFIG_DIR;
  const executable = codex(
      dir,
      `if(process.env.CODEX_HOME!==${JSON.stringify(path.join(dir, "codex-home"))})throw Error();console.log(JSON.stringify({id:m.id,result:{data:[],nextCursor:null}}));`,
    ),
    module = sdk(
      dir,
      `export async function listSessions(){if(process.env.CLAUDE_CONFIG_DIR!==${JSON.stringify(path.join(dir, "claude-config"))})throw Error();return []}`,
    );
  try {
    assert.deepEqual(await history("codex", { executable }), []);
    assert.deepEqual(await history("claude", { sdk: module }), []);
  } finally {
    for (const [name, value] of [
      ["AWH_LOCAL_DIR", saved.local],
      ["AWH_CODEX_HOME", saved.codex],
      ["AWH_CLAUDE_CONFIG_DIR", saved.claude],
    ])
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  }
});
test("history rejects unsupported provider", async () => {
  await assert.rejects(history("other"), /PROVIDER_INVALID/);
});

test("Codex history forwards safe kind and parent metadata for later import", async (t) => {
  const dir = fixture(t),
    executable = codex(
      dir,
      `console.log(JSON.stringify({id:m.id,result:{data:m.params.archived?[]:[{id:'sub',cwd:'/work/project',updatedAt:1,source:{subagent:{thread_spawn:{parent_thread_id:'parent'}}},parentThreadId:'direct-parent'},{id:'exec',cwd:'/work/project',source:'exec'},{id:'normal',cwd:'/work/project',source:'cli'}],nextCursor:null}}));`,
    );
  const rows = await history("codex", { executable, config: dir });
  assert.equal(rows[0].kind, "subagent");
  assert.equal(rows[0].parentId, "direct-parent");
  assert.equal(rows[1].kind, "exec");
  assert.equal(rows[2].kind, "normal");
});
