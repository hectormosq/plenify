import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const REAL_BANK_VARIABLES = [
  "REAL_BANK_USERS",
  "ENABLE_BANKING_APP_ID",
  "ENABLE_BANKING_PRIVATE_KEY_PATH",
  "ENABLE_BANKING_PRIVATE_KEY_B64",
];
const ENV_FILES = ["server/.env", "client/.env.local"];

const [issue, ...slugWords] = process.argv.slice(2);
if (!/^\d+$/.test(issue ?? "") || slugWords.length === 0) {
  console.error("Usage: npm run worktree -- <issue number> <short-name>   e.g. npm run worktree -- 125 remove-connection");
  process.exit(1);
}

const slug = slugWords.join("-").toLowerCase().replace(/[^a-z0-9-]+/g, "-");
const branch = `feat/${issue}-${slug}`;
const repoRoot = path.dirname(path.resolve(execSync("git rev-parse --git-common-dir").toString().trim()));
const worktreePath = path.resolve(repoRoot, "..", `${path.basename(repoRoot)}-${issue}`);

const run = (command, cwd = repoRoot) => execSync(command, { cwd, stdio: "inherit" });

if (existsSync(worktreePath)) {
  console.error(`${worktreePath} already exists; delete it and run "git worktree prune", or pick another issue.`);
  process.exit(1);
}

run("git fetch origin main");
run(`git worktree add "${worktreePath}" -b ${branch} origin/main`);

const withoutRealBank = (text) =>
  text
    .split(/\r?\n/)
    .filter((line) => !REAL_BANK_VARIABLES.some((name) => line.trim().startsWith(`${name}=`)))
    .join("\n");

for (const file of ENV_FILES) {
  const source = path.join(repoRoot, file);
  if (!existsSync(source)) {
    console.warn(`${file} not found in ${repoRoot}; create it in the worktree (docs/configuration.md).`);
    continue;
  }
  writeFileSync(path.join(worktreePath, file), withoutRealBank(readFileSync(source, "utf8")));
}

run("npm i", worktreePath);

console.log(`
Worktree ready: ${worktreePath} on ${branch}, from origin/main.
The .env files were copied without the real-bank variables, so every user gets the mock bank.
Manual checks: cd "${worktreePath}" && npm run dev:sandbox  (client :3001, server :3201)
When the branch is merged: delete the folder, then run "git worktree prune" and "git branch -d ${branch}".`);
