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


export type AccountKind = "Current" | "Savings" | "Card" | "Cash" | "Investment";

function findSource(service: PlenifyService, bankAccountId: string): string | undefined {
  const sources = service.store.getTable(Tables.sources);
  return Object.keys(sources).find((id) => sources[id].bankAccountId === bankAccountId);
}

export function applyConnection(
  service: PlenifyService,
  connection: BankConnection,
  now = Date.now()
) {
  const store = service.store;
  const missing = connection.accounts.filter((account) => !findSource(service, account.id));
  if (!missing.length) return;
  store.transaction(() => {
    for (const account of missing) {
      const accountId = v4();
      store.setRow(Tables.accounts, accountId, {
        name: account.name,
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

export interface StoredConnection {
  connectionId: string;
  token: string;
  connection?: BankConnection;
}

export function restoreSourcesAndBuildSyncRequest(service: PlenifyService, stored: StoredConnection[], now = Date.now()) {
  for (const { connection } of stored) {
    if (connection) applyConnection(service, connection, now);
  }
  const request = buildSyncRequest(service, stored);
  const tokensWithAccounts = new Set(request.connections.map((c) => c.token));
  const connectionIdsWithoutAccounts = stored
    .filter((s) => !tokensWithAccounts.has(s.token))
    .map((s) => s.connectionId);
  return { request, connectionIdsWithoutAccounts };
}

const localMidnight = (isoDate: string) => {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export interface ApplySyncResult {
  created: number;
}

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
    date: localMidnight(row.bookingDate),
    description: row.description,
    amount: Math.abs(row.amount),
    currency: row.currency as currency,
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
