"use strict";

// npm run test:output: starts Electron on electron-main.cjs and prints what
// the tests in page/ found. Name an area to run only that:
// node tests/output/run.cjs cues. Exits 1 if anything failed, so a build stops.
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const work = fs.mkdtempSync(path.join(os.tmpdir(), "light-spark-test-"));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const run = spawnSync(require("electron"), [path.join(__dirname, "electron-main.cjs"), work, process.argv[2] || ""], { env, encoding: "utf8", timeout: 600000 });
let result = null;
try { result = JSON.parse(fs.readFileSync(path.join(work, "result.json"), "utf8")); } catch (_) {}
try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (_) {}

if (!result || result.fatal || !result.tests?.length) {
  console.error("Output tests didn't run:", result?.fatal || run.error?.message || run.stderr || `exit ${run.status ?? run.signal}`);
  process.exit(1);
}
const failed = result.tests.filter(t => t.error);
let suite = "";
for (const t of result.tests) {
  if (t.suite !== suite) console.log(`\n${suite = t.suite}`);
  console.log(`${t.error ? "FAIL" : "ok  "} ${t.name}${t.error ? `\n     ${t.error}` : ""}`);
}
console.log(`\noutput: ${result.tests.length - failed.length} of ${result.tests.length} passed`);
process.exit(failed.length ? 1 : 0);
