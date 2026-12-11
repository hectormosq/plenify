import dayjs from "dayjs";
import type PlenifyService from "@app/services/plenify";
import {
  AccountChoice,
  AccountChoiceTarget,
  applySync,
  listBankSources,
  restoreSourcesAndBuildSyncRequest,
} from "@app/services/bankIngest";
import { bankApi } from "./api";
import { lastBankSync } from "./lastBankSync";
import { StoredConnectionToken, tokenStore } from "./tokenStore";
import { BankConnection, BankSyncError } from "./wire";

export type BankNotice = BankSyncError;

const DAYS_FORMAT = "DD MMM";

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

export async function syncBanks(service: PlenifyService): Promise<BankSyncSummary> {
  const tokens = await tokenStore.list();
  const {
    request,
    connectionIdsWithoutAccounts,
    connectionIdsAwaitingChoice,
    connectionIdsNeedingRenewal,
    connectionIdsExpiringSoon,
  } = restoreSourcesAndBuildSyncRequest(service, tokens);
  const preparationNotices: BankNotice[] = [
    ...tokens
      .filter((t) => connectionIdsWithoutAccounts.includes(t.connectionId))
      .map((t): BankNotice => ({
        connectionId: t.connectionId,
        kind: "other",
        message: `The Bank connection to ${t.institution} has no Accounts on this device; connect it again`,
      })),
    ...tokens
      .filter((t) => connectionIdsAwaitingChoice.includes(t.connectionId))
      .map((t): BankNotice => ({
        connectionId: t.connectionId,
        kind: "other",
        message: `The Bank connection to ${t.institution} has accounts waiting for you to choose them`,
      })),
    ...tokens
      .filter((t) => connectionIdsNeedingRenewal.includes(t.connectionId))
      .map((t): BankNotice => ({
        connectionId: t.connectionId,
        kind: "needs_renewal",
        message: `The Bank connection to ${t.institution} needs renewing; it is not synced until you renew it`,
      })),
    ...tokens
      .filter((t) => connectionIdsExpiringSoon.includes(t.connectionId))
      .map((t): BankNotice => ({
        connectionId: t.connectionId,
        kind: "other",
        message: `The Bank connection to ${t.institution} expires on ${dayjs(t.validUntil).format(DAYS_FORMAT)}; renew it to keep syncing`,
      })),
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
