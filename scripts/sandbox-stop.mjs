import { busySandboxPorts, killTree, processTable, SANDBOX_PORTS, sandboxRootOf } from "./sandbox-processes.mjs";

const SETTLE_MS = 5000;
const POLL_MS = 250;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (const { name, port, pid } of busySandboxPorts()) {
  const table = processTable();
  const root = sandboxRootOf(pid, table);
  const killed = killTree(root, table);
  console.log(`Sandbox ${name} on :${port}: stopped ${killed.length} processes from PID ${root}`);
}

let busy = busySandboxPorts();
for (let waited = 0; busy.length && waited < SETTLE_MS; waited += POLL_MS) {
  await wait(POLL_MS);
  busy = busySandboxPorts();
}

if (busy.length) {
  for (const { port, pid } of busy) console.error(`:${port} is still in use by PID ${pid}`);
  process.exit(1);
}
const ports = Object.values(SANDBOX_PORTS).map((port) => `:${port}`).join(" and ");
console.log(`Sandbox stopped: ${ports} are free`);
