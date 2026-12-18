import express from "express";
import request from "supertest";
import { createBankRouter, computeDateFrom, carryOverAccountIds } from "../../src/banking/router.js";
import { MockProvider } from "../../src/banking/providers/mock/MockProvider.js";
import { BankProvider, BankProviderError, PsuHeaders } from "../../src/banking/providers/BankProvider.js";

const KEY = "test-key";
const TOKEN_KEY = "token-key-for-tests";
const NOW = new Date("2026-11-21T10:00:00Z");
const OWNER = "google-sub-1";
const REAL_OWNER = "google-sub-real";

type StartAuthParams = Parameters<BankProvider["startAuth"]>[0];

function fakeRealBank(maxConsentSeconds = 90 * 86400) {
  const bank = new MockProvider();
  const startedAuths: StartAuthParams[] = [];
  const psuSent: (PsuHeaders | undefined)[] = [];
  const provider: BankProvider = {
    id: "enablebanking",
    listInstitutions: async (country) =>
      (await bank.listInstitutions(country)).map((i) => ({ ...i, maxConsentSeconds })),
    startAuth: async (params) => {
      startedAuths.push(params);
      return bank.startAuth(params);
    },
    completeAuth: (code) => bank.completeAuth(code),
    fetchTransactions: (accountId, dateFrom, psu, localAccountId) => {
      psuSent.push(psu);
      return bank.fetchTransactions(accountId, dateFrom, psu, localAccountId);
    },
    revoke: (sessionId) => bank.revoke(sessionId),
  };
  return { provider, startedAuths, psuSent };
}

function makeApp({
  provider = new MockProvider() as BankProvider,
  realProvider = undefined as BankProvider | undefined,
  realBankUsers = [REAL_OWNER],
  tokenKey = TOKEN_KEY,
  now = () => NOW,
} = {}) {
  const app = express();
  app.use(express.json());
  app.use(
    createBankRouter({
      mockProvider: provider,
      realProvider,
      realBankUsers,
      apiKey: KEY,
      tokenKey,
      redirectUrl: "https://configured.example/bank/callback",
      initialHistoryDays: 30,
      now,
    })
  );
  return app;
}

const as = (r: request.Test, owner = OWNER) =>
  r.set("x-plenify-bank-key", KEY).set("x-plenify-owner", owner);

const pendingCookie = (res: request.Response) =>
  ([] as string[]).concat(res.headers["set-cookie"] ?? []).find((c) => c.startsWith("plenify_bank_pending="));

async function start(app: express.Express, owner = OWNER, consentDays?: number) {
  const res = await as(request(app).post("/bank/connections"), owner)
    .set("x-plenify-origin", "http://localhost:3000")
    .send({ institution: { name: "Demo Bank A", country: "XX" }, consentDays });
  const url = new URL(res.body.data.url);
  return {
    res,
    url,
    cookie: pendingCookie(res)!.split(";")[0],
    code: url.searchParams.get("code")!,
    state: url.searchParams.get("state")!,
  };
}

async function connect(app: express.Express, owner = OWNER) {
  const { cookie, code, state } = await start(app, owner);
  const res = await as(request(app).post("/bank/connections/complete"), owner)
    .set("Cookie", cookie)
    .send({ code, state });
  return res.body.data as {
    token: string;
    connection: { id: string; provider: string; validUntil: string; accounts: { id: string; matchKey?: string }[] };
  };
}

const sync = (app: express.Express, body: object, owner = OWNER) =>
  as(request(app).post("/bank/sync"), owner).send(body);

describe("computeDateFrom", () => {
  it("uses the initial history window without a cursor", () => {
    expect(computeDateFrom(undefined, NOW, 30)).toBe("2026-10-22");
  });
  it("re-fetches an overlap before the cursor", () => {
    expect(computeDateFrom("2026-11-20", NOW, 30)).toBe("2026-11-13");
  });
  it("ignores malformed cursors", () => {
    expect(computeDateFrom("yesterday", NOW, 30)).toBe("2026-10-22");
  });
});

