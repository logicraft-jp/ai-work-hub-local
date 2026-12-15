const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  { inspect } = require("../src/check-hooks.cjs");
test("duplicate routes reported without returning configuration content", (t) => {
  const d = fs.mkdtempSync("/private/tmp/awh-check-");
  t.after(() => fs.rmSync(d, { recursive: true }));
  const files = [
    "capture-hook --token FAKE",
    "ELECTRON_RUN_AS_NODE=1 app hook.cjs codex",
  ].map((command, i) => {
    const file = d + "/" + i;
    fs.writeFileSync(
      file,
      JSON.stringify({ hooks: { Stop: [{ hooks: [{ command }] }] } }),
    );
    return file;
  });
  assert.deepEqual(inspect(files), {
    legacy: 1,
    local: 1,
    duplicates: ["Stop"],
    invalid: 0,
  });
  assert.equal(inspect(files.slice(1)).duplicates.length, 0);
});
test("explicit return command safely quotes folder, rejects option and ambiguous child", (t) => {
  const { command } = require("../src/resume.cjs");
  const folder = fs.mkdtempSync("/private/tmp/awh-quote'-");
  t.after(() => fs.rmSync(folder, { recursive: true }));
  for (const provider of ["codex", "claude"]) {
    const s = { provider, namespace: provider, nativeId: "unit-id", folder };
    assert.match(command(s), /resume unit-id$/);
    assert.throws(() => command({ ...s, nativeId: "--test" }));
    assert.throws(() => command({ ...s, namespace: provider + "-subagent" }));
  }
});
