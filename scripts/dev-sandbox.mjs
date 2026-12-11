import { spawn } from "node:child_process";

const CLIENT_PORT = 3001;
const SERVER_PORT = 3201;
const clientOrigin = `http://localhost:${CLIENT_PORT}`;
const serverUrl = `http://localhost:${SERVER_PORT}`;

const sandboxEnv = {
  BANK_PROVIDER: "mock",
  REAL_BANK_USERS: "",
  BANK_SANDBOX_OWNER: "sandbox-user",
  BANK_ENABLED: "true",
  BANK_REDIRECT_URL: `${clientOrigin}/bank/callback`,
  BANK_API_URL: serverUrl,
  NEXT_PUBLIC_API_URL: serverUrl,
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

const stop = (signal) => child.kill(signal);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => process.exit(code ?? 0));
