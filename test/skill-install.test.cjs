"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync("/private/tmp/awh-skill-")),
    source = root + "/runtime",
    home = root + "/home";
  fs.mkdirSync(source + "/ai-work-hub/agents", { recursive: true });
  fs.mkdirSync(home);
  fs.copyFileSync(
    path.join(__dirname, "../src/skill-install.cjs"),
    source + "/skill-install.cjs",
  );
  fs.writeFileSync(
    source + "/ai-work-hub/SKILL.md",
    "---\nname: ai-work-hub\ndescription: Fixture only\n---\n",
  );
  fs.writeFileSync(
    source + "/ai-work-hub/agents/openai.yaml",
    'interface:\n  display_name: "Fixture"\n',
  );
  const before = process.env.AWH_LOCAL_DIR;
  process.env.AWH_LOCAL_DIR = home;
  t.after(() => {
    if (before === undefined) delete process.env.AWH_LOCAL_DIR;
    else process.env.AWH_LOCAL_DIR = before;
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    root,
    source,
    home,
    module: require(source + "/skill-install.cjs"),
    codex: home + "/.agents/skills/ai-work-hub",
    claude: home + "/.claude/skills/ai-work-hub",
  };
}
test("isolated install creates correct provider files, exact repeat is no-op", (t) => {
  const f = fixture(t);
  for (const provider of ["codex", "claude"]) {
    assert.equal(f.module.status(provider), "missing");
    assert.equal(f.module.install(provider), "ready");
    assert.equal(f.module.status(provider), "ready");
    const target = f[provider],
      file = target + "/SKILL.md",
      before = fs.statSync(file);
    assert.equal(f.module.install(provider), "ready");
    assert.equal(fs.statSync(file).ino, before.ino);
    assert.equal(fs.statSync(file).mtimeMs, before.mtimeMs);
    assert.deepEqual(
      fs.readdirSync(target).sort(),
      provider === "codex" ? ["SKILL.md", "agents"] : ["SKILL.md"],
    );
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  }
});
test("preexisting names and user edits survive conflicts", (t) => {
  const f = fixture(t);
  fs.mkdirSync(f.codex, { recursive: true });
  fs.writeFileSync(f.codex + "/notes", "USER");
  assert.equal(f.module.status("codex"), "conflict");
  assert.throws(() => f.module.install("codex"), /SKILL_CONFLICT/);
  assert.equal(fs.readFileSync(f.codex + "/notes", "utf8"), "USER");
  f.module.install("claude");
  fs.appendFileSync(f.claude + "/SKILL.md", "USER");
  assert.equal(f.module.status("claude"), "conflict");
  assert.throws(() => f.module.install("claude"), /SKILL_CONFLICT/);
  assert(fs.readFileSync(f.claude + "/SKILL.md", "utf8").endsWith("USER"));
});
test("target, ancestor, nested and file links are rejected", (t) => {
  const f = fixture(t);
  fs.mkdirSync(f.home + "/.agents", { recursive: true });
  fs.symlinkSync(f.root, f.home + "/.agents/skills");
  assert.equal(f.module.status("codex"), "conflict");
  assert.throws(() => f.module.install("codex"), /SKILL_LINK/);
  fs.mkdirSync(path.dirname(f.claude), { recursive: true });
  fs.symlinkSync(f.root, f.claude);
  assert.equal(f.module.status("claude"), "conflict");
  assert.throws(() => f.module.install("claude"));
  fs.unlinkSync(f.claude);
  f.module.install("claude");
  fs.unlinkSync(f.claude + "/SKILL.md");
  fs.symlinkSync(f.source + "/ai-work-hub/SKILL.md", f.claude + "/SKILL.md");
  assert.equal(f.module.status("claude"), "conflict");
  assert.throws(() => f.module.install("claude"));
});
test("invalid provider, relative isolation root and busy installs fail without replacing files", (t) => {
  const f = fixture(t);
  assert.throws(() => f.module.install("other"), /SKILL_PROVIDER_INVALID/);
  assert.equal(f.module.status("other"), "conflict");
  process.env.AWH_LOCAL_DIR = "relative";
  assert.equal(f.module.status("codex"), "conflict");
  assert.throws(() => f.module.install("codex"), /SKILL_HOME_INVALID/);
  process.env.AWH_LOCAL_DIR = f.home;
  fs.mkdirSync(path.dirname(f.codex), { recursive: true });
  fs.mkdirSync(f.codex + ".awh-lock");
  assert.throws(() => f.module.install("codex"), /SKILL_BUSY/);
  assert.equal(fs.existsSync(f.codex), false);
});
