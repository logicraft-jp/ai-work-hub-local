// Block host resolution and point Chromium at an unavailable local proxy before
// startup. The renderer is also set offline in e2e.cjs. CLI readers have their
// own deny-network profiles. A second OS sandbox around Chromium cannot nest.
process.env.AWH_TEST_OFFLINE = "1";
require("./e2e.cjs");
