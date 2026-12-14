import crypto from "node:crypto";
import { Router, Request, Response, NextFunction } from "express";
import { BankProvider, BankProviderError } from "./providers/BankProvider.js";
import { requireBankApiKey, requireOwner, ownerOf } from "./auth.js";
import { open, seal, sign, verify, readCookie } from "./token.js";
import {
  AccountSyncResult,
  BankAccount,
  Connection,
  Institution,
  PublicConnection,
  SyncAccountRequest,
  SyncError,
} from "./types.js";

const DAY_SECONDS = 86400;
const DAY_MS = DAY_SECONDS * 1000;
/** Re-fetch this many days before the last known booking to catch late entries. */
export const OVERLAP_DAYS = 7;
const DEFAULT_CONSENT_SECONDS = 180 * DAY_SECONDS;
const GUEST_TOKEN_MS = 7 * DAY_MS;

const isGuestOwner = (owner: string) => owner.startsWith("guest:");

export const PENDING_COOKIE = "plenify_bank_pending";
const PENDING_TTL_SECONDS = 30 * 60;

interface PendingAuth {
  state: string;
  owner: string;
  provider: string;
  institution: Pick<Institution, "name" | "country">;
  expires: number;
}

export interface BankRouterDeps {
  mockProvider: BankProvider;
  realProvider?: BankProvider;
  realBankUsers: readonly string[];
  apiKey?: string;
  tokenKey?: string;
  redirectUrl: string;
  initialHistoryDays: number;
  now?: () => Date;
}

const toPublic = ({ sessionId: _s, owner: _o, ...rest }: Connection): PublicConnection => rest;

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

const PSU_HEADERS: Record<string, string> = {
  "x-plenify-psu-ip-address": "Psu-Ip-Address",
  "x-plenify-psu-user-agent": "Psu-User-Agent",
  "x-plenify-psu-accept": "Psu-Accept",
  "x-plenify-psu-accept-language": "Psu-Accept-Language",
  "x-plenify-psu-accept-encoding": "Psu-Accept-Encoding",
  "x-plenify-psu-referer": "Psu-Referer",
};

function psuFromRequest(req: Request): Record<string, string> | undefined {
  const psu: Record<string, string> = {};
  for (const [incoming, outgoing] of Object.entries(PSU_HEADERS)) {
    const v = req.header(incoming);
    if (v) psu[outgoing] = v;
  }
  return Object.keys(psu).length ? psu : undefined;
}

/**
 * On reconnect, keeps each account's stable id when the new session reports the
 * same account, so the browser's rows and sync cursor carry over instead of
 * downloading duplicates. Provider account ids are per session, so accounts are
 * matched by the provider's cross-session `matchKey`, falling back to masked
 * IBAN (or name) + currency when either side has none.
 */
export function carryOverAccountIds(
  previous: BankAccount[],
  next: Omit<BankAccount, "connectionId">[]
): Omit<BankAccount, "connectionId">[] {
  const unused = [...previous];
  return next.map((account) => {
    const byKey = account.matchKey
      ? unused.findIndex((old) => old.matchKey === account.matchKey)
      : -1;
    const i =
      byKey >= 0
        ? byKey
        : unused.findIndex(
            (old) =>
              !(old.matchKey && account.matchKey) &&
              old.currency === account.currency &&
              (old.ibanMasked || account.ibanMasked
                ? old.ibanMasked === account.ibanMasked
                : old.name === account.name)
          );
    if (i < 0) return account;
    const [old] = unused.splice(i, 1);
    const providerId = account.providerAccountId ?? account.id;
    return providerId === old.id
      ? { ...account, id: old.id, providerAccountId: undefined }
      : { ...account, id: old.id, providerAccountId: providerId };
  });
}

function redirectUrlFor(req: Request, provider: BankProvider, configured: string): string {
  if (provider.id !== "mock") return configured;
  const origin = req.header("x-plenify-origin");
  if (origin && /^https?:\/\/[^/]+$/.test(origin)) return `${origin}/bank/callback`;
  return configured;
}

const CONSENT_MARGIN_SECONDS = 60;

type ParsedConsentDays = { valid: true; days?: number } | { valid: false };

const parseConsentDays = (value: unknown): ParsedConsentDays => {
  if (value === undefined || value === null) return { valid: true };
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? { valid: true, days: value }
    : { valid: false };
};

