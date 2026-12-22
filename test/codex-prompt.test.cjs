const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { codexLastPrompt } = require("../src/collect.cjs");

test("Codex detail reads newest user input through paginated history and checks cwd", async () => {
  const dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "awh-prompt-")),
  );
  const executable = path.join(dir, "codex");
  fs.writeFileSync(
    executable,
    `#!${process.execPath}
require('node:readline').createInterface({input:process.stdin}).on('line',l=>{
 const m=JSON.parse(l); if(!m.id)return;
 const result=m.method==='initialize'?{}:m.method==='thread/read'?{thread:{id:m.params.threadId,cwd:m.params.threadId==='outside'?'/':${JSON.stringify(dir)},source:'cli',historyMode:'paginated'}}:
 m.params.cursor?{data:[{item:{type:'userMessage',content:[{type:'text',text:'最後の依頼\\n二行目'}]}}],nextCursor:null}:
 {data:[{item:{type:'agentMessage',text:'reply'}},{item:{type:'hookPrompt'}}],nextCursor:'older'};
 console.log(JSON.stringify({id:m.id,result}));
});`,
    { mode: 0o700 },
  );
  const session = {
    provider: "codex",
    namespace: "codex",
    folder: dir,
    nativeId: "sample",
  };
  try {
    assert.equal(
      await codexLastPrompt(session, { executable, config: dir }),
      "最後の依頼\n二行目",
    );
    assert.equal(
      await codexLastPrompt(
        { ...session, nativeId: "outside" },
        { executable, config: dir },
      ),
      null,
    );
    assert.equal(
      await codexLastPrompt(
        { ...session, kind: "subagent" },
        { executable, config: dir },
      ),
      null,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
