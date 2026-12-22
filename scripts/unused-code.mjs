import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const BASELINE = "scripts/unused-code-baseline.json";
const issueByUnused = JSON.parse(readFileSync(BASELINE, "utf8"));

const { stdout, stderr } = spawnSync("npx knip --production --include files,exports --reporter json --no-exit-code", {
  shell: true,
  encoding: "utf8",
});
let report;
try {
  report = JSON.parse(stdout);
} catch {
  console.error(stderr || stdout || "knip gave no report");
  process.exit(1);
}

const found = [
  ...report.files,
  ...report.issues.flatMap(({ file, exports = [] }) => exports.map(({ name }) => `${file}#${name}`)),
];
const unexpected = found.filter((unused) => !(unused in issueByUnused));
const nowUsed = Object.keys(issueByUnused).filter((unused) => !found.includes(unused));

if (unexpected.length) {
  console.error("Only tests use this code, or nothing does. Call it from the app, delete it, or if an open issue will use it,");
  console.error(`add it to ${BASELINE} with that issue's number:`);
  unexpected.forEach((unused) => console.error(`  ${unused}`));
}
if (nowUsed.length) {
  console.error(`These are used or gone; remove them from ${BASELINE}:`);
  nowUsed.forEach((unused) => console.error(`  ${unused}`));
}
if (unexpected.length || nowUsed.length) process.exit(1);
console.log(`No unused code beyond the ${found.length} items waiting for their issue.`);