describe("bank router: access", () => {
  it("rejects requests without the shared key, or with a wrong one", async () => {
    const app = makeApp();
    expect((await request(app).get("/bank/institutions?country=XX")).status).toBe(401);
    expect(
      (await request(app).get("/bank/institutions?country=XX").set("x-plenify-bank-key", "nope")).status
    ).toBe(401);
  });

  it("rejects everything when no key is configured", async () => {
    const app = express();
    app.use(
      createBankRouter({
        mockProvider: new MockProvider(),
        realBankUsers: [],
        tokenKey: TOKEN_KEY,
        redirectUrl: "http://x",
        initialHistoryDays: 30,
      })
    );
    expect((await request(app).get("/bank/institutions?country=XX").set("x-plenify-bank-key", "")).status).toBe(401);
  });

  it("requires an owner to connect", async () => {
    const app = makeApp();
    const res = await request(app)
      .post("/bank/connections")
      .set("x-plenify-bank-key", KEY)
      .send({ institution: { name: "Demo Bank A", country: "XX" } });
    expect(res.status).toBe(401);
  });
});

describe("bank router: provider selection", () => {
  const providerFor = async (app: express.Express, owner: string) =>
    (await as(request(app).get("/bank/institutions?country=XX"), owner)).body.data.provider;

  it("gives an owner listed in REAL_BANK_USERS the real provider", async () => {
    const app = makeApp({ realProvider: fakeRealBank().provider });
    expect(await providerFor(app, REAL_OWNER)).toBe("enablebanking");
  });

  it("gives any other signed-in owner the mock", async () => {
    const app = makeApp({ realProvider: fakeRealBank().provider });
    expect(await providerFor(app, OWNER)).toBe("mock");
  });

  it("gives everyone the mock when the real provider's credentials are not set", async () => {
    expect(await providerFor(makeApp(), REAL_OWNER)).toBe("mock");
  });

  it("requires an owner to list institutions", async () => {
    const res = await request(makeApp()).get("/bank/institutions?country=XX").set("x-plenify-bank-key", KEY);
    expect(res.status).toBe(401);
  });

  it("sends a listed owner's bank login to the configured redirect URL", async () => {
    const realBank = fakeRealBank();
    await start(makeApp({ realProvider: realBank.provider }), REAL_OWNER);
    expect(realBank.startedAuths[0].redirectUrl).toBe("https://configured.example/bank/callback");
  });

  it("refuses to finish a connection with a provider other than the one that started it", async () => {
    const realProvider = fakeRealBank().provider;
    const { cookie, code, state } = await start(makeApp({ realProvider }), REAL_OWNER);
    const res = await as(request(makeApp({ realProvider, realBankUsers: [] })).post("/bank/connections/complete"), REAL_OWNER)
      .set("Cookie", cookie)
      .send({ code, state });
    expect(res.status).toBe(400);
  });

  it("refuses to sync a real connection once its owner is no longer listed", async () => {
    const realProvider = fakeRealBank().provider;
    const { token, connection } = await connect(makeApp({ realProvider }), REAL_OWNER);
    const res = await sync(
      makeApp({ realProvider, realBankUsers: [] }),
      { connections: [{ token, accounts: [{ id: connection.accounts[0].id }] }] },
      REAL_OWNER
    );
    expect(res.body.data.accounts).toEqual([]);
    expect(res.body.data.errors).toEqual([expect.objectContaining({ kind: "invalid_token" })]);
  });
});

describe("bank router: consent duration", () => {
  const DAY = 86400 * 1000;
  const consentDaysSent = async (consentDays?: number) => {
    const realBank = fakeRealBank(90 * 86400);
    const res = (await start(makeApp({ realProvider: realBank.provider }), REAL_OWNER, consentDays)).res;
    expect(res.status).toBe(200);
    return (realBank.startedAuths[0].validUntil.getTime() - NOW.getTime()) / DAY;
  };

  it("defaults to the bank's maximum, without ever exceeding it", async () => {
    const days = await consentDaysSent();
    expect(days).toBeLessThanOrEqual(90);
    expect(days).toBeGreaterThan(89.99);
  });

  it("honours a shorter choice", async () => {
    const days = await consentDaysSent(30);
    expect(days).toBeLessThanOrEqual(30);
    expect(days).toBeGreaterThan(29.99);
  });

  it("caps a longer choice at the bank's maximum", async () => {
    expect(await consentDaysSent(400)).toBeLessThanOrEqual(90);
  });

  it("refuses a duration that is not a positive whole number of days", async () => {
    const app = makeApp({ realProvider: fakeRealBank().provider });
    for (const consentDays of [0, -5, 2.5, "30"]) {
      const res = await as(request(app).post("/bank/connections"), REAL_OWNER).send({
        institution: { name: "Demo Bank A", country: "XX" },
        consentDays,
      });
      expect(res.status).toBe(400);
    }
  });
});

