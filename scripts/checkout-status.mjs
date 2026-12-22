import { execFileSync } from "node:child_process";

const FETCH_TIMEOUT_MS = 8000;
const git = (args, timeout) =>
  execFileSync("git", args, { encoding: "utf8", timeout, stdio: ["ignore", "pipe", "ignore"] }).trim();

let fetched = true;
try {
  git(["fetch", "--quiet", "origin", "main"], FETCH_TIMEOUT_MS);
} catch {
  fetched = false;
}

try {
  const branch = git(["branch", "--show-current"]) || "a detached HEAD";
  const behind = Number(git(["rev-list", "--count", "HEAD..origin/main"]));
  if (behind > 0) {
    console.log(
      `This checkout is on ${branch}, ${behind} commits behind origin/main. Its files are out of date: read main's current state with \`git show origin/main:<path>\` or \`git grep <text> origin/main\`, and branch from origin/main.`,
    );
  }
  if (!fetched) console.log("origin/main could not be fetched, so this checkout may be further behind than git knows.");
} catch {}
