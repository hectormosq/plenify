import { BankConnection, BankInstitution, BankSyncRequest, BankSyncResponse } from "./wire";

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
    call<{ provider: string; institutions: BankInstitution[] }>(
      `institutions?country=${encodeURIComponent(country)}`
    ),

  /** Sets the pending-authorisation cookie and returns the bank login URL. */
  startConnection: (institution: Pick<BankInstitution, "name" | "country">) =>
    call<{ url: string }>("connections", {
      method: "POST",
      body: JSON.stringify({ institution }),
    }),

  completeConnection: (code: string, state: string) =>
    call<{ token: string; connection: BankConnection }>("connections/complete", {
      method: "POST",
      body: JSON.stringify({ code, state }),
    }),

  sync: (request: BankSyncRequest) =>
    call<BankSyncResponse>("sync", { method: "POST", body: JSON.stringify(request) }),
};
