import fs from "node:fs";
import { BankProvider, BankProviderError, FetchedTransactions, PsuHeaders } from "../BankProvider.js";
import {
  CompletedAuth,
  Institution,
  NormalizedTransaction,
  StartAuthResult,
} from "../../types.js";
import { signEnableBankingJwt } from "./jwt.js";
import {
  EbAccount,
  EbTransaction,
  mapAccount,
  mapTransactions,
} from "./mapper.js";

/** Safety stop against a provider that keeps returning continuation keys. */
export const MAX_PAGES = 200;

export class EnableBankingError extends Error {
  constructor(message: string, public status: number, public body?: unknown) {
    super(message);
  }
}

const isRateLimit = (e: unknown) =>
  e instanceof EnableBankingError &&
  (e.status === 429 || JSON.stringify(e.body ?? "").includes("RATE_LIMIT"));

export class EnableBankingProvider implements BankProvider {
  readonly id = "enablebanking";
  private privateKey: string;

  constructor(
    private applicationId: string,
    privateKeyPath: string,
    private baseUrl = "https://api.enablebanking.com",
    private fetchImpl: typeof fetch = fetch
  ) {
    this.privateKey = fs.readFileSync(privateKeyPath, "utf8");
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {}
  ): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${signEnableBankingJwt(
          this.applicationId,
          this.privateKey
        )}`,
        "Content-Type": "application/json",
        ...extraHeaders,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let parsed: unknown = text || undefined;
    try {
      parsed = text ? JSON.parse(text) : undefined;
    } catch {
      // Gateways and rate limiters can answer with HTML or plain text.
      if (res.ok) {
        throw new EnableBankingError(
          `Enable Banking ${method} ${path} returned a non-JSON body`,
          res.status
        );
      }
    }
    if (!res.ok) {
      throw new EnableBankingError(
        `Enable Banking ${method} ${path} failed with ${res.status}`,
        res.status,
        parsed
      );
    }
    return parsed as T;
  }

  async listInstitutions(country: string): Promise<Institution[]> {
    const { aspsps } = await this.request<{
      aspsps: {
        name: string;
        country: string;
        logo?: string;
        maximum_consent_validity?: number;
        psu_types?: string[];
      }[];
    }>("GET", `/aspsps?country=${encodeURIComponent(country)}&psu_type=personal`);
    return aspsps.map((a) => ({
      name: a.name,
      country: a.country,
      logo: a.logo,
      maxConsentSeconds: a.maximum_consent_validity,
    }));
  }

  async startAuth({
    institution,
    redirectUrl,
    state,
    validUntil,
  }: Parameters<BankProvider["startAuth"]>[0]): Promise<StartAuthResult> {
    const { url } = await this.request<{ url: string }>("POST", "/auth", {
      access: { valid_until: validUntil.toISOString() },
      aspsp: { name: institution.name, country: institution.country },
      state,
      redirect_url: redirectUrl,
      psu_type: "personal",
    });
    return { url };
  }

  async completeAuth(code: string): Promise<CompletedAuth> {
    const session = await this.request<{
      session_id: string;
      accounts: EbAccount[];
      aspsp: { name: string };
      access: { valid_until: string };
    }>("POST", "/sessions", { code });
    return {
      sessionId: session.session_id,
      validUntil: session.access.valid_until,
      accounts: session.accounts.map((a) => mapAccount(a, session.aspsp.name)),
    };
  }

  async fetchTransactions(
    accountId: string,
    dateFrom: string,
    psu?: PsuHeaders,
    localAccountId = accountId
  ): Promise<FetchedTransactions> {
    const all: EbTransaction[] = [];
    const booked = () => mapTransactions(localAccountId, all).filter((t) => t.status === "booked");
    let continuationKey: string | null | undefined;
    let page = 0;
    do {
      const params = new URLSearchParams({ date_from: dateFrom });
      if (continuationKey) params.set("continuation_key", continuationKey);
      try {
        const res = await this.request<{
          transactions: EbTransaction[];
          continuation_key?: string | null;
        }>(
          "GET",
          `/accounts/${encodeURIComponent(accountId)}/transactions?${params}`,
          undefined,
          psu
        );
        all.push(...res.transactions);
        continuationKey = res.continuation_key;
      } catch (e) {
        if (!all.length && !isRateLimit(e)) throw e;
        throw new BankProviderError(
          e instanceof Error ? e.message : "Fetching transactions failed",
          isRateLimit(e) ? "rate_limited" : "other",
          booked()
        );
      }
      page++;
    } while (continuationKey && page < MAX_PAGES);

    return { transactions: booked(), complete: !continuationKey };
  }

  async revoke(sessionId: string): Promise<void> {
    try {
      await this.request("DELETE", `/sessions/${encodeURIComponent(sessionId)}`);
    } catch (e) {
      if (e instanceof EnableBankingError && [404, 410].includes(e.status)) return;
      throw e;
    }
  }
}
