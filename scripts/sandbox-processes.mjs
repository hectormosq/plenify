import { execFileSync } from "node:child_process";

export const SANDBOX_PORTS = { client: 3001, server: 3201 };

const SANDBOX_COMMAND =
  /node_modules[\\/].*[\\/](next|tsx|concurrently)[\\/]|run-with-log\.mjs|dev-sandbox\.mjs|tsx watch|next dev|npm run dev|run dev:sandbox/;
const MAX_ANCESTORS = 20;

const powershell = (script) =>
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" });

export function processTable() {
  if (process.platform === "win32") {
    const json = powershell(
      "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress"
    );
    return JSON.parse(json || "[]").map((p) => ({
      pid: p.ProcessId,
      ppid: p.ParentProcessId,
      command: p.CommandLine ?? "",
    }));
  }
  return execFileSync("ps", ["-A", "-o", "pid=,ppid=,command="], { encoding: "utf8" })
    .split("\n")
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
    .filter(Boolean)
    .map(([, pid, ppid, command]) => ({ pid: Number(pid), ppid: Number(ppid), command }));
}

export function listenerOn(port) {
  try {
    const output =
      process.platform === "win32"
        ? powershell(
            `(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess`
          )
        : execFileSync("lsof", [`-tiTCP:${port}`, "-sTCP:LISTEN"], { encoding: "utf8" });
    const pid = Number(output.trim().split("\n")[0]);
    return pid > 0 ? pid : undefined;
  } catch {
    return undefined;
  }
}

export function sandboxRootOf(pid, table) {
  const byPid = new Map(table.map((p) => [p.pid, p]));
  let root = pid;
  for (let i = 0; i < MAX_ANCESTORS; i++) {
    const parent = byPid.get(byPid.get(root)?.ppid);
    if (!parent || !SANDBOX_COMMAND.test(parent.command)) break;
    root = parent.pid;
  }
  return root;
}

export function killTree(rootPid, table) {
  const tree = [rootPid];
  for (let i = 0; i < tree.length; i++) {
    for (const p of table) if (p.ppid === tree[i] && !tree.includes(p.pid)) tree.push(p.pid);
  }
  for (const pid of tree) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
  return tree;
}

export const busySandboxPorts = () =>
  Object.entries(SANDBOX_PORTS).flatMap(([name, port]) => {
    const pid = listenerOn(port);
    return pid ? [{ name, port, pid }] : [];
  });
