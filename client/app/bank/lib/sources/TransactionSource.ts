import { BankAccount, NormalizedTransaction, SyncError } from "../types";

/**
 * Adapter interface for anything that produces transactions for the bank
 * dataset. Today: BankApiSource (server-side aggregators). Next: CsvSource,
 * wrapping the existing upload parser read-only. Ingestion doesn't care which.
 */
export interface SourceResult {
  accounts: BankAccount[];
  transactions: NormalizedTransaction[];
  errors: SyncError[];
}

export interface TransactionSource {
  /** Stored on every row, part of the row id (e.g. "bank", "csv"). */
  readonly id: string;
  /**
   * @param since latest booking date already stored, per account (YYYY-MM-DD).
   */
  fetch(since: Record<string, string>): Promise<SourceResult>;
}
