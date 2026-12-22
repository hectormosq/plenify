import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";

const apply = process.argv.includes("--yes");
const EXPENDABLE = /(^|\/)(node_modules|\.next[^/]*|coverage|next-env\.d\.ts|\.env(\.[\w.]+)?|[^/]+\.tsbuildinfo)\/?$/;
const MERGED_PR_LIMIT = "1000";

const run = (command, args) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const git = (...args) => run("git", args);
const linesOf = (text) => text.split(/\r?\n/).filter(Boolean);

function isMerged(branch, tip, mergedHeads) {
  const heads = mergedHeads.get(branch);
  if (!heads) return false;
  if (heads.has(tip)) return true;
  try {
    git("merge-base", "--is-ancestor", tip, "origin/main");
    return true;
  } catch {
    return false;
  }
}

function listWorktrees() {
  return git("worktree", "list", "--porcelain")
    .split(/\r?\n\r?\n/)
    .filter((block) => block.trim())
    .map((block) => {
      const lines = linesOf(block);
      const valueOf = (key) => lines.find((line) => line.startsWith(`${key} `))?.slice(key.length + 1);
      return {
        directory: valueOf("worktree"),
        branch: valueOf("branch")?.replace("refs/heads/", ""),
        locked: lines.some((line) => line.startsWith("locked")),
      };
    });
}

function reasonToKeep({ directory, locked }) {
  if (path.relative(directory, process.cwd()).split(path.sep)[0] !== "..") return "you are in it";
  if (locked) return "locked by a session";
  const status = linesOf(git("-C", directory, "status", "--porcelain", "--ignored"));
  const changes = status.filter((line) => !line.startsWith("!!"));
  if (changes.length) return `${changes.length} uncommitted changes`;
  const files = status.map((line) => line.slice(3)).filter((file) => !EXPENDABLE.test(file));
  if (files.length) return `ignored files to look at first: ${files.join(", ")}`;
}

git("fetch", "--quiet", "--prune", "origin");
const mergedHeads = new Map();
for (const { headRefName, headRefOid } of JSON.parse(
  run("gh", ["pr", "list", "--state", "merged", "--limit", MERGED_PR_LIMIT, "--json", "headRefName,headRefOid"]),
)) {
  mergedHeads.set(headRefName, (mergedHeads.get(headRefName) ?? new Set()).add(headRefOid));
}
const merged = new Set(
  linesOf(git("for-each-ref", "refs/heads", "--format=%(refname:short) %(objectname)"))
    .map((line) => line.split(" "))
    .filter(([branch, tip]) => branch !== "main" && isMerged(branch, tip, mergedHeads))
    .map(([branch]) => branch),
);

const [, ...linkedWorktrees] = listWorktrees();
const checkedOut = new Set(listWorktrees().map(({ branch }) => branch));
for (const worktree of linkedWorktrees) {
  if (!merged.has(worktree.branch)) {
    console.log(`keep    ${worktree.directory} (${worktree.branch ?? "detached"}: no merged pull request)`);
    continue;
  }
  const reason = reasonToKeep(worktree);
  if (reason) {
    console.log(`keep    ${worktree.directory} (${reason})`);
    continue;
  }
  console.log(`remove  ${worktree.directory}`);
  if (apply) {
    rmSync(worktree.directory, { recursive: true, force: true, maxRetries: 3 });
    git("worktree", "prune");
  }
  checkedOut.delete(worktree.branch);
}

const removable = [...merged].filter((branch) => !checkedOut.has(branch));
for (const branch of removable) {
  console.log(`delete  branch ${branch}`);
  if (apply) git("branch", "-D", branch);
}
if (!apply) console.log("\nNothing was changed. Run npm run worktree:clean -- --yes to do it.");
