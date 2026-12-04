import type PlenifyService from "@app/services/plenify";
import { applySync, prepareSync } from "@app/services/bankIngest";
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
  const { request, withoutAccounts } = prepareSync(service, tokens);
  const reconnect: BankSyncError[] = withoutAccounts.map((connectionId) => ({
    connectionId,
    kind: "other",
    message: "This bank has no accounts on this device; connect it again",
  }));
  if (!request.connections.length) return { syncedAt: Date.now(), created: 0, errors: reconnect };
  const response = await bankApi.sync(request);
  const { created } = applySync(service, response);
  return { syncedAt: Date.now(), created, errors: [...reconnect, ...response.errors] };
}

export interface CompletedBankConnection {
  token: string;
  connection: BankConnection;
}

export async function connectAndSync(
  service: PlenifyService,
  { token, connection }: CompletedBankConnection
): Promise<BankSyncSummary> {
  await tokenStore.save({
    connectionId: connection.id,
    token,
    validUntil: connection.validUntil,
    institution: connection.institution.name,
    connection,
  });
  return syncBanks(service);
}
