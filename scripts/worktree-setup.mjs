import { execSync } from "node:child_process";
import { copyEnvWithoutRealBank, mainCheckout } from "./worktree-env.mjs";

const worktree = execSync("git rev-parse --show-toplevel").toString().trim();

try {
  copyEnvWithoutRealBank(mainCheckout(), worktree);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
execSync("npm i", { cwd: worktree, stdio: "inherit" });
console.log(`\nWorktree ready: ${worktree}. The .env files were copied without the real-bank variables.`);
