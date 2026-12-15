const fs = require("node:fs");
process.umask(0o077);
async function receive() {
  const provider = process.argv[2];
  if (!["codex", "claude"].includes(provider)) throw Error();
  const parts = [];
  let bytes = 0;
  for await (const part of process.stdin) {
    if ((bytes += part.length) > 8 * 1024 * 1024) throw Error();
    parts.push(part);
  }
  const input = JSON.parse(Buffer.concat(parts));
  const dir = require("./paths.cjs");
  const discovery = require("./discovery.cjs");
  const discoveryRoot = discovery.rootFor(dir);
  const global = process.argv[3] === "--registered" || !!discoveryRoot;
  if (global) {
    if (
      !discoveryRoot ||
      !fs.existsSync(require("node:path").join(dir, "hub.sqlite"))
    )
      return;
    const { DatabaseSync } = require("node:sqlite");
    const source = new DatabaseSync(
      require("node:path").join(dir, "hub.sqlite"),
      { readOnly: true },
    );
    try {
      source.exec("PRAGMA busy_timeout=3000");
      const projects = source.prepare("SELECT id,path FROM projects").all();
      const excludedPaths =
        source.prepare("PRAGMA user_version").get().user_version >= 8
          ? source
              .prepare("SELECT path_hash FROM excluded_paths")
              .all()
              .map((row) => row.path_hash)
          : [];
      if (
        excludedPaths.length &&
        typeof input?.cwd === "string" &&
        require("./store.cjs").pathExcluded(
          require("node:path").resolve(input.cwd),
          projects,
          excludedPaths,
        )
      )
        return;
      if (
        !discovery.includesFolder(
          discoveryRoot,
          input?.cwd,
          projects,
          excludedPaths,
        )
      ) {
        if (input?.hook_event_name === "SessionStart") {
          const message = await require("./invite.cjs").invite(
            dir,
            provider,
            input,
            projects,
          );
          if (message) process.stdout.write(JSON.stringify(message) + "\n");
        }
        return;
      }
    } finally {
      source.close();
    }
  }
  if (!fs.existsSync(require("node:path").join(dir, "hub.sqlite")))
    throw Error();
  const db = require("./store.cjs").openStore(dir);
  try {
    db.ingest(provider, { ...input, observed_at: new Date().toISOString() });
  } finally {
    db.close();
  }
}
receive().catch(() => {
  process.stderr.write(
    "AI Work Hub Local: 観測を保存できませんでした。連携状況を確認してください。\n",
  );
  process.exitCode = 1;
});
