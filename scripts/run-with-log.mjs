import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import path from "node:path";

const LOG_DIR = path.resolve("artifacts", "dev-logs");
const ANSI_ESCAPES = /\x1b\[[0-9;]*m/g;

const quoteIfSpaced = (arg) => (/\s/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg);
const command = process.argv.slice(2).map(quoteIfSpaced).join(" ");
const today = new Date().toISOString().slice(0, 10);
mkdirSync(LOG_DIR, { recursive: true });
const logPath = path.join(LOG_DIR, `${process.env.DEV_LOG_NAME ?? "dev"}-${today}.log`);
const log = createWriteStream(logPath, { flags: "a" });
log.write(`\n===== ${new Date().toISOString()} ${command}\n`);
console.log(`Logging to ${logPath}`);

const child = spawn(command, { shell: true, env: { ...process.env, FORCE_COLOR: "1" } });

const forward = (terminal) => (chunk) => {
  terminal.write(chunk);
  log.write(chunk.toString().replace(ANSI_ESCAPES, ""));
};
child.stdout.on("data", forward(process.stdout));
child.stderr.on("data", forward(process.stderr));

const stop = (signal) => child.kill(signal);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => log.end(() => process.exit(code ?? 0)));
