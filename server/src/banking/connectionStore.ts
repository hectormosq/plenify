import fs from "node:fs";
import path from "node:path";
import { Connection, Institution } from "./types.js";

interface PendingAuth {
  state: string;
  institution: Pick<Institution, "name" | "country">;
  createdAt: number;
}

interface StoreFile {
  connections: Connection[];
  pending: PendingAuth[];
}

const PENDING_TTL_MS = 30 * 60 * 1000;

/**
 * Tiny JSON-file store for bank connections (session ids + account list).
 * Lives in the gitignored `server/data/` folder. No transactions are stored here:
 * they go straight to the browser's IndexedDB.
 */
export class ConnectionStore {
  private file: string;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, "bank-connections.json");
  }

  private read(): StoreFile {
    if (!fs.existsSync(this.file)) return { connections: [], pending: [] };
    return JSON.parse(fs.readFileSync(this.file, "utf8")) as StoreFile;
  }

  private write(data: StoreFile) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  list(): Connection[] {
    return this.read().connections;
  }

  get(id: string): Connection | undefined {
    return this.list().find((c) => c.id === id);
  }

  save(connection: Connection) {
    const data = this.read();
    data.connections = [
      ...data.connections.filter((c) => c.id !== connection.id),
      connection,
    ];
    this.write(data);
  }

  remove(id: string) {
    const data = this.read();
    data.connections = data.connections.filter((c) => c.id !== id);
    this.write(data);
  }

  addPending(pending: Omit<PendingAuth, "createdAt">) {
    const data = this.read();
    const now = Date.now();
    data.pending = [
      ...data.pending.filter((p) => now - p.createdAt < PENDING_TTL_MS),
      { ...pending, createdAt: now },
    ];
    this.write(data);
  }

  /** The pending auth for `state`, if still valid. */
  getPending(state: string): PendingAuth | undefined {
    const now = Date.now();
    return this.read().pending.find(
      (p) => p.state === state && now - p.createdAt < PENDING_TTL_MS
    );
  }

  /** Drops the pending auth for `state` (and any expired ones). */
  removePending(state: string) {
    const data = this.read();
    const now = Date.now();
    data.pending = data.pending.filter(
      (p) => p.state !== state && now - p.createdAt < PENDING_TTL_MS
    );
    this.write(data);
  }
}
