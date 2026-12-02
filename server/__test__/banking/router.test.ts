import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import type { Request } from "express";
import { createBankRouter, computeDateFrom, carryOverAccountIds, psuFromRequest } from "../../src/banking/router";
import { ConnectionStore } from "../../src/banking/connectionStore";
import { MockProvider } from "../../src/banking/providers/mock/MockProvider";

const KEY = "test-key";
const NOW = new Date("2026-11-21T10:00:00Z");

function makeApp(provider = new MockProvider()) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bank-"));
  const store = new ConnectionStore(dir);
  const app = express();
  app.use(express.json());
  app.use(
    createBankRouter({
      provider,
      store,
      apiKey: KEY,
      redirectUrl: "http://localhost:3000/bank/callback",
      initialHistoryDays: 30,
      now: () => NOW,
    })
  );
  return { app, store, dir };
}

const authed = (r: request.Test) => r.set("x-plenify-bank-key", KEY);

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

describe("bank router", () => {
  it("rejects requests without the shared key", async () => {
    const { app } = makeApp();
    expect((await request(app).get("/bank/connections")).status).toBe(401);
    expect((await request(app).get("/bank/connections").set("x-plenify-bank-key", "nope")).status).toBe(401);
  });

  it("rejects everything when no key is configured", async () => {
    const app = express();
    app.use(
      createBankRouter({
        provider: new MockProvider(),
        store: new ConnectionStore(fs.mkdtempSync(path.join(os.tmpdir(), "bank-"))),
        redirectUrl: "http://x",
        initialHistoryDays: 30,
      })
    );
    expect((await request(app).get("/bank/connections").set("x-plenify-bank-key", "")).status).toBe(401);
  });

  it("connects a bank, syncs, and never exposes the session id", async () => {
    const { app, dir } = makeApp();

    const inst = await authed(request(app).get("/bank/institutions?country=XX"));
    expect(inst.body.data.institutions.length).toBeGreaterThan(0);
    const { name, country } = inst.body.data.institutions[0];

    const start = await authed(request(app).post("/bank/connections")).send({
      institution: { name, country },
    });
    const url = new URL(start.body.data.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");

    // A forged state is refused.
    const forged = await authed(request(app).post("/bank/connections/complete")).send({ code, state: "forged" });
    expect(forged.status).toBe(400);

    const done = await authed(request(app).post("/bank/connections/complete")).send({ code, state });
    expect(done.status).toBe(200);
    expect(done.body.data.connection.sessionId).toBeUndefined();
    const accountId = done.body.data.connection.accounts[0].id;

    // The state is single-use.
    const replay = await authed(request(app).post("/bank/connections/complete")).send({ code, state });
    expect(replay.status).toBe(400);

    const list = await authed(request(app).get("/bank/connections"));
    expect(list.body.data.connections).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toContain("mock-session");

    const full = await authed(request(app).post("/bank/sync")).send({});
    expect(full.body.data.errors).toEqual([]);
    expect(full.body.data.transactions.length).toBeGreaterThan(0);
    const dates = full.body.data.transactions.map((t: { bookingDate: string }) => t.bookingDate).sort();
    expect(dates[0] >= "2026-10-22").toBe(true);

    const incremental = await authed(request(app).post("/bank/sync")).send({
      since: { [accountId]: "2026-11-20" },
    });
    const incDates = incremental.body.data.transactions.map((t: { bookingDate: string }) => t.bookingDate);
    expect(incDates.every((d: string) => d >= "2026-11-13")).toBe(true);

    // Session ids stay on disk only.
    expect(fs.readFileSync(path.join(dir, "bank-connections.json"), "utf8")).toContain("mock-session");

    const del = await authed(request(app).delete(`/bank/connections/${done.body.data.connection.id}`));
    expect(del.status).toBe(200);
    expect((await authed(request(app).get("/bank/connections"))).body.data.connections).toHaveLength(0);
  });

  async function startConnection(app: express.Express, name = "Demo Bank A") {
    const start = await authed(request(app).post("/bank/connections")).send({
      institution: { name, country: "XX" },
    });
    const url = new URL(start.body.data.url);
    return { code: url.searchParams.get("code"), state: url.searchParams.get("state") };
  }

  it("lets a failed completion be retried with the same state", async () => {
    const provider = new MockProvider();
    const real = provider.completeAuth.bind(provider);
    let calls = 0;
    provider.completeAuth = async (code) => {
      if (calls++ === 0) throw new Error("provider timeout");
      return real(code);
    };
    const { app } = makeApp(provider);
    const body = await startConnection(app);

    expect((await authed(request(app).post("/bank/connections/complete")).send(body)).status).toBe(502);
    expect((await authed(request(app).post("/bank/connections/complete")).send(body)).status).toBe(200);
    expect((await authed(request(app).post("/bank/connections/complete")).send(body)).status).toBe(400);
  });

  it("reconnecting the same bank replaces the connection and revokes the old session", async () => {
    const provider = new MockProvider();
    const revoked: string[] = [];
    provider.revoke = async (sessionId: string) => {
      revoked.push(sessionId);
    };
    const { app, store } = makeApp(provider);

    const first = await authed(request(app).post("/bank/connections/complete")).send(await startConnection(app));
    const oldSession = store.list()[0].sessionId;
    await new Promise((r) => setTimeout(r, 2)); // mock session ids use Date.now()
    const second = await authed(request(app).post("/bank/connections/complete")).send(await startConnection(app));

    expect(second.body.data.connection.id).toBe(first.body.data.connection.id);
    expect(second.body.data.connection.accounts[0].id).toBe(first.body.data.connection.accounts[0].id);
    expect(store.list()).toHaveLength(1);
    expect(revoked).toEqual([oldSession]);
  });

  it("removes a connection even when the provider can't revoke it", async () => {
    const provider = new MockProvider();
    provider.revoke = async () => {
      throw new Error("401 session expired");
    };
    const { app } = makeApp(provider);
    const done = await authed(request(app).post("/bank/connections/complete")).send(await startConnection(app));

    const del = await authed(request(app).delete(`/bank/connections/${done.body.data.connection.id}`));
    expect(del.status).toBe(200);
    expect((await authed(request(app).get("/bank/connections"))).body.data.connections).toHaveLength(0);
  });

  it("syncs a reconnected account under its stable id", async () => {
    const { app, store } = makeApp();
    store.save({
      id: "c1",
      provider: "mock",
      sessionId: "s",
      institution: { name: "Demo Bank A", country: "XX" },
      validUntil: "2027-01-01T00:00:00Z",
      createdAt: "2026-07-01T00:00:00Z",
      accounts: [
        { id: "old-uid", providerAccountId: "new-uid", connectionId: "c1", name: "A", currency: "EUR", institution: "Demo Bank A" },
      ],
    });
    const res = await authed(request(app).post("/bank/sync")).send({});
    expect(res.body.data.transactions.length).toBeGreaterThan(0);
    expect(res.body.data.transactions.every((t: { accountId: string }) => t.accountId === "old-uid")).toBe(true);
  });

  it("reports expired consents instead of calling the bank", async () => {
    const { app, store } = makeApp();
    store.save({
      id: "c1",
      provider: "mock",
      sessionId: "s",
      institution: { name: "Demo Bank A", country: "XX" },
      validUntil: "2026-01-01T00:00:00Z",
      createdAt: "2025-07-01T00:00:00Z",
      accounts: [{ id: "a1", connectionId: "c1", name: "A", currency: "EUR", institution: "Demo Bank A" }],
    });
    const res = await authed(request(app).post("/bank/sync")).send({});
    expect(res.body.data.transactions).toEqual([]);
    expect(res.body.data.errors[0]).toMatchObject({ accountId: "a1", message: expect.stringContaining("expired") });
  });
});

describe("psuFromRequest", () => {
  const req = (h: Record<string, string>) => ({ header: (n: string) => h[n] }) as unknown as Request;

  it("maps the proxy's headers to PSU headers when the user is present", () => {
    expect(
      psuFromRequest(req({
        "x-plenify-psu-ip-address": "203.0.113.7",
        "x-plenify-psu-user-agent": "Mozilla/5.0",
        "x-plenify-psu-accept-language": "en",
      }))
    ).toEqual({ "Psu-Ip-Address": "203.0.113.7", "Psu-User-Agent": "Mozilla/5.0", "Psu-Accept-Language": "en" });
  });

  it("treats the fetch as unattended without IP and user agent", () => {
    expect(psuFromRequest(req({ "x-plenify-psu-user-agent": "Mozilla/5.0" }))).toBeUndefined();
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
    // Same last 4 IBAN digits as uid-1, but the match key says it's uid-2.
    const [next] = carryOverAccountIds(keyed, [
      { id: "new-x", name: "X", ibanMasked: "•••• 0001", currency: "EUR", institution: "B", matchKey: "h-2" },
    ]);
    expect(next).toMatchObject({ id: "uid-2", providerAccountId: "new-x" });

    // Different keys on both sides never fall back to the IBAN.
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