describe("bank router: connecting", () => {
  it("connect sets a signed, httpOnly, 30-minute pending cookie", async () => {
    const { res } = await start(makeApp());
    expect(res.status).toBe(200);
    const cookie = pendingCookie(res)!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Max-Age=1800/);
  });

  it("the mock sends the browser back to the origin the request came from", async () => {
    const { url } = await start(makeApp());
    expect(`${url.origin}${url.pathname}`).toBe("http://localhost:3000/bank/callback");
  });

  it("refuses a callback without the pending cookie", async () => {
    const app = makeApp();
    const { code, state } = await start(app);
    const res = await as(request(app).post("/bank/connections/complete")).send({ code, state });
    expect(res.status).toBe(400);
  });

  it("refuses a callback whose state differs from the pending one", async () => {
    const app = makeApp();
    const { cookie, code } = await start(app);
    const res = await as(request(app).post("/bank/connections/complete"))
      .set("Cookie", cookie)
      .send({ code, state: "forged" });
    expect(res.status).toBe(400);
  });

  it("refuses a pending cookie started by another owner", async () => {
    const app = makeApp();
    const { cookie, code, state } = await start(app, "someone-else");
    const res = await as(request(app).post("/bank/connections/complete"))
      .set("Cookie", cookie)
      .send({ code, state });
    expect(res.status).toBe(400);
  });

  it("refuses a pending cookie older than 30 minutes", async () => {
    let clock = NOW;
    const app = makeApp({ now: () => clock });
    const { cookie, code, state } = await start(app);
    clock = new Date(NOW.getTime() + 31 * 60 * 1000);
    const res = await as(request(app).post("/bank/connections/complete"))
      .set("Cookie", cookie)
      .send({ code, state });
    expect(res.status).toBe(400);
  });

  it("the callback proposes every returned account with a suggested kind", async () => {
    const app = makeApp();
    const { cookie, code, state } = await start(app);
    const res = await as(request(app).post("/bank/connections/complete"))
      .set("Cookie", cookie)
      .send({ code, state });

    const kinds = res.body.data.connection.accounts.map((a: { kind: string }) => a.kind);
    expect(kinds).toEqual(["Current", "Savings", "Card"]);
  });

  it("the callback returns a token and the public connection, with match keys but no session", async () => {
    const app = makeApp();
    const { cookie, code, state } = await start(app);
    const res = await as(request(app).post("/bank/connections/complete"))
      .set("Cookie", cookie)
      .send({ code, state });

    expect(res.status).toBe(200);
    const { token, connection } = res.body.data;
    expect(typeof token).toBe("string");
    expect(connection.institution).toMatchObject({ name: "Demo Bank A", country: "XX" });
    expect(connection.accounts.length).toBeGreaterThan(0);
    expect(connection.accounts[0].matchKey).toEqual(expect.any(String));
    expect(JSON.stringify(res.body)).not.toContain("mock-session");
    expect(JSON.stringify(res.body)).not.toContain(OWNER);
    expect(pendingCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
  });
});

