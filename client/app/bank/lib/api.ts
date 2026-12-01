import {
  BankAccount,
  Institution,
  NormalizedTransaction,
  PublicConnection,
  SyncError,
} from "./types";

export class BankApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/bank/${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new BankApiError(body?.error ?? `Request failed (${res.status})`, res.status);
  }
  return body.data as T;
}

export const bankApi = {
  institutions: (country: string) =>
    call<{ provider: string; institutions: Institution[] }>(
      `institutions?country=${encodeURIComponent(country)}`
    ),

  connections: () =>
    call<{ connections: PublicConnection[] }>("connections"),

  startConnection: (institution: Pick<Institution, "name" | "country">) =>
    call<{ url: string }>("connections", {
      method: "POST",
      body: JSON.stringify({ institution }),
    }),

  completeConnection: (code: string, state: string) =>
    call<{ connection: PublicConnection }>("connections/complete", {
      method: "POST",
      body: JSON.stringify({ code, state }),
    }),

  removeConnection: (id: string) =>
    call<{ ok: true }>(`connections/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  sync: (since: Record<string, string>) =>
    call<{
      syncedAt: string;
      accounts: BankAccount[];
      transactions: NormalizedTransaction[];
      errors: SyncError[];
    }>("sync", { method: "POST", body: JSON.stringify({ since }) }),
};