function consentSecondsFor(institution: Institution, consentDays?: number): number {
  const bankMaximum = institution.maxConsentSeconds ?? DEFAULT_CONSENT_SECONDS;
  return consentDays === undefined ? bankMaximum : Math.min(consentDays * DAY_SECONDS, bankMaximum);
}

export function createBankRouter(deps: BankRouterDeps): Router {
  const realBankUsers = new Set(deps.realBankUsers);
  const providerFor = (owner: string) =>
    deps.realProvider && realBankUsers.has(owner) && !isGuestOwner(owner) ? deps.realProvider : deps.mockProvider;
  const now = deps.now ?? (() => new Date());
  const router = Router();

  router.use("/bank", requireBankApiKey(deps.apiKey));
  router.use("/bank", (_req, res, next) => {
    if (!deps.tokenKey) {
      res.status(503).json({ error: "BANK_TOKEN_KEY is not configured on the server" });
      return;
    }
    next();
  });
  const tokenKey = () => deps.tokenKey as string;
  const ownConnection = (token: unknown, owner: string, providerId: string) => {
    const connection = open<Connection>(token, tokenKey());
    return connection && connection.owner === owner && connection.provider === providerId ? connection : undefined;
  };
  const tokenValidUntil = (owner: string, consentValidUntil: string) =>
    isGuestOwner(owner)
      ? new Date(Math.min(Date.parse(consentValidUntil), now().getTime() + GUEST_TOKEN_MS)).toISOString()
      : consentValidUntil;
  const connectionToRenew = (token: unknown, owner: string, providerId: string, institutionName: string) => {
    const previous = ownConnection(token, owner, providerId);
    return previous?.institution.name === institutionName ? previous : undefined;
  };

  router.get(
    "/bank/institutions",
    requireOwner,
    wrap(async (req, res) => {
      const provider = providerFor(ownerOf(req));
      const country = String(req.query.country ?? "").toUpperCase();
      if (!/^[A-Z]{2}$/.test(country)) {
        res.status(400).json({ error: "country (ISO 3166-1 alpha-2) is required" });
        return;
      }
      const institutions = await provider.listInstitutions(country);
      res.json({ data: { provider: provider.id, institutions } });
    })
  );

  router.post(
    "/bank/connections",
    requireOwner,
    wrap(async (req, res) => {
      const { name, country } = req.body?.institution ?? {};
      if (typeof name !== "string" || typeof country !== "string") {
        res.status(400).json({ error: "institution.name and institution.country are required" });
        return;
      }
      const consentDays = parseConsentDays(req.body?.consentDays);
      if (!consentDays.valid) {
        res.status(400).json({ error: "consentDays must be a positive whole number" });
        return;
      }
      const provider = providerFor(ownerOf(req));
      const institution = (await provider.listInstitutions(country)).find(
        (i) => i.name === name
      );
      if (!institution) {
        res.status(404).json({ error: "Unknown institution" });
        return;
      }
      const consentSeconds = consentSecondsFor(institution, consentDays.days);
      const validUntil = new Date(now().getTime() + (consentSeconds - CONSENT_MARGIN_SECONDS) * 1000);
      const state = crypto.randomUUID();
      const pending: PendingAuth = {
        state,
        owner: ownerOf(req),
        provider: provider.id,
        institution: { name, country },
        expires: now().getTime() + PENDING_TTL_SECONDS * 1000,
      };
      const { url } = await provider.startAuth({
        institution: { name, country },
        redirectUrl: redirectUrlFor(req, provider, deps.redirectUrl),
        state,
        validUntil,
      });
      res.cookie(PENDING_COOKIE, sign(pending, tokenKey()), {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: PENDING_TTL_SECONDS * 1000,
        path: "/",
      });
      res.json({ data: { url } });
    })
  );

  router.post(
    "/bank/connections/complete",
    requireOwner,
    wrap(async (req, res) => {
      const { code, state } = req.body ?? {};
      if (typeof code !== "string" || typeof state !== "string") {
        res.status(400).json({ error: "code and state are required" });
        return;
      }
      const owner = ownerOf(req);
      const provider = providerFor(owner);
      const pending = verify<PendingAuth>(readCookie(req.header("cookie"), PENDING_COOKIE), tokenKey());
      if (
        !pending ||
        pending.state !== state ||
        pending.owner !== owner ||
        pending.provider !== provider.id ||
        pending.expires < now().getTime()
      ) {
        res.status(400).json({ error: "Unknown or expired authorization state" });
        return;
      }
      // transient provider error can be retried with the same callback URL.
      const auth = await provider.completeAuth(code);
      const previous = connectionToRenew(req.body?.previousToken, owner, provider.id, pending.institution.name);
      const id = previous?.id ?? crypto.randomUUID();
      const accounts = previous ? carryOverAccountIds(previous.accounts, auth.accounts) : auth.accounts;
      const connection: Connection = {
        id,
        provider: provider.id,
        sessionId: auth.sessionId,
        owner,
        institution: pending.institution,
        validUntil: tokenValidUntil(owner, auth.validUntil),
        createdAt: now().toISOString(),
        accounts: accounts.map((a) => ({ ...a, connectionId: id })),
      };
      res.clearCookie(PENDING_COOKIE, { path: "/" });
      res.json({ data: { token: seal(connection, tokenKey()), connection: toPublic(connection) } });
      if (previous && previous.sessionId !== auth.sessionId && auth.accounts.length > 0) {
        await provider.revoke(previous.sessionId).catch((e) => {
          console.error("[bank] revoking the renewed session failed:", e instanceof Error ? e.message : e);
        });
      }
    })
  );

  router.delete(
    "/bank/connections",
    requireOwner,
    wrap(async (req, res) => {
      const owner = ownerOf(req);
      const provider = providerFor(owner);
      const connection = ownConnection(req.body?.token, owner, provider.id);
      if (!connection) {
        res.json({ data: { revoked: false } });
        return;
      }
      const revoked = await provider.revoke(connection.sessionId).then(
        () => true,
        (e) => {
          console.error("[bank] revoking the removed connection failed:", e instanceof Error ? e.message : e);
          return false;
        }
      );
      res.json({ data: { revoked } });
    })
  );

  router.post(
    "/bank/sync",
    requireOwner,
    wrap(async (req, res) => {
      const owner = ownerOf(req);
      const provider = providerFor(owner);
      const requested: unknown[] = Array.isArray(req.body?.connections) ? req.body.connections : [];
      const accounts: AccountSyncResult[] = [];
      const errors: SyncError[] = [];
      const psu = psuFromRequest(req);

      for (const entry of requested) {
        const { token, accounts: wanted } = (entry ?? {}) as {
          token?: unknown;
          accounts?: SyncAccountRequest[];
        };
        const connection = ownConnection(token, owner, provider.id);
        if (!connection) {
          errors.push({ kind: "invalid_token", message: "This connection can't be used here; connect the bank again" });
          continue;
        }
        if (Date.parse(connection.validUntil) < now().getTime()) {
          errors.push({
            connectionId: connection.id,
            kind: "needs_renewal",
            message: "Access to this bank has expired; renew the connection",
          });
          continue;
        }
        for (const { id, since } of Array.isArray(wanted) ? wanted : []) {
          const account = connection.accounts.find((a) => a.id === id);
          if (!account) continue;
          try {
            const dateFrom = computeDateFrom(since, now(), deps.initialHistoryDays);
            const { transactions, complete } = await provider.fetchTransactions(
              account.providerAccountId ?? account.id,
              dateFrom,
              psu,
              account.id
            );
            accounts.push({ connectionId: connection.id, accountId: account.id, transactions, complete });
            if (!complete) {
              errors.push({
                connectionId: connection.id,
                accountId: account.id,
                kind: "other",
                message: "Only part of this account's history arrived; lower BANK_INITIAL_HISTORY_DAYS on the server and sync again",
              });
            }
          } catch (e) {
            const providerError = e instanceof BankProviderError ? e : undefined;
            if (providerError?.partial.length) {
              accounts.push({
                connectionId: connection.id,
                accountId: account.id,
                transactions: providerError.partial,
                complete: false,
              });
            }
            errors.push({
              connectionId: connection.id,
              accountId: account.id,
              kind: providerError?.kind ?? "other",
              message: e instanceof Error ? e.message : "Sync failed",
            });
          }
        }
      }

      res.json({ data: { syncedAt: now().toISOString(), accounts, errors } });
    })
  );

  // Never leak provider error bodies (they may contain account details).
  router.use("/bank", (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error("[bank]", err instanceof Error ? err.message : err);
    res.status(502).json({ error: "Bank provider request failed" });
  });

  return router;
}