describe("bank router: sync", () => {
  const request1 = (token: string, accountId: string, since?: string) => ({
    connections: [{ token, accounts: [{ id: accountId, since }] }],
  });

  it("returns booked rows per account, with a completeness flag", async () => {
    const app = makeApp();
    const { token, connection } = await connect(app);
    const accountId = connection.accounts[0].id;

    const res = await sync(app, request1(token, accountId));

    expect(res.status).toBe(200);
    expect(res.body.data.errors).toEqual([]);
    const [account] = res.body.data.accounts;
    expect(account).toMatchObject({ connectionId: connection.id, accountId, complete: true });
    expect(account.transactions.length).toBeGreaterThan(0);
    const dates = account.transactions.map((t: { bookingDate: string }) => t.bookingDate).sort();
    expect(dates[0] >= "2026-10-22").toBe(true);
  });

  it("fetches from the cursor minus the overlap", async () => {
    const app = makeApp();
    const { token, connection } = await connect(app);
    const res = await sync(app, request1(token, connection.accounts[0].id, "2026-11-20"));
    const dates = res.body.data.accounts[0].transactions.map((t: { bookingDate: string }) => t.bookingDate);
    expect(dates.length).toBeGreaterThan(0);
    expect(dates.every((d: string) => d >= "2026-11-13")).toBe(true);
  });

  it("keeps nothing between requests: another server instance with the same key syncs the token", async () => {
    const { token, connection } = await connect(makeApp());
    const res = await sync(makeApp(), request1(token, connection.accounts[0].id));
    expect(res.body.data.accounts[0].transactions.length).toBeGreaterThan(0);
  });

  it("only fetches the accounts the browser asks for", async () => {
    const app = makeApp();
    const { token, connection } = await connect(app);
    const res = await sync(app, request1(token, "not-in-this-connection"));
    expect(res.body.data.accounts).toEqual([]);
    expect(res.body.data.errors).toEqual([]);
  });

  it("rejects a token presented by another owner", async () => {
    const app = makeApp();
    const { token, connection } = await connect(app);
    const res = await sync(app, request1(token, connection.accounts[0].id), "someone-else");
    expect(res.body.data.accounts).toEqual([]);
    expect(res.body.data.errors).toEqual([expect.objectContaining({ kind: "invalid_token" })]);
  });

  it("rejects a tampered token", async () => {
    const app = makeApp();
    const { token, connection } = await connect(app);
    const i = token.length - 5;
    const tampered = token.slice(0, i) + (token[i] === "A" ? "B" : "A") + token.slice(i + 1);
    const res = await sync(app, request1(tampered, connection.accounts[0].id));
    expect(res.body.data.accounts).toEqual([]);
    expect(res.body.data.errors).toEqual([expect.objectContaining({ kind: "invalid_token" })]);
  });

  it("rejects every token once the key is rotated", async () => {
    const { token, connection } = await connect(makeApp());
    const res = await sync(makeApp({ tokenKey: "rotated" }), request1(token, connection.accounts[0].id));
    expect(res.body.data.accounts).toEqual([]);
    expect(res.body.data.errors).toEqual([expect.objectContaining({ kind: "invalid_token" })]);
  });

  it("a Demo bank connection lasts the access duration that was asked for", async () => {
    const app = makeApp();
    const { cookie, code, state } = await start(app, OWNER, 30);
    const res = await as(request(app).post("/bank/connections/complete")).set("Cookie", cookie).send({ code, state });
    const days = (Date.parse(res.body.data.connection.validUntil) - NOW.getTime()) / (86400 * 1000);
    expect(days).toBeLessThanOrEqual(30);
    expect(days).toBeGreaterThan(29.99);
  });

  it("reports an expired consent as needing renewal instead of calling the bank", async () => {
    const { token, connection } = await connect(makeApp());
    const later = new Date(NOW.getTime() + 200 * 86400 * 1000);
    const res = await sync(makeApp({ now: () => later }), request1(token, connection.accounts[0].id));
    expect(res.body.data.accounts).toEqual([]);
    expect(res.body.data.errors).toEqual([
      expect.objectContaining({ connectionId: connection.id, kind: "needs_renewal" }),
    ]);
  });

  it("classifies a provider rate limit as rate_limited while the other accounts still update", async () => {
    const provider = new MockProvider();
    const realFetch = provider.fetchTransactions.bind(provider);
    provider.fetchTransactions = async (accountId, ...rest) => {
      if (accountId.endsWith("-savings")) throw new BankProviderError("Too many requests", "rate_limited");
      return realFetch(accountId, ...rest);
    };
    const app = makeApp({ provider });
    const { token, connection } = await connect(app);
    const [current, savings] = connection.accounts;

    const res = await sync(app, { connections: [{ token, accounts: [{ id: current.id }, { id: savings.id }] }] });

    expect(res.body.data.accounts).toEqual([expect.objectContaining({ accountId: current.id, complete: true })]);
    expect(res.body.data.errors).toEqual([
      expect.objectContaining({ connectionId: connection.id, accountId: savings.id, kind: "rate_limited" }),
    ]);
  });

  it("returns what arrived before a failure, flagged as incomplete", async () => {
    const provider = new MockProvider();
    const realFetch = provider.fetchTransactions.bind(provider);
    provider.fetchTransactions = async (...args) => {
      const { transactions } = await realFetch(...args);
      throw new BankProviderError("Too many requests", "rate_limited", transactions.slice(0, 2));
    };
    const app = makeApp({ provider });
    const { token, connection } = await connect(app);

    const res = await sync(app, request1(token, connection.accounts[0].id));

    expect(res.body.data.accounts).toEqual([
      expect.objectContaining({ accountId: connection.accounts[0].id, complete: false, transactions: expect.any(Array) }),
    ]);
    expect(res.body.data.accounts[0].transactions).toHaveLength(2);
    expect(res.body.data.errors).toEqual([expect.objectContaining({ kind: "rate_limited" })]);
  });

  it("passes on the provider's completeness flag, with a notice that history was cut off", async () => {
    const provider = new MockProvider();
    const realFetch = provider.fetchTransactions.bind(provider);
    provider.fetchTransactions = async (...args) => ({ ...(await realFetch(...args)), complete: false });
    const app = makeApp({ provider });
    const { token, connection } = await connect(app);

    const res = await sync(app, request1(token, connection.accounts[0].id));

    expect(res.body.data.accounts[0].complete).toBe(false);
    expect(res.body.data.errors).toEqual([
      expect.objectContaining({ accountId: connection.accounts[0].id, kind: "other", message: expect.stringMatching(/history/) }),
    ]);
  });

  it("reports a failing account without failing the others", async () => {
    const provider = new MockProvider();
    provider.fetchTransactions = async () => {
      throw new Error("bank down");
    };
    const app = makeApp({ provider });
    const { token, connection } = await connect(app);
    const res = await sync(app, request1(token, connection.accounts[0].id));
    expect(res.status).toBe(200);
    expect(res.body.data.errors).toEqual([
      expect.objectContaining({ accountId: connection.accounts[0].id, kind: "other" }),
    ]);
  });
});

