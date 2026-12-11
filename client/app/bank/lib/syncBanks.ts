import type PlenifyService from "@app/services/plenify";
import {
  AccountChoice,
  AccountChoiceTarget,
  applyAccountChoices,
  applySync,
  reenableSource,
  restoreSourcesAndBuildSyncRequest,
} from "@app/services/bankIngest";
import { bankApi } from "./api";
import { tokenStore } from "./tokenStore";
import { BankConnection, BankSyncError } from "./wire";

export interface BankSyncSummary {
  syncedAt: number;
  created: number;
  errors: BankSyncError[];
  failure?: string;
}

export async function syncBanks(service: PlenifyService): Promise<BankSyncSummary> {
  const tokens = await tokenStore.list();
  const { request, connectionIdsWithoutAccounts, connectionIdsAwaitingChoice } =
    restoreSourcesAndBuildSyncRequest(service, tokens);
  const preparationErrors: BankSyncError[] = [
    ...tokens
      .filter((t) => connectionIdsWithoutAccounts.includes(t.connectionId))
      .map((t): BankSyncError => ({
        connectionId: t.connectionId,
        kind: "other",
        message: `The Bank connection to ${t.institution} has no Accounts on this device; connect it again`,
      })),
    ...tokens
      .filter((t) => connectionIdsAwaitingChoice.includes(t.connectionId))
      .map((t): BankSyncError => ({
        connectionId: t.connectionId,
        kind: "other",
        message: `The Bank connection to ${t.institution} has accounts waiting for you to choose them`,
      })),
  ];
  if (!request.connections.length) return { syncedAt: Date.now(), created: 0, errors: preparationErrors };
  const response = await bankApi.sync(request);
  const { created } = applySync(service, response);
  return { syncedAt: Date.now(), created, errors: [...preparationErrors, ...response.errors] };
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

export function chooseAccountsAndSync(
  service: PlenifyService,
  { connection, choices }: ChosenBankAccounts
): Promise<BankSyncSummary> {
  applyAccountChoices(service, connection, choices);
  return syncBanks(service);
}

export interface ReenabledBankSource {
  sourceId: string;
  choice: AccountChoiceTarget;
}

export function reenableSourceAndSync(
  service: PlenifyService,
  { sourceId, choice }: ReenabledBankSource
): Promise<BankSyncSummary> {
  reenableSource(service, sourceId, choice);
  return syncBanks(service);
}
