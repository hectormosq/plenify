import type PlenifyService from "@app/services/plenify";
import { applyConnection, applySync, buildSyncRequest } from "@app/services/bankIngest";
import { bankApi } from "./api";
import { tokenStore } from "./tokenStore";
import { BankConnection, BankSyncError } from "./wire";

/** The outcome of the last Sync, shown next to the Refresh button. */
export interface BankSyncSummary {
  syncedAt: number;
  created: number;
  errors: BankSyncError[];
  /** The request itself failed (server down, signed out…). */
  failure?: string;
}

/** One Sync over every Bank connection this browser holds a token for. */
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

/**
 * Keeps a new connection's token on this device, turns its accounts into
 * Accounts, then runs the Sync that downloads their history.
 */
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