describe("bank router: Guests", () => {
  const GUEST = "guest:6f1c2d3e-0000-4000-8000-000000000001";
  const OTHER_GUEST = "guest:6f1c2d3e-0000-4000-8000-000000000002";
  const daysLater = (days: number) => () => new Date(NOW.getTime() + days * 86400 * 1000);
  const syncOne = (app: express.Express, token: string, accountId: string, owner = GUEST) =>
    sync(app, { connections: [{ token, accounts: [{ id: accountId }] }] }, owner);

  it("a Guest connects a Demo bank and syncs it", async () => {
    const app = makeApp({ realProvider: fakeRealBank().provider, realBankUsers: [REAL_OWNER, GUEST] });
    const { token, connection } = await connect(app, GUEST);
    expect(connection).toEqual(expect.objectContaining({ provider: "mock" }));
    const res = await syncOne(app, token, connection.accounts[0].id);
    expect(res.body.data.errors).toEqual([]);
    expect(res.body.data.accounts[0].transactions.length).toBeGreaterThan(0);
  });

  it("a Guest token lasts at most 7 days", async () => {
    const { token, connection } = await connect(makeApp(), GUEST);
    const days = (Date.parse(connection.validUntil) - NOW.getTime()) / (86400 * 1000);
    expect(days).toBeLessThanOrEqual(7);
    expect(days).toBeGreaterThan(6.99);

    const stillValid = await syncOne(makeApp({ now: daysLater(6) }), token, connection.accounts[0].id);
    expect(stillValid.body.data.errors).toEqual([]);

    const expired = await syncOne(makeApp({ now: daysLater(8) }), token, connection.accounts[0].id);
    expect(expired.body.data.accounts).toEqual([]);
    expect(expired.body.data.errors).toEqual([
      expect.objectContaining({ connectionId: connection.id, kind: "needs_renewal" }),
    ]);
  });

  it("a Guest token can't be used under another owner", async () => {
    const app = makeApp();
    const { token, connection } = await connect(app, GUEST);
    for (const owner of [OTHER_GUEST, OWNER]) {
      const res = await syncOne(app, token, connection.accounts[0].id, owner);
      expect(res.body.data.accounts).toEqual([]);
      expect(res.body.data.errors).toEqual([expect.objectContaining({ kind: "invalid_token" })]);
    }
  });
});

