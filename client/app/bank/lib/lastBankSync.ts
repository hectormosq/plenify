import type { BankSyncSummary } from "./syncBanks";

const KEY = "plenify.bank.lastSync";
const SYNC_ON_OPEN_AFTER_MS = 60 * 60 * 1000;

const isSummary = (value: unknown): value is BankSyncSummary =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as BankSyncSummary).syncedAt === "number" &&
  Array.isArray((value as BankSyncSummary).notices);

export const lastBankSync = {
  read(): BankSyncSummary | undefined {
    if (typeof localStorage === "undefined") return undefined;
    try {
      const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
      return isSummary(value) ? value : undefined;
    } catch {
      return undefined;
    }
  },
  write(summary: BankSyncSummary) {
    if (typeof localStorage !== "undefined") localStorage.setItem(KEY, JSON.stringify(summary));
  },
};

export const isBankSyncStale = (lastSyncAt: number | undefined, now = Date.now()) =>
  lastSyncAt === undefined || now - lastSyncAt > SYNC_ON_OPEN_AFTER_MS;
