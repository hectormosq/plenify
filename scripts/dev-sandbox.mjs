import { spawn } from "node:child_process";
import { busySandboxPorts, killTree, processTable, SANDBOX_PORTS } from "./sandbox-processes.mjs";

const { client: CLIENT_PORT, server: SERVER_PORT } = SANDBOX_PORTS;
const busy = busySandboxPorts();
if (busy.length) {
  for (const { port, pid } of busy) console.error(`:${port} is already in use by PID ${pid}`);
  console.error("Run npm run sandbox:stop first.");
  process.exit(1);
}
const clientOrigin = `http://localhost:${CLIENT_PORT}`;
const serverUrl = `http://localhost:${SERVER_PORT}`;

const sandboxEnv = {
  REAL_BANK_USERS: "",
  BANK_SANDBOX_OWNER: "sandbox-user",
  BANK_ENABLED: "true",
  BANK_REDIRECT_URL: `${clientOrigin}/bank/callback`,
  API_URL: serverUrl,
  NEXTAUTH_URL: clientOrigin,
  NEXT_DIST_DIR: ".next-sandbox",
  PORT: String(SERVER_PORT),
  DEV_LOG_NAME: "sandbox",
};

const command = [
  "node scripts/run-with-log.mjs concurrently",
  '-n "client,server" -c "bgMagenta,cyan"',
  `"cd client && npx next dev --turbopack -p ${CLIENT_PORT}"`,
  '"cd server && npm run dev"',
].join(" ");

console.log(`Sandbox: ${clientOrigin} (own IndexedDB) -> ${serverUrl} (mock bank)`);
const child = spawn(command, { shell: true, stdio: "inherit", env: { ...process.env, ...sandboxEnv } });

const stop = () => {
  killTree(child.pid, processTable());
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => process.exit(code ?? 0));
