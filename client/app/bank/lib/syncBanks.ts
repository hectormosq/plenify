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
import { tokenStore } from "./tokenStore";
import { BankConnection, BankSyncError } from "./wire";

export type BankNotice = BankSyncError;

export interface BankSyncSummary {
  syncedAt: number;
  created: number;
  connectionCount: number;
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
  const { request, connectionIdsWithoutAccounts, connectionIdsAwaitingChoice } =
    restoreSourcesAndBuildSyncRequest(service, tokens);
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
  ];
  const recordSyncAndSummarize = (created: number, notices: BankNotice[]): BankSyncSummary => {
    const syncedAt = Date.now();
    lastBankSync.write(syncedAt);
    return { syncedAt, created, connectionCount: tokens.length, notices };
  };
  if (!request.connections.length) return recordSyncAndSummarize(0, preparationNotices);
  const response = await bankApi.sync(request);
  const responseNotices = response.errors.map((e) =>
    e.kind === "rate_limited" ? rateLimitedNotice(service, e) : e
  );
  const { created } = applySync(service, response);
  return recordSyncAndSummarize(created, [...preparationNotices, ...responseNotices]);
}

export interface CompletedBankConnection {
  token: string;
  connection: BankConnection;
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
