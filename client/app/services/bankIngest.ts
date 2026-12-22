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
import { transactionTypeOf } from "../models/transaction";
import { currency, DEFAULT_CURRENCY } from "../models/currencies";
import { SourceKind, sourceKindOf, SourceRecordKind } from "../models/sources";
import { AccountKind, accountName, createAccount, DEFAULT_ACCOUNT_KIND } from "./accounts";
import { matchNewRecord } from "./matcher";
import { markPossibleMatch } from "./matchesToReview";
import { coveragePeriodsOf, flagPossibleGapOrDuplicate, isStillKept, recordCompleteSync } from "./coverage";
import { localMidnight } from "./sourceRecords";


const DEMO_BANK_PROVIDER = "mock";
const isDemoBank = (connection: BankConnection) => connection.provider === DEMO_BANK_PROVIDER;

function findSource(service: PlenifyService, bankAccountId: string): string | undefined {
  const sources = service.store.getTable(Tables.sources);
  return Object.keys(sources).find((id) => sources[id].bankAccountId === bankAccountId);
}

export type IgnoreChoice = { action: "ignore" };

export type AccountChoice = { bankAccountId: string } & (AccountChoiceTarget | IgnoreChoice);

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
    findSource(service, bankAccount.id) ??
    (bankAccount.matchKey ? ids.find((id) => sources[id].matchKey === bankAccount.matchKey) : undefined)
  );
}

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
        kind: bankAccount.kind ?? DEFAULT_ACCOUNT_KIND,
      },
    };
  });
}

const comesBackWhenReported = (status: unknown) => status === "unreported" || status === "disconnected";

export function applyAccountChoices(
  service: PlenifyService,
  connection: BankConnection,
  choices: AccountChoice[],
  now = Date.now(),
  otherLiveConnectionIds: ReadonlySet<string> = new Set()
) {
  const store = service.store;
  store.transaction(() => {
    let changed = false;
    const connectionIdsTakenOver = new Set([connection.id]);
    for (const bankAccount of connection.accounts) {
      const linkedSourceId = findLinkedSource(service, bankAccount);
      if (linkedSourceId) {
        const source = store.getRow(Tables.sources, linkedSourceId);
        const heldByAnotherLiveConnection =
          source.connectionId !== connection.id && otherLiveConnectionIds.has(String(source.connectionId));
        if (
          !heldByAnotherLiveConnection &&
          (source.bankAccountId !== bankAccount.id ||
            source.connectionId !== connection.id ||
            comesBackWhenReported(source.status))
        ) {
          connectionIdsTakenOver.add(String(source.connectionId));
          store.setPartialRow(Tables.sources, linkedSourceId, {
            bankAccountId: bankAccount.id,
            connectionId: connection.id,
            ...(comesBackWhenReported(source.status) ? { status: "active" } : {}),
          });
          changed = true;
        }
        continue;
      }
      const choice = choices.find((c) => c.bankAccountId === bankAccount.id);
      if (!choice) continue;
      if (!isApplicable(service, choice)) continue;
      const accountId =
        choice.action === "ignore"
          ? ""
          : accountForChoice(service, choice, bankAccount.currency, isDemoBank(connection), now);
      store.setRow(
        Tables.sources,
        v4(),
        sourceRow(connection, bankAccount, accountId, choice.action === "ignore" ? "ignored" : "active")
      );
      changed = true;
    }
    const reported = new Set(connection.accounts.map((a) => a.id));
    for (const [sourceId, source] of Object.entries(store.getTable(Tables.sources))) {
      if (
        connectionIdsTakenOver.has(String(source.connectionId)) &&
        source.status === "active" &&
        !reported.has(String(source.bankAccountId))
      ) {
        store.setPartialRow(Tables.sources, sourceId, { connectionId: connection.id, status: "unreported" });
        changed = true;
      }
    }
    if (changed) service.updateLastUpdated();
  });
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
  kind: bankAccount.kind ?? DEFAULT_ACCOUNT_KIND,
  status,
  sourceKind: SourceKind.BANK,
  sample: isDemoBank(connection),
});

export type AccountChoiceTarget =
  | { action: "create"; name: string; kind: AccountKind }
  | { action: "addTo"; accountId: string };

const isApplicable = (service: PlenifyService, choice: AccountChoiceTarget | IgnoreChoice) =>
  choice.action !== "addTo" || service.store.hasRow(Tables.accounts, choice.accountId);

