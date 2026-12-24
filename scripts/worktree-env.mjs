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

export const mainCheckout = () =>
  path.dirname(path.resolve(execSync("git rev-parse --git-common-dir").toString().trim()));

const withoutRealBank = (text) =>
  text
    .split(/\r?\n/)
    .filter((line) => !REAL_BANK_VARIABLES.some((name) => line.trim().startsWith(`${name}=`)))
    .join("\n");

export function copyEnvWithoutRealBank(from, to) {
  if (path.relative(from, to) === "") throw new Error(`${to} is the main checkout; its .env files stay as they are.`);
  for (const file of ENV_FILES) {
    const source = path.join(from, file);
    if (!existsSync(source)) {
      console.warn(`${file} not found in ${from}; create it in the worktree (docs/configuration.md).`);
      continue;
    }
    writeFileSync(path.join(to, file), withoutRealBank(readFileSync(source, "utf8")));
  }
}
