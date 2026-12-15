// Read only the selected configuration files. Never return commands, environment or raw JSON.
const fs = require("node:fs");
function inspect(files) {
  const counts = {},
    result = { legacy: 0, local: 0, duplicates: [], invalid: 0 };
  for (const file of new Set(files)) {
    if (!fs.existsSync(file)) continue;
    try {
      if (
        !fs.lstatSync(file).isFile() ||
        fs.statSync(file).size > 2 * 1024 * 1024
      )
        throw Error();
      const settings = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const [event, groups] of Object.entries(settings.hooks || {})) {
        if (
          ![
            "SessionStart",
            "SessionEnd",
            "Stop",
            "UserPromptSubmit",
            "SubagentStart",
            "SubagentStop",
            "PermissionRequest",
          ].includes(event)
        )
          continue;
        for (const group of groups)
          for (const entry of group.hooks || []) {
            const command = entry.command || "";
            if (
              /project-hook\.mjs|capture-hook|ai-work-hub.*(?:codex|claude).*hook/i.test(
                command,
              )
            )
              result.legacy++;
            else if (/hook\.cjs['"]?\s+(codex|claude)\b/.test(command))
              result.local++;
            else continue;
            counts[event] = (counts[event] || 0) + 1;
          }
      }
    } catch {
      result.invalid++;
    }
  }
  result.duplicates = Object.keys(counts).filter((event) => counts[event] > 1);
  return result;
}
if (require.main === module) {
  if (!process.argv[2])
    throw Error("Specify settings files for one provider and scope");
  const result = inspect(process.argv.slice(2));
  console.log(JSON.stringify(result));
  if (result.invalid || result.duplicates.length || result.legacy)
    process.exitCode = 1;
}
module.exports = { inspect };
