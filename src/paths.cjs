const path = require("node:path");
module.exports =
  process.env.AWH_LOCAL_DIR ||
  path.join(
    require("node:os").homedir(),
    "Library",
    "Application Support",
    "jp.logicraft.aiworkhub.local",
  );
