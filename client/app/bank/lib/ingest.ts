import { Categorizer } from "./categorize";
import { BankTransactionRow, NormalizedTransaction } from "./types";

export const rowId = (source: string, accountId: string, externalId: string) =>
  `${source}:${accountId}:${externalId}`;

/** Local-midnight epoch ms for a YYYY-MM-DD date (matches how the UI shows it). */
export const dateToEpoch = (isoDate: string) => {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
};

export interface IngestResult {
  rows: Record<string, BankTransactionRow>;
  added: number;
  updated: number;
}

/**
 * Merges incoming normalized transactions into existing rows.
 * - Dedupe key: source + account + externalId (overlapping syncs are safe).
 * - A category the user set by hand ("manual") is never overwritten.
 * - Rule-based categories are re-evaluated, so better rules apply to old rows.
 *   With no categorizer (categories unavailable), existing categories are kept.
 */
export function ingest(
  source: string,
  existing: Record<string, BankTransactionRow>,
  incoming: NormalizedTransaction[],
  categorize: Categorizer | null,
  now = Date.now()
): IngestResult {
  const rows: Record<string, BankTransactionRow> = {};
  let added = 0;
  let updated = 0;

  for (const tx of incoming) {
    if (tx.status !== "booked" || !tx.bookingDate) continue;
    const id = rowId(source, tx.accountId, tx.externalId);
    const prev = existing[id] ?? rows[id];

    let categoryId: string;
    let categorySource: BankTransactionRow["categorySource"];
    if (prev?.categorySource === "manual" || (prev && !categorize)) {
      categoryId = prev.categoryId;
      categorySource = prev.categorySource;
    } else if (!categorize) {
      categoryId = "";
      categorySource = "";
    } else {
      categoryId = categorize(`${tx.description} ${tx.counterparty ?? ""}`);
      categorySource = categoryId ? "rule" : "";
    }

    const row: BankTransactionRow = {
      source,
      accountId: tx.accountId,
      externalId: tx.externalId,
      date: dateToEpoch(tx.bookingDate),
      bookingDate: tx.bookingDate,
      amount: tx.amount,
      currency: tx.currency,
      description: tx.description,
      counterparty: tx.counterparty ?? "",
      categoryId,
      categorySource,
      importedAt: prev?.importedAt ?? now,
    };

    if (!prev) added++;
    else if (JSON.stringify(prev) !== JSON.stringify(row)) updated++;
    else continue;
    rows[id] = row;
  }

  return { rows, added, updated };
}

/** Latest stored booking date per account — the cursor sent to the server. */
export function latestBookingDates(
  rows: Iterable<BankTransactionRow>,
  source: string
): Record<string, string> {
  const since: Record<string, string> = {};
  for (const r of rows) {
    if (r.source !== source) continue;
    if (!since[r.accountId] || r.bookingDate > since[r.accountId]) {
      since[r.accountId] = r.bookingDate;
    }
  }
  return since;
}
