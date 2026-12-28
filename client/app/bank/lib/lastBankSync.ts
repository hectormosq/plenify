import { localItem } from "@app/services/browserStorage";
import type { BankSyncSummary } from "./syncBanks";

const storedSummary = localItem("lastBankSync");
const SYNC_ON_OPEN_AFTER_MS = 60 * 60 * 1000;

const isSummary = (value: unknown): value is BankSyncSummary =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as BankSyncSummary).syncedAt === "number" &&
  Array.isArray((value as BankSyncSummary).notices);

export const lastBankSync = {
  read(): BankSyncSummary | undefined {
    try {
      const value: unknown = JSON.parse(storedSummary.read() ?? "null");
      return isSummary(value) ? value : undefined;
    } catch {
      return undefined;
    }
  },
  write(summary: BankSyncSummary) {
    if (typeof window !== "undefined") storedSummary.write(JSON.stringify(summary));
  },
};

export const isBankSyncStale = (lastSyncAt: number | undefined, now = Date.now()) =>
  lastSyncAt === undefined || now - lastSyncAt > SYNC_ON_OPEN_AFTER_MS;
