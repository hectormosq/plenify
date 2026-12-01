import crypto from "node:crypto";
import { Router, Request, Response, NextFunction } from "express";
import { BankProvider } from "./providers/BankProvider.js";
import { ConnectionStore } from "./connectionStore.js";
import { requireBankApiKey } from "./auth.js";
import {
  BankAccount,
  Connection,
  NormalizedTransaction,
  PublicConnection,
} from "./types.js";

const DAY_MS = 86400 * 1000;
/** Re-fetch this many days before the last known booking to catch late entries. */
export const OVERLAP_DAYS = 7;
const DEFAULT_CONSENT_SECONDS = 180 * 86400;

export interface BankRouterDeps {
  provider: BankProvider;
  store: ConnectionStore;
  apiKey?: string;
  redirectUrl: string;
  initialHistoryDays: number;
  now?: () => Date;
}

const toPublic = ({ sessionId: _s, ...rest }: Connection): PublicConnection =>
  rest;

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const isIsoDate = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

type Handler = (req: Request, res: Response) => Promise<void>;
const wrap =
  (fn: Handler) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

export function computeDateFrom(
  since: string | undefined,
  now: Date,
  initialHistoryDays: number
): string {
  if (isIsoDate(since)) {
    return isoDate(new Date(Date.parse(`${since}T00:00:00Z`) - OVERLAP_DAYS * DAY_MS));
  }
  return isoDate(new Date(now.getTime() - initialHistoryDays * DAY_MS));
}

/**
 * The Next.js proxy forwards the signed-in user's browser details as
 * `x-plenify-psu-*` headers when the user triggered the request. They become the
 * provider's PSU headers ("user is present"), which lifts the banks' limit on
 * background fetches. Without them the fetch counts as unattended.
 */
const PSU_HEADERS: Record<string, string> = {
  "x-plenify-psu-ip-address": "Psu-Ip-Address",
  "x-plenify-psu-user-agent": "Psu-User-Agent",
  "x-plenify-psu-accept": "Psu-Accept",
  "x-plenify-psu-accept-language": "Psu-Accept-Language",
  "x-plenify-psu-accept-encoding": "Psu-Accept-Encoding",
  "x-plenify-psu-referer": "Psu-Referer",
};

export function psuFromRequest(req: Request): Record<string, string> | undefined {
  const psu: Record<string, string> = {};
  for (const [incoming, outgoing] of Object.entries(PSU_HEADERS)) {
    const v = req.header(incoming);
    if (v) psu[outgoing] = v;
  }
  return psu["Psu-Ip-Address"] && psu["Psu-User-Agent"] ? psu : undefined;
}

export function createBankRouter(deps: BankRouterDeps): Router {
  const { provider, store } = deps;
  const now = deps.now ?? (() => new Date());
  const router = Router();

  router.use("/bank", requireBankApiKey(deps.apiKey));

  router.get(
    "/bank/institutions",
    wrap(async (req, res) => {
      const country = String(req.query.country ?? "").toUpperCase();
      if (!/^[A-Z]{2}$/.test(country)) {
        res.status(400).json({ error: "country (ISO 3166-1 alpha-2) is required" });
        return;
      }
      const institutions = await provider.listInstitutions(country);
      res.json({ data: { provider: provider.id, institutions } });
    })
  );

  router.get(
    "/bank/connections",
    wrap(async (_req, res) => {
      res.json({ data: { connections: store.list().map(toPublic) } });
    })
  );

  router.post(
    "/bank/connections",
    wrap(async (req, res) => {
      const { name, country } = req.body?.institution ?? {};
      if (typeof name !== "string" || typeof country !== "string") {
        res.status(400).json({ error: "institution.name and institution.country are required" });
        return;
      }
      const institution = (await provider.listInstitutions(country)).find(
        (i) => i.name === name
      );
      if (!institution) {
        res.status(404).json({ error: "Unknown institution" });
        return;
      }
      const consentSeconds = Math.min(
        institution.maxConsentSeconds ?? DEFAULT_CONSENT_SECONDS,
        DEFAULT_CONSENT_SECONDS
      );
      // Leave a small margin so the bank never rejects it as too long.
      const validUntil = new Date(now().getTime() + consentSeconds * 1000 - 60 * 1000);
      const state = crypto.randomUUID();
      store.addPending({ state, institution: { name, country } });
      const { url } = await provider.startAuth({
        institution: { name, country },
        redirectUrl: deps.redirectUrl,
        state,
        validUntil,
      });
      res.json({ data: { url } });
    })
  );

  router.post(
    "/bank/connections/complete",
    wrap(async (req, res) => {
      const { code, state } = req.body ?? {};
      if (typeof code !== "string" || typeof state !== "string") {
        res.status(400).json({ error: "code and state are required" });
        return;
      }
      const pending = store.takePending(state);
      if (!pending) {
        res.status(400).json({ error: "Unknown or expired authorization state" });
        return;
      }
      const auth = await provider.completeAuth(code);
      const id = crypto.randomUUID();
      const connection: Connection = {
        id,
        provider: provider.id,
        sessionId: auth.sessionId,
        institution: pending.institution,
        validUntil: auth.validUntil,
        createdAt: now().toISOString(),
        accounts: auth.accounts.map((a) => ({ ...a, connectionId: id })),
      };
      store.save(connection);
      res.json({ data: { connection: toPublic(connection) } });
    })
  );

  router.delete(
    "/bank/connections/:id",
    wrap(async (req, res) => {
      const connection = store.get(req.params.id);
      if (!connection) {
        res.status(404).json({ error: "Not found" });
        return;
      }
      await provider.revoke(connection.sessionId);
      store.remove(connection.id);
      res.json({ data: { ok: true } });
    })
  );

  /**
   * Body: { since?: { [accountId]: "YYYY-MM-DD" } } — the latest booking date the
   * browser already has per account. The browser owns that cursor because it owns
   * the data; if IndexedDB is wiped, it simply sends nothing and gets full history.
   */
  router.post(
    "/bank/sync",
    wrap(async (req, res) => {
      const since: Record<string, string> =
        req.body?.since && typeof req.body.since === "object" ? req.body.since : {};
      const accounts: BankAccount[] = [];
      const transactions: NormalizedTransaction[] = [];
      const errors: { accountId: string; connectionId: string; message: string }[] = [];
      const psu = psuFromRequest(req);

      for (const connection of store.list()) {
        const expired = Date.parse(connection.validUntil) < now().getTime();
        for (const account of connection.accounts) {
          accounts.push(account);
          if (expired) {
            errors.push({
              accountId: account.id,
              connectionId: connection.id,
              message: "Consent expired — reconnect this bank",
            });
            continue;
          }
          try {
            const dateFrom = computeDateFrom(since[account.id], now(), deps.initialHistoryDays);
            transactions.push(...(await provider.fetchTransactions(account.id, dateFrom, psu)));
          } catch (e) {
            errors.push({
              accountId: account.id,
              connectionId: connection.id,
              message: e instanceof Error ? e.message : "Sync failed",
            });
          }
        }
      }

      res.json({
        data: { syncedAt: now().toISOString(), accounts, transactions, errors },
      });
    })
  );

  // Never leak provider error bodies (they may contain account details).
  router.use("/bank", (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error("[bank]", err instanceof Error ? err.message : err);
    res.status(502).json({ error: "Bank provider request failed" });
  });

  return router;
}