describe("bank router: PSU headers", () => {
  const syncAsRealOwner = async (headers: Record<string, string>) => {
    const realBank = fakeRealBank();
    const app = makeApp({ realProvider: realBank.provider });
    const { token, connection } = await connect(app, REAL_OWNER);
    let r = as(request(app).post("/bank/sync"), REAL_OWNER);
    for (const [name, value] of Object.entries(headers)) r = r.set(name, value);
    await r.send({ connections: [{ token, accounts: [{ id: connection.accounts[0].id }] }] });
    return realBank.psuSent;
  };

  it("sends the user's PSU headers on every fetch", async () => {
    expect(
      await syncAsRealOwner({
        "x-plenify-psu-ip-address": "203.0.113.7",
        "x-plenify-psu-user-agent": "Mozilla/5.0",
        "x-plenify-psu-accept-language": "en",
      })
    ).toEqual([{ "Psu-Ip-Address": "203.0.113.7", "Psu-User-Agent": "Mozilla/5.0", "Psu-Accept-Language": "en" }]);
  });

  it("leaves the IP header out when the IP is unknown, and still sends the others", async () => {
    expect(await syncAsRealOwner({ "x-plenify-psu-user-agent": "Mozilla/5.0" })).toEqual([
      { "Psu-User-Agent": "Mozilla/5.0" },
    ]);
  });
});

describe("carryOverAccountIds", () => {
  const old = [
    { id: "uid-1", connectionId: "c", name: "Current", ibanMasked: "•••• 0001", currency: "EUR", institution: "B" },
    { id: "uid-2", connectionId: "c", name: "Savings", ibanMasked: "•••• 0002", currency: "EUR", institution: "B" },
  ];

  it("keeps old ids and fetches with the new provider ids", () => {
    const next = carryOverAccountIds(old, [
      { id: "new-2", name: "Savings", ibanMasked: "•••• 0002", currency: "EUR", institution: "B" },
      { id: "new-9", name: "Card", ibanMasked: "•••• 0009", currency: "EUR", institution: "B" },
    ]);
    expect(next[0]).toMatchObject({ id: "uid-2", providerAccountId: "new-2" });
    expect(next[1]).toMatchObject({ id: "new-9" });
    expect(next[1].providerAccountId).toBeUndefined();
  });

  it("prefers the cross-session match key over the masked IBAN", () => {
    const keyed = [
      { ...old[0], matchKey: "h-1" },
      { ...old[1], matchKey: "h-2" },
    ];
    const [next] = carryOverAccountIds(keyed, [
      { id: "new-x", name: "X", ibanMasked: "•••• 0001", currency: "EUR", institution: "B", matchKey: "h-2" },
    ]);
    expect(next).toMatchObject({ id: "uid-2", providerAccountId: "new-x" });

    const [other] = carryOverAccountIds(keyed, [
      { id: "new-y", name: "Y", ibanMasked: "•••• 0001", currency: "EUR", institution: "B", matchKey: "h-9" },
    ]);
    expect(other.id).toBe("new-y");
  });

  it("drops the provider id when the provider kept the same account id", () => {
    const [same] = carryOverAccountIds(old, [{ ...old[0], connectionId: undefined } as never]);
    expect(same.id).toBe("uid-1");
    expect(same.providerAccountId).toBeUndefined();
  });
});

