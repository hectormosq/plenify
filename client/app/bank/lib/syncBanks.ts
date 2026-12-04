import type PlenifyService from "@app/services/plenify";
import { applyConnection, applySync, buildSyncRequest } from "@app/services/bankIngest";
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
  const request = buildSyncRequest(service, tokens);
  if (!request.connections.length) return { syncedAt: Date.now(), created: 0, errors: [] };
  const response = await bankApi.sync(request);
  const { created } = applySync(service, response);
  return { syncedAt: Date.now(), created, errors: response.errors };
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
  });
  applyConnection(service, connection);
  return syncBanks(service);
}
