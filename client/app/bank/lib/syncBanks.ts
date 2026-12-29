import dayjs from "dayjs";
import type PlenifyService from "@app/services/plenify";
import {
  AccountChoice,
  AccountChoiceTarget,
  applySync,
  bankConnectionState,
  disconnectSources,
  listBankSources,
  restoreSourcesAndBuildSyncRequest,
} from "@app/services/bankIngest";
import { bankApi } from "./api";
import { lastBankSync } from "./lastBankSync";
import { DEMO_PROVIDER } from "./controlPanelLinking";
import { writingData } from "@app/services/dataWriters";
import { StoredConnectionToken, tokenStore } from "./tokenStore";
import { BankConnection, BankSyncError } from "./wire";

export type BankNotice = BankSyncError;

const NOTICE_DATE_FORMAT = "DD MMM";

export interface BankSyncSummary {
  syncedAt: number;
  created: number;
  notices: BankNotice[];
  failure?: string;
}

const rateLimitedNotice = (service: PlenifyService, notice: BankNotice): BankNotice => {
  const source = listBankSources(service).find((s) => s.bankAccountId === notice.accountId);
  const dataAsOf = source?.lastSyncTs ? dayjs(source.lastSyncTs).format("DD MMM HH:mm") : "the first Sync";
  return {
    ...notice,
    message: `${source ? `${source.accountName}: ` : ""}The bank allows no more requests today; data as of ${dataAsOf}`,
  };
};

export const syncBanks = (service: PlenifyService) => writingData(() => fetchAndApply(service));

async function fetchAndApply(service: PlenifyService): Promise<BankSyncSummary> {
  const tokens = await tokenStore.list();
  const {
    request,
    connectionIdsWithoutAccounts,
    connectionIdsAwaitingChoice,
    connectionIdsNeedingRenewal,
    connectionIdsExpiringSoon,
  } = restoreSourcesAndBuildSyncRequest(service, tokens);
  const noticesFor = (
    connectionIds: string[],
    kind: BankNotice["kind"],
    message: (token: StoredConnectionToken) => string
  ) =>
    tokens
      .filter((t) => connectionIds.includes(t.connectionId))
      .map((t): BankNotice => ({ connectionId: t.connectionId, kind, message: message(t) }));
  const preparationNotices: BankNotice[] = [
    ...noticesFor(connectionIdsWithoutAccounts, "other", (t) =>
      `The Bank connection to ${t.institution} has no Accounts on this device; connect it again`),
    ...noticesFor(connectionIdsAwaitingChoice, "other", (t) =>
      `The Bank connection to ${t.institution} has accounts waiting for you to choose them`),
    ...noticesFor(connectionIdsNeedingRenewal, "needs_renewal", (t) =>
      `The Bank connection to ${t.institution} needs renewing; it is not synced until you renew it`),
    ...noticesFor(connectionIdsExpiringSoon, "other", (t) =>
      `The Bank connection to ${t.institution} expires on ${dayjs(t.validUntil).format(NOTICE_DATE_FORMAT)}; renew it to keep syncing`),
  ];
  const recordSyncAndSummarize = (created: number, notices: BankNotice[]): BankSyncSummary => {
    const summary = { syncedAt: Date.now(), created, notices };
    lastBankSync.write(summary);
    return summary;
  };
  if (!request.connections.length) return recordSyncAndSummarize(0, preparationNotices);
  const response = await bankApi.sync(request);
  const responseNotices = response.errors.map((e) =>
    e.kind === "rate_limited" ? rateLimitedNotice(service, e) : e
  );
  await markRefusedConnections(tokens, response.errors);
  const { created } = applySync(service, response);
  return recordSyncAndSummarize(created, [...preparationNotices, ...responseNotices]);
}

export interface CompletedBankConnection {
  token: string;
  connection: BankConnection;
}

async function markRefusedConnections(tokens: StoredConnectionToken[], errors: BankSyncError[]) {
  const refused = new Set(errors.filter((e) => e.kind === "needs_renewal").map((e) => e.connectionId));
  await Promise.all(
    tokens.filter((t) => refused.has(t.connectionId)).map((t) => tokenStore.save({ ...t, needsRenewal: true }))
  );
}

export const saveConnectionToken = ({ token, connection }: CompletedBankConnection) =>
  tokenStore.save({
    connectionId: connection.id,
    token,
    validUntil: connection.validUntil,
    institution: connection.institution.name,
    connection,
  });

export interface ChosenBankAccounts {
  connection: BankConnection;
  choices: AccountChoice[];
}

export interface ReenabledBankSource {
  sourceId: string;
  choice: AccountChoiceTarget;
}

const revokeBankToken = (token: string) =>
  bankApi.removeConnection(token).then(
    ({ revoked }) => revoked,
    () => false
  );

const stillGrantsAccess = (entry: StoredConnectionToken) =>
  entry.connection?.provider !== DEMO_PROVIDER && bankConnectionState(entry) !== "needsRenewal";

export async function revokeBankConnections(): Promise<string[]> {
  const tokens = await tokenStore.list();
  const unrevoked = await Promise.all(
    tokens.map(async (entry) =>
      !(await revokeBankToken(entry.token)) && stillGrantsAccess(entry) ? [entry.institution] : []
    )
  );
  return unrevoked.flat();
}

export const removeBankConnection = (service: PlenifyService, connectionId: string) =>
  writingData(async () => {
    const token = await tokenStore.tokenFor(connectionId);
    const revoked = token ? await revokeBankToken(token) : false;
    await tokenStore.remove(connectionId);
    disconnectSources(service, connectionId);
    return { revoked };
  });