function sessionScopedBank() {
  const bank = new MockProvider();
  const revoked: string[] = [];
  let session = 0;
  const provider: BankProvider = {
    id: "mock",
    listInstitutions: (country) => bank.listInstitutions(country),
    startAuth: (params) => bank.startAuth(params),
    completeAuth: async (code) => {
      const auth = await bank.completeAuth(code);
      session += 1;
      return {
        ...auth,
        sessionId: `session-${session}`,
        accounts: auth.accounts.map((a) => ({ ...a, id: `s${session}-${a.id}` })),
      };
    },
    fetchTransactions: (accountId, dateFrom, psu, localAccountId) =>
      bank.fetchTransactions(accountId, dateFrom, psu, localAccountId),
    revoke: async (sessionId) => {
      revoked.push(sessionId);
    },
  };
  return { provider, revoked };
}

async function renew(app: express.Express, previousToken: string) {
  const { cookie, code, state } = await start(app);
  const res = await as(request(app).post("/bank/connections/complete"))
    .set("Cookie", cookie)
    .send({ code, state, previousToken });
  return res.body.data as {
    token: string;
    connection: { id: string; provider: string; validUntil: string; accounts: { id: string; matchKey?: string }[] };
  };
}

describe("bank router: renew", () => {
  it("keeps the connection and its account ids when renewing with the previous token, and revokes the old session", async () => {
    const { provider, revoked } = sessionScopedBank();
    const app = makeApp({ provider });
    const first = await connect(app);

    const renewed = await renew(app, first.token);

    expect(renewed.connection.id).toBe(first.connection.id);
    expect(renewed.connection.accounts.map((a) => a.id)).toEqual(first.connection.accounts.map((a) => a.id));
    expect(revoked).toEqual(["session-1"]);

    const res = await sync(app, {
      connections: [{ token: renewed.token, accounts: [{ id: first.connection.accounts[0].id }] }],
    });
    expect(res.body.data.errors).toEqual([]);
    expect(res.body.data.accounts[0].accountId).toBe(first.connection.accounts[0].id);
  });

  it("keeps the old session when the renewed login returns no accounts", async () => {
    const { provider, revoked } = sessionScopedBank();
    const completeAuth = provider.completeAuth;
    const app = makeApp({ provider });
    const first = await connect(app);
    provider.completeAuth = async (code) => ({ ...(await completeAuth(code)), accounts: [] });

    const renewed = await renew(app, first.token);

    expect(renewed.connection.accounts).toEqual([]);
    expect(revoked).toEqual([]);
  });

  it("treats a previous token it can't use as a new connection and revokes nothing", async () => {
    const { provider, revoked } = sessionScopedBank();
    const app = makeApp({ provider });
    const someoneElses = await connect(app, "google-sub-2");

    const renewed = await renew(app, someoneElses.token);

    expect(renewed.connection.id).not.toBe(someoneElses.connection.id);
    expect(renewed.connection.accounts[0].id).toBe("s2-mock-demo-bank-a-current");
    expect(revoked).toEqual([]);
  });
});

const removeConnection = (app: express.Express, token: unknown, owner = OWNER) =>
  as(request(app).delete("/bank/connections"), owner).send({ token });

describe("bank router: removing a connection", () => {
  it("revokes the connection's session at the provider", async () => {
    const { provider, revoked } = sessionScopedBank();
    const app = makeApp({ provider });
    const { token } = await connect(app);

    const res = await removeConnection(app, token);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ revoked: true });
    expect(revoked).toEqual(["session-1"]);
  });

  it("still succeeds when the provider refuses the revoke, for example on an already expired session", async () => {
    const { provider } = sessionScopedBank();
    provider.revoke = async () => {
      throw new Error("Session already expired");
    };
    const app = makeApp({ provider });
    const { token } = await connect(app);

    const res = await removeConnection(app, token);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ revoked: false });
  });

  it("revokes nothing for a token it can't use, such as another owner's, and still lets the browser forget it", async () => {
    const { provider, revoked } = sessionScopedBank();
    const app = makeApp({ provider });
    const someoneElses = await connect(app, "google-sub-2");

    const res = await removeConnection(app, someoneElses.token);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ revoked: false });
    expect(revoked).toEqual([]);
  });
});