function accountForChoice(
  service: PlenifyService,
  choice: AccountChoiceTarget,
  accountCurrency: string,
  sample: boolean,
  now: number
): string {
  if (choice.action === "addTo") return choice.accountId;
  return createAccount(service, { name: choice.name, kind: choice.kind, currency: accountCurrency }, sample, now);
}

export function reenableSource(
  service: PlenifyService,
  sourceId: string,
  choice: AccountChoiceTarget,
  now = Date.now()
) {
  const store = service.store;
  const source = store.getRow(Tables.sources, sourceId);
  if (source.status !== "ignored" || !isApplicable(service, choice)) return;
  store.transaction(() => {
    const accountId = accountForChoice(
      service,
      choice,
      String(source.currency || DEFAULT_CURRENCY),
      source.sample === true,
      now
    );
    store.setPartialRow(Tables.sources, sourceId, { account: accountId, status: "active" });
    service.updateLastUpdated();
  });
}

export type SourceStatus = "active" | "ignored" | "unreported" | "disconnected";

export function disconnectSources(service: PlenifyService, connectionId: string) {
  const store = service.store;
  store.transaction(() => {
    for (const [sourceId, source] of Object.entries(store.getTable(Tables.sources))) {
      if (source.connectionId === connectionId && source.status !== "ignored") {
        store.setPartialRow(Tables.sources, sourceId, { status: "disconnected" });
      }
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
  validUntil?: string;
  needsRenewal?: boolean;
}

export type BankConnectionState = "connected" | "expiringSoon" | "needsRenewal";
const EXPIRING_SOON_MS = 7 * 86_400_000;

export function bankConnectionState(
  { validUntil, needsRenewal }: { validUntil?: string; needsRenewal?: boolean },
  now = Date.now()
): BankConnectionState {
  const expiresAt = validUntil ? Date.parse(validUntil) : Infinity;
  if (needsRenewal || expiresAt <= now) return "needsRenewal";
  return expiresAt - now <= EXPIRING_SOON_MS ? "expiringSoon" : "connected";
}

export function connectionAwaitsChoice(service: PlenifyService, connection: BankConnection): boolean {
  return proposeAccounts(service, connection).some((p) => p.choice);
}

export function restoreSourcesAndBuildSyncRequest(service: PlenifyService, stored: StoredConnection[], now = Date.now()) {
  const storedConnectionIds = new Set(stored.map((s) => s.connectionId));
  for (const { connection } of stored) {
    if (connection) applyAccountChoices(service, connection, [], now, storedConnectionIds);
  }
  const connectionIdsIn = (state: BankConnectionState) =>
    stored.filter((s) => bankConnectionState(s, now) === state).map((s) => s.connectionId);
  const connectionIdsNeedingRenewal = connectionIdsIn("needsRenewal");
  const request = buildSyncRequest(
    service,
    stored.filter((s) => !connectionIdsNeedingRenewal.includes(s.connectionId))
  );
  const connectionIdsWithSources = new Set(
    Object.values(service.store.getTable(Tables.sources)).map((s) => String(s.connectionId))
  );
  const connectionIdsAwaitingChoice = stored
    .filter((s) => s.connection && connectionAwaitsChoice(service, s.connection))
    .map((s) => s.connectionId);
  const connectionIdsWithoutAccounts = stored
    .filter(
      (s) =>
        !connectionIdsWithSources.has(s.connectionId) &&
        !(s.connection && proposeAccounts(service, s.connection).length)
    )
    .map((s) => s.connectionId);
  return {
    request,
    connectionIdsWithoutAccounts,
    connectionIdsAwaitingChoice,
    connectionIdsNeedingRenewal,
    connectionIdsExpiringSoon: connectionIdsIn("expiringSoon"),
  };
}

export interface ApplySyncResult {
  created: number;
  joined: number;
  toReview: number;
}

export function applySync(
  service: PlenifyService,
  response: BankSyncResponse,
  now = Date.now()
): ApplySyncResult {
  const store = service.store;
  const categorize = createCategorizer(service.getCategories());
  const result: ApplySyncResult = { created: 0, joined: 0, toReview: 0 };

  store.transaction(() => {
    for (const { accountId: bankAccountId, transactions, complete } of response.accounts) {
      const sourceId = findSource(service, bankAccountId);
      if (!sourceId) continue;
      const source = store.getRow(Tables.sources, sourceId);
      if (source.status !== "active") continue;
      const accountId = String(source.account);
      const sample = source.sample === true;

      const records = store.getTable(Tables.sourceRecords);
      const recordByReference = new Map(
        Object.entries(records)
          .filter(([, r]) => r.source === sourceId)
          .map(([id, r]) => [String(r.entryReference), id])
      );

      const periodsBefore = coveragePeriodsOf(service, sourceId);
      const deliveredDates: string[] = [];
      let cursor = String(source.cursor ?? "");
      for (const row of transactions) {
        if (row.status !== "booked" || !row.bookingDate) continue;
        if (row.bookingDate > cursor) cursor = row.bookingDate;
        const raw = rawFields(row);
        const recordId = recordByReference.get(row.externalId);
        if (recordId) {
          store.setPartialRow(Tables.sourceRecords, recordId, raw);
          if (isStillKept(service, store.getRow(Tables.sourceRecords, recordId))) deliveredDates.push(row.bookingDate);
          continue;
        }
        deliveredDates.push(row.bookingDate);
        const newRecordId = v4();
        store.setRow(Tables.sourceRecords, newRecordId, {
          kind: SourceRecordKind.BANK,
          source: sourceId,
          entryReference: row.externalId,
          ...raw,
          transaction: "",
          dismissed: false,
        });
        recordByReference.set(row.externalId, newRecordId);
        const { outcome } = matchNewRecord(service, newRecordId);
        if (outcome === "joined") {
          result.joined++;
          continue;
        }
        const transactionId = createTransaction(service, row, { accountId, sample }, categorize);
        store.setCell(Tables.sourceRecords, newRecordId, "transaction", transactionId);
        if (outcome === "toReview") {
          markPossibleMatch(service, transactionId);
          result.toReview++;
        } else {
          flagPossibleGapOrDuplicate(service, transactionId);
          result.created++;
        }
      }

      if (complete) {
        store.setPartialRow(Tables.sources, sourceId, {
          ...(cursor ? { cursor } : {}),
          lastSyncTs: now,
        });
        recordCompleteSync(service, sourceId, periodsBefore, deliveredDates, now);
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
  { accountId, sample }: { accountId: string; sample: boolean },
  categorize: (text: string) => string
): string {
  const transactionId = v4();
  const suggestion = categorize(`${row.description} ${row.counterparty ?? ""}`);
  service.addTransaction({
    id: transactionId,
    accountId,
    sample,
    transactionType: transactionTypeOf(row.amount),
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
  kind: AccountKind;
  bankAccountId: string;
  connectionId: string;
  institution: string;
  name: string;
  ibanMasked: string;
  status: SourceStatus;
  accountName: string;
  lastSyncTs?: number;
}

export function listBankSources(service: PlenifyService): BankSourceView[] {
  const store = service.store;
  return Object.entries(store.getTable(Tables.sources))
    .filter(([, s]) => sourceKindOf(s) === SourceKind.BANK)
    .map(([id, s]) => ({
      id,
      bankAccountId: String(s.bankAccountId ?? ""),
      kind: String(s.kind || DEFAULT_ACCOUNT_KIND) as AccountKind,
      connectionId: String(s.connectionId ?? ""),
      institution: String(s.institution ?? ""),
      name: String(s.name ?? ""),
      ibanMasked: String(s.ibanMasked ?? ""),
      status: String(s.status ?? "") as SourceStatus,
      ...(s.lastSyncTs ? { lastSyncTs: Number(s.lastSyncTs) } : {}),
      accountName: String(store.getCell(Tables.accounts, String(s.account), "name") ?? ""),
    }));
}

export interface InstitutionNotConnectedHere {
  institution: string;
  sources: BankSourceView[];
}

export function sourcesNotConnectedHere(
  service: PlenifyService,
  connectionIdsHere: readonly string[]
): InstitutionNotConnectedHere[] {
  const groups = new Map<string, BankSourceView[]>();
  for (const source of listBankSources(service)) {
    if (source.status === "ignored" || connectionIdsHere.includes(source.connectionId)) continue;
    groups.set(source.institution, [...(groups.get(source.institution) ?? []), source]);
  }
  return [...groups].map(([institution, sources]) => ({ institution, sources }));
}
