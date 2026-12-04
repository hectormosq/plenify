import { v4 } from "uuid";
import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import type {
  BankConnection,
  BankSyncRequest,
  BankSyncResponse,
  BankEntry,
} from "../bank/lib/wire";
import { createCategorizer } from "../bank/lib/categorize";
import { TransactionType } from "../models/transaction";
import { currency } from "../models/currencies";

/**
 * Ingest: the one place bank data enters the main store (`client/GLOSSARY.md`:
 * Account, Source, Source record). Connection tokens never come here; they
 * stay in their own IndexedDB database, outside the backup.
 */

export type AccountKind = "Current" | "Savings" | "Card" | "Cash" | "Investment";

function findSource(service: PlenifyService, bankAccountId: string): string | undefined {
  const sources = service.store.getTable(Tables.sources);
  return Object.keys(sources).find((id) => sources[id].bankAccountId === bankAccountId);
}

/**
 * Applies a new Bank connection: each returned account becomes an Account fed
 * by one Bank Source. An account that already has a Source is left as it is,
 * so applying the same connection twice creates nothing new.
 */
export function applyConnection(
  service: PlenifyService,
  connection: BankConnection,
  now = Date.now()
) {
  const store = service.store;
  store.transaction(() => {
    for (const account of connection.accounts) {
      if (findSource(service, account.id)) continue;
      const accountId = v4();
      store.setRow(Tables.accounts, accountId, {
        name: account.name,
        // The choice step (renaming, kind) comes later; every bank account starts as Current.
        kind: "Current" satisfies AccountKind,
        currency: account.currency,
        sample: false,
        createdTs: now,
      });
      store.setRow(Tables.sources, v4(), {
        account: accountId,
        bankAccountId: account.id,
        matchKey: account.matchKey ?? "",
        connectionId: connection.id,
        institution: connection.institution.name,
        name: account.name,
        ibanMasked: account.ibanMasked ?? "",
        status: "active",
      });
    }
    service.updateLastUpdated();
  });
}

/** What a Sync asks the server for: each token with its active Sources' accounts and cursors. */
export function buildSyncRequest(
  service: PlenifyService,
  tokens: { connectionId: string; token: string }[]
): BankSyncRequest {
  const sources = Object.values(service.store.getTable(Tables.sources));
  return {
    connections: tokens
      .map(({ connectionId, token }) => ({
        token,
        accounts: sources
          .filter((s) => s.connectionId === connectionId && s.status === "active")
          .map((s) => ({
            id: String(s.bankAccountId),
            ...(s.cursor ? { since: String(s.cursor) } : {}),
          })),
      }))
      .filter((c) => c.accounts.length > 0),
  };
}

/** Local-midnight epoch ms for a YYYY-MM-DD date, like dates entered by hand. */
const localDate = (isoDate: string) => {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export interface ApplySyncResult {
  /** New Transactions this Sync created. */
  created: number;
}

/**
 * Writes a Sync result into the store. Idempotent by (Source, entry reference):
 * - a known row updates its Source record's raw fields only, never its Transaction;
 * - a new booked row creates a Source record and a Transaction (direction from
 *   the sign, the category suggestion only now, the Account's name in `account`);
 * - the cursor moves only on a complete response.
 */
export function applySync(
  service: PlenifyService,
  response: BankSyncResponse,
  now = Date.now()
): ApplySyncResult {
  const store = service.store;
  const categorize = createCategorizer(service.getCategories());
  const result: ApplySyncResult = { created: 0 };

  store.transaction(() => {
    for (const { accountId: bankAccountId, transactions, complete } of response.accounts) {
      const sourceId = findSource(service, bankAccountId);
      if (!sourceId) continue;
      const source = store.getRow(Tables.sources, sourceId);
      if (source.status !== "active") continue;
      const accountId = String(source.account);
      const accountName = String(store.getCell(Tables.accounts, accountId, "name") ?? "");

      const records = store.getTable(Tables.sourceRecords);
      const recordByReference = new Map(
        Object.entries(records)
          .filter(([, r]) => r.source === sourceId)
          .map(([id, r]) => [String(r.entryReference), id])
      );

      let cursor = String(source.cursor ?? "");
      for (const row of transactions) {
        if (row.status !== "booked" || !row.bookingDate) continue;
        if (row.bookingDate > cursor) cursor = row.bookingDate;
        const raw = rawFields(row);
        const recordId = recordByReference.get(row.externalId);
        if (recordId) {
          store.setPartialRow(Tables.sourceRecords, recordId, raw);
          continue;
        }
        const transactionId = createTransaction(service, row, accountId, accountName, categorize);
        const newRecordId = v4();
        store.setRow(Tables.sourceRecords, newRecordId, {
          source: sourceId,
          entryReference: row.externalId,
          ...raw,
          transaction: transactionId,
          dismissed: false,
        });
        recordByReference.set(row.externalId, newRecordId);
        result.created++;
      }

      if (complete) {
        store.setPartialRow(Tables.sources, sourceId, {
          ...(cursor ? { cursor } : {}),
          lastSyncTs: now,
        });
      }
    }
    service.updateLastUpdated();
  });

  return result;
}

const rawFields = (row: BankEntry) => ({
  bookingDate: row.bookingDate,
  valueDate: row.valueDate ?? "",
  amount: row.amount,
  currency: row.currency,
  description: row.description,
  counterparty: row.counterparty ?? "",
});

function createTransaction(
  service: PlenifyService,
  row: BankEntry,
  accountId: string,
  accountName: string,
  categorize: (text: string) => string
): string {
  const transactionId = v4();
  const suggestion = categorize(`${row.description} ${row.counterparty ?? ""}`);
  service.addTransaction({
    id: transactionId,
    accountId,
    account: accountName,
    transactionType: row.amount < 0 ? TransactionType.EXPENSE : TransactionType.INCOME,
    date: localDate(row.bookingDate),
    description: row.description,
    amount: Math.abs(row.amount),
    currency: row.currency as currency,
    // Empty falls back to the default Category.
    tags: suggestion ? [suggestion] : [],
  });
  return transactionId;
}

export interface BankSourceView {
  id: string;
  connectionId: string;
  name: string;
  ibanMasked: string;
  status: string;
  accountName: string;
}

/** The Bank Sources in the store, with the name of the Account each one feeds. */
export function listBankSources(service: PlenifyService): BankSourceView[] {
  const store = service.store;
  return Object.entries(store.getTable(Tables.sources)).map(([id, s]) => ({
    id,
    connectionId: String(s.connectionId ?? ""),
    name: String(s.name ?? ""),
    ibanMasked: String(s.ibanMasked ?? ""),
    status: String(s.status ?? ""),
    accountName: String(store.getCell(Tables.accounts, String(s.account), "name") ?? ""),
  }));
}
