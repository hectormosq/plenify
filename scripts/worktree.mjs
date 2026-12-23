import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { copyEnvWithoutRealBank, mainCheckout } from "./worktree-env.mjs";

const [issue, ...slugWords] = process.argv.slice(2);
if (!/^\d+$/.test(issue ?? "") || slugWords.length === 0) {
  console.error("Usage: npm run worktree -- <issue number> <short-name>   e.g. npm run worktree -- 125 remove-connection");
  process.exit(1);
}

const slug = slugWords.join("-").toLowerCase().replace(/[^a-z0-9-]+/g, "-");
const branch = `feat/${issue}-${slug}`;
const repoRoot = mainCheckout();
const worktreePath = path.resolve(repoRoot, "..", `${path.basename(repoRoot)}-${issue}`);

const run = (command, cwd = repoRoot) => execSync(command, { cwd, stdio: "inherit" });

if (existsSync(worktreePath)) {
  console.error(`${worktreePath} already exists; delete it and run "git worktree prune", or pick another issue.`);
  process.exit(1);
}

run("git fetch origin main");
run(`git worktree add "${worktreePath}" -b ${branch} origin/main`);

copyEnvWithoutRealBank(repoRoot, worktreePath);

run("npm i", worktreePath);

console.log(`
Worktree ready: ${worktreePath} on ${branch}, from origin/main.
The .env files were copied without the real-bank variables, so every user gets the mock bank.
Manual checks: cd "${worktreePath}" && npm run dev:sandbox  (client :3001, server :3201)
When the branch is merged: npm run worktree:clean`);
