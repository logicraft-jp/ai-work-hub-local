const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'";
function binary(provider) {
  if (provider === "codex")
    return "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex";
  const base = path.join(
    os.homedir(),
    "Library/Application Support/Claude/claude-code",
  );
  for (const version of fs
    .readdirSync(base)
    .filter((x) => /^\d+\.\d+\.\d+$/.test(x))
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))) {
    for (const hash of fs
      .readdirSync(path.join(base, version))
      .filter((x) => /^[0-9a-f]+$/.test(x))) {
      const exe = path.join(
        base,
        version,
        hash,
        "claude.app/Contents/MacOS/claude",
      );
      if (fs.existsSync(exe)) return exe;
    }
  }
  throw Error();
}
function command(s) {
  if (
    !s ||
    s.provider !== s.namespace ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(s.nativeId) ||
    fs.realpathSync(s.folder) !== s.folder
  )
    throw Error();
  const executable = binary(s.provider);
  fs.accessSync(executable, fs.constants.X_OK);
  return (
    "cd -- " +
    quote(s.folder) +
    " && exec " +
    quote(executable) +
    (s.provider === "codex" ? " resume " : " --resume ") +
    s.nativeId
  );
}
async function openConversation(s, dir, shell) {
  const script = '#!/bin/zsh -f\n/bin/rm -f -- "$0"\n' + command(s) + "\n";
  const file = path.join(dir, require("node:crypto").randomUUID() + ".command");
  fs.writeFileSync(file, script, { mode: 0o700, flag: "wx" });
  if (await shell.openPath(file)) {
    fs.unlinkSync(file);
    throw Error();
  }
}
module.exports = { binary, command, openConversation };
