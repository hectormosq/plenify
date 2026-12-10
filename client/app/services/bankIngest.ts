import { v4 } from "uuid";
import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import type {
  BankConnection,
  BankConnectionAccount,
  BankSyncRequest,
  BankSyncResponse,
  BankEntry,
} from "../bank/lib/wire";
import { createCategorizer } from "../bank/lib/categorize";
import { TransactionType } from "../models/transaction";
import { currency, DEFAULT_CURRENCY } from "../models/currencies";


export type AccountKind = "Current" | "Savings" | "Card" | "Cash" | "Investment";

function findSource(service: PlenifyService, bankAccountId: string): string | undefined {
  const sources = service.store.getTable(Tables.sources);
  return Object.keys(sources).find((id) => sources[id].bankAccountId === bankAccountId);
}

export type AccountChoice = { bankAccountId: string } & (AccountChoiceTarget | { action: "ignore" });

export interface AccountProposal {
  bankAccount: BankConnectionAccount;
  linked?: { accountId: string; accountName: string };
  ignored?: boolean;
  choice?: AccountChoice;
}

function findLinkedSource(service: PlenifyService, bankAccount: BankConnectionAccount): string | undefined {
  const sources = service.store.getTable(Tables.sources);
  const ids = Object.keys(sources);
  return (
    ids.find((id) => sources[id].bankAccountId === bankAccount.id) ??
    (bankAccount.matchKey ? ids.find((id) => sources[id].matchKey === bankAccount.matchKey) : undefined)
  );
}

const accountName = (service: PlenifyService, accountId: string) =>
  String(service.store.getCell(Tables.accounts, accountId, "name") ?? "");

export function proposeAccounts(service: PlenifyService, connection: BankConnection): AccountProposal[] {
  return connection.accounts.map((bankAccount) => {
    const sourceId = findLinkedSource(service, bankAccount);
    if (sourceId) {
      const source = service.store.getRow(Tables.sources, sourceId);
      if (source.status === "ignored") return { bankAccount, ignored: true };
      const accountId = String(source.account ?? "");
      return { bankAccount, linked: { accountId, accountName: accountName(service, accountId) } };
    }
    return {
      bankAccount,
      choice: {
        bankAccountId: bankAccount.id,
        action: "create",
        name: bankAccount.name,
        kind: bankAccount.kind ?? "Current",
      },
    };
  });
}

export function applyAccountChoices(
  service: PlenifyService,
  connection: BankConnection,
  choices: AccountChoice[],
  now = Date.now()
) {
  const store = service.store;
  store.transaction(() => {
    let changed = false;
    for (const bankAccount of connection.accounts) {
      const linkedSourceId = findLinkedSource(service, bankAccount);
      if (linkedSourceId) {
        const source = store.getRow(Tables.sources, linkedSourceId);
        if (source.bankAccountId !== bankAccount.id || source.connectionId !== connection.id) {
          store.setPartialRow(Tables.sources, linkedSourceId, {
            bankAccountId: bankAccount.id,
            connectionId: connection.id,
          });
          changed = true;
        }
        continue;
      }
      const choice = choices.find((c) => c.bankAccountId === bankAccount.id);
      if (!choice) continue;
      if (choice.action === "addTo" && !store.hasRow(Tables.accounts, choice.accountId)) continue;
      const accountId =
        choice.action === "ignore" ? "" : accountForChoice(service, choice, bankAccount.currency, now);
      store.setRow(
        Tables.sources,
        v4(),
        choice.action === "ignore"
          ? sourceRow(connection, bankAccount, "", "ignored")
          : sourceRow(connection, bankAccount, accountId, "active")
      );
      changed = true;
    }
    if (changed) service.updateLastUpdated();
  });
}

export interface AccountView {
  id: string;
  name: string;
  kind: AccountKind;
}

export function listAccounts(service: PlenifyService): AccountView[] {
  return Object.entries(service.store.getTable(Tables.accounts)).map(([id, a]) => ({
    id,
    name: String(a.name ?? ""),
    kind: String(a.kind ?? "Current") as AccountKind,
  }));
}

const sourceRow = (
  connection: BankConnection,
  bankAccount: BankConnectionAccount,
  accountId: string,
  status: SourceStatus
) => ({
  account: accountId,
  bankAccountId: bankAccount.id,
  matchKey: bankAccount.matchKey ?? "",
  connectionId: connection.id,
  institution: connection.institution.name,
  name: bankAccount.name,
  ibanMasked: bankAccount.ibanMasked ?? "",
  currency: bankAccount.currency,
  status,
});

export type AccountChoiceTarget =
  | { action: "create"; name: string; kind: AccountKind }
  | { action: "addTo"; accountId: string };

function accountForChoice(
  service: PlenifyService,
  choice: AccountChoiceTarget,
  accountCurrency: string,
  now: number
): string {
  if (choice.action === "addTo") return choice.accountId;
  const accountId = v4();
  service.store.setRow(Tables.accounts, accountId, {
    name: choice.name,
    kind: choice.kind,
    currency: accountCurrency,
    sample: false,
    createdTs: now,
  });
  return accountId;
}

export function reenableSource(
  service: PlenifyService,
  sourceId: string,
  choice: AccountChoiceTarget,
  now = Date.now()
) {
  const store = service.store;
  const source = store.getRow(Tables.sources, sourceId);
  if (source.status !== "ignored") return;
  if (choice.action === "addTo" && !store.hasRow(Tables.accounts, choice.accountId)) return;
  store.transaction(() => {
    const accountId = accountForChoice(service, choice, String(source.currency || DEFAULT_CURRENCY), now);
    store.setPartialRow(Tables.sources, sourceId, { account: accountId, status: "active" });
    service.updateLastUpdated();
  });
}

export type SourceStatus = "active" | "ignored";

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

export function connectionAwaitsChoice(service: PlenifyService, connection: BankConnection): boolean {
  return proposeAccounts(service, connection).some((p) => p.choice);
}

export function restoreSourcesAndBuildSyncRequest(service: PlenifyService, stored: StoredConnection[], now = Date.now()) {
  for (const { connection } of stored) {
    if (connection) applyAccountChoices(service, connection, [], now);
  }
  const request = buildSyncRequest(service, stored);
  const connectionIdsWithSources = new Set(
    Object.values(service.store.getTable(Tables.sources)).map((s) => String(s.connectionId))
  );
  const connectionIdsAwaitingChoice = stored
    .filter((s) => s.connection && connectionAwaitsChoice(service, s.connection))
    .map((s) => s.connectionId);
  const connectionIdsWithoutAccounts = stored
    .filter((s) => !connectionIdsWithSources.has(s.connectionId) && !connectionIdsAwaitingChoice.includes(s.connectionId))
    .map((s) => s.connectionId);
  return { request, connectionIdsWithoutAccounts, connectionIdsAwaitingChoice };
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
  bankAccountId: string;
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
    bankAccountId: String(s.bankAccountId ?? ""),
    connectionId: String(s.connectionId ?? ""),
    name: String(s.name ?? ""),
    ibanMasked: String(s.ibanMasked ?? ""),
    status: String(s.status ?? ""),
    accountName: String(store.getCell(Tables.accounts, String(s.account), "name") ?? ""),
  }));
}
