const KEY = "plenify.bank.lastSyncAt";
export const SYNC_ON_OPEN_AFTER_MS = 60 * 60 * 1000;

export const lastBankSync = {
  read(): number | undefined {
    if (typeof localStorage === "undefined") return undefined;
    const value = Number(localStorage.getItem(KEY));
    return Number.isFinite(value) && value > 0 ? value : undefined;
  },
  write(syncedAt: number) {
    if (typeof localStorage !== "undefined") localStorage.setItem(KEY, String(syncedAt));
  },
};

export const isBankSyncStale = (lastSyncAt: number | undefined, now = Date.now()) =>
  lastSyncAt === undefined || now - lastSyncAt > SYNC_ON_OPEN_AFTER_MS;
