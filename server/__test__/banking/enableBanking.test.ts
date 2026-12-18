import crypto from "node:crypto";
import { signEnableBankingJwt } from "../../src/banking/providers/enableBanking/jwt.js";
import { mapAccount, mapTransactions, maskIdentifier } from "../../src/banking/providers/enableBanking/mapper.js";
import { BankProviderError } from "../../src/banking/providers/BankProvider.js";
import { EnableBankingProvider, MAX_PAGES } from "../../src/banking/providers/enableBanking/EnableBankingProvider.js";

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

describe("signEnableBankingJwt", () => {
  it("produces a verifiable RS256 token with the expected claims", () => {
    const jwt = signEnableBankingJwt("app-123", privateKey, 1_000, 3600);
    const [h, p, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({
      typ: "JWT",
      alg: "RS256",
      kid: "app-123",
    });
    expect(JSON.parse(Buffer.from(p, "base64url").toString())).toEqual({
      iss: "enablebanking.com",
      aud: "api.enablebanking.com",
      iat: 1_000,
      exp: 4_600,
    });
    const ok = crypto
      .createVerify("RSA-SHA256")
      .update(`${h}.${p}`)
      .verify(publicKey, Buffer.from(s, "base64url"));
    expect(ok).toBe(true);
  });
});

describe("mapper", () => {
  it("masks IBANs", () => {
    expect(maskIdentifier("ES91 2100 0418 4502 0005 1332")).toBe("•••• 1332");
    expect(maskIdentifier(undefined)).toBeUndefined();
  });

  it("suggests an account kind from the cash account type", () => {
    const kindOf = (cash_account_type?: string) =>
      mapAccount({ uid: "u", cash_account_type } as Parameters<typeof mapAccount>[0], "Bank").kind;
    expect(kindOf("CACC")).toBe("Current");
    expect(kindOf("SVGS")).toBe("Savings");
    expect(kindOf("CARD")).toBe("Card");
    expect(kindOf("OTHR")).toBe("Current");
    expect(kindOf(undefined)).toBe("Current");
  });

  it("labels an account from its details and currency, never from the holder's name", () => {
    const account = { uid: "u", name: "Jane Doe", details: "Holiday", currency: "USD" };
    expect(mapAccount(account, "Bank").name).toBe("Holiday · USD");
  });

  it("falls back to the product, then the institution, skipping blank values", () => {
    const nameOf = (details?: string, product?: string) =>
      mapAccount({ uid: "u", details, product, currency: "EUR" }, "Acme Bank").name;
    expect(nameOf(undefined, "Current account")).toBe("Current account · EUR");
    expect(nameOf(undefined, undefined)).toBe("Acme Bank · EUR");
    expect(nameOf("   ", "Current account")).toBe("Current account · EUR");
    expect(nameOf("", " \t")).toBe("Acme Bank · EUR");
  });

  it("gives each currency of one bank account a distinct label", () => {
    const names = ["EUR", "USD", "GBP"].map(
      (currency) => mapAccount({ uid: currency, name: "Jane Doe", currency }, "Acme Bank").name
    );
    expect(new Set(names).size).toBe(3);
  });

  it("masks the other identification when there is no IBAN", () => {
    const maskedOf = (account_id: Parameters<typeof mapAccount>[0]["account_id"]) =>
      mapAccount({ uid: "u", account_id }, "Bank").ibanMasked;
    expect(maskedOf({ other: { identification: "ABCD1234" } })).toBe("•••• 1234");
    expect(maskedOf({ iban: "ES91 2100 0418 4502 0005 1332", other: { identification: "ABCD1234" } })).toBe("•••• 1332");
    expect(maskedOf({ other: { identification: "AB CD 12 34" } })).toBe("•••• 1234");
    expect(maskedOf({ iban: "  ", other: { identification: "ABCD1234" } })).toBe("•••• 1234");
    expect(maskedOf({})).toBeUndefined();
    expect(maskedOf(undefined)).toBeUndefined();
  });

  it("signs amounts, builds descriptions and falls back to hashed ids", () => {
    const tx = {
      transaction_amount: { amount: "4.50", currency: "EUR" },
      credit_debit_indicator: "DBIT" as const,
      status: "BOOK",
      booking_date: "2026-11-02",
      creditor: { name: "Cafe Demo" },
      remittance_information: null,
    };
    const [a, b, c] = mapTransactions("acc", [
      tx,
      tx,
      {
        entry_reference: "ref-1",
        transaction_amount: { amount: "1000", currency: "EUR" },
        credit_debit_indicator: "CRDT",
        status: "PDNG",
        booking_date: "2026-11-03",
        debtor: { name: "Employer" },
        remittance_information: ["SALARY", "NOV"],
      },
    ]);
    expect(a.amount).toBe(-4.5);
    expect(a.description).toBe("Cafe Demo");
    expect(a.counterparty).toBe("Cafe Demo");
    expect(a.externalId).toMatch(/^h:.+:0$/);
    expect(b.externalId).toMatch(/^h:.+:1$/);
    expect(a.externalId).not.toBe(b.externalId);
    expect(c).toMatchObject({
      externalId: "ref-1",
      amount: 1000,
      description: "SALARY NOV",
      status: "pending",
    });
  });
});

describe("EnableBankingProvider", () => {

  it("follows continuation keys and keeps only booked transactions", async () => {
    const pages = [
      {
        transactions: [
          { entry_reference: "1", transaction_amount: { amount: "10", currency: "EUR" }, credit_debit_indicator: "DBIT", status: "BOOK", booking_date: "2026-11-01" },
        ],
        continuation_key: "next",
      },
      {
        transactions: [
          { entry_reference: "2", transaction_amount: { amount: "5", currency: "EUR" }, credit_debit_indicator: "DBIT", status: "PDNG", booking_date: "2026-11-02" },
        ],
        continuation_key: null,
      },
    ];
    const urls: string[] = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      urls.push(url);
      expect((init.headers as Record<string, string>).Authorization).toMatch(/^Bearer /);
      return new Response(JSON.stringify(pages.shift()), { status: 200 });
    }) as unknown as typeof fetch;

    const provider = new EnableBankingProvider("app", privateKey, "https://eb.test", fakeFetch);
    const { transactions: txs, complete } = await provider.fetchTransactions("uid-1", "2026-10-01");
    expect(txs.map((t) => t.externalId)).toEqual(["1"]);
    expect(complete).toBe(true);
    expect(urls[0]).toBe("https://eb.test/accounts/uid-1/transactions?date_from=2026-10-01");
    expect(urls[1]).toContain("continuation_key=next");
  });

  it("maps transactions to the local account id when given", async () => {
    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          transactions: [
            { transaction_amount: { amount: "3", currency: "EUR" }, credit_debit_indicator: "DBIT", status: "BOOK", booking_date: "2026-11-01" },
          ],
          continuation_key: null,
        }),
        { status: 200 }
      )) as unknown as typeof fetch;
    const provider = new EnableBankingProvider("app", privateKey, "https://eb.test", fakeFetch);
    const {
      transactions: [viaOld],
    } = await provider.fetchTransactions("old-uid", "2026-10-01");
    const {
      transactions: [viaNew],
    } = await provider.fetchTransactions("new-uid", "2026-10-01", undefined, "old-uid");
    expect(viaNew.accountId).toBe("old-uid");
    // Hash-based ids stay identical, so a reconnect doesn't duplicate rows.
    expect(viaNew.externalId).toBe(viaOld.externalId);
  });

  it("flags the history as incomplete when pages never end", async () => {
    let calls = 0;
    const endless = (async () => {
      calls++;
      return new Response(JSON.stringify({ transactions: [], continuation_key: "more" }), { status: 200 });
    }) as unknown as typeof fetch;
    const provider = new EnableBankingProvider("app", privateKey, "https://eb.test", endless);
    await expect(provider.fetchTransactions("uid-1", "2026-10-01")).resolves.toMatchObject({ complete: false });
    expect(calls).toBe(MAX_PAGES);
  });

  it("classifies a 429 as rate_limited and keeps the pages that arrived before it", async () => {
    const responses = [
      new Response(
        JSON.stringify({
          transactions: [
            { entry_reference: "1", transaction_amount: { amount: "10", currency: "EUR" }, credit_debit_indicator: "DBIT", status: "BOOK", booking_date: "2026-11-01" },
          ],
          continuation_key: "next",
        }),
        { status: 200 }
      ),
      new Response(JSON.stringify({ error: "ASPSP_RATE_LIMIT_EXCEEDED" }), { status: 429 }),
    ];
    const fakeFetch = (async () => responses.shift()) as unknown as typeof fetch;
    const provider = new EnableBankingProvider("app", privateKey, "https://eb.test", fakeFetch);

    const error = await provider.fetchTransactions("uid-1", "2026-10-01").catch((e) => e);

    expect(error).toBeInstanceOf(BankProviderError);
    expect(error).toMatchObject({ kind: "rate_limited" });
    expect(error.partial.map((t: { externalId: string }) => t.externalId)).toEqual(["1"]);
  });

  it("never uses transaction_id as the dedupe key", () => {
    const base = { transaction_amount: { amount: "3", currency: "EUR" }, credit_debit_indicator: "DBIT" as const, booking_date: "2026-11-01" };
    const [a] = mapTransactions("acc", [{ ...base, transaction_id: "t-1" }]);
    const [b] = mapTransactions("acc", [{ ...base, transaction_id: "t-2" }]);
    expect(a.externalId).toMatch(/^h:/);
    expect(a.externalId).toBe(b.externalId);
  });

  it("keeps the HTTP status when an error body is not JSON", async () => {
    const fakeFetch = (async () =>
      new Response("<html>Bad gateway</html>", { status: 502 })) as unknown as typeof fetch;
    const provider = new EnableBankingProvider("app", privateKey, "https://eb.test", fakeFetch);
    await expect(provider.fetchTransactions("uid-1", "2026-10-01")).rejects.toMatchObject({ status: 502 });

    const gone = (async () => new Response("Not Found", { status: 404 })) as unknown as typeof fetch;
    await expect(new EnableBankingProvider("app", privateKey, "https://eb.test", gone).revoke("s")).resolves.toBeUndefined();
  });

  it("sends PSU headers only when the user is present", async () => {
    const seen: Record<string, string>[] = [];
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      seen.push(init.headers as Record<string, string>);
      return new Response(JSON.stringify({ transactions: [], continuation_key: null }), { status: 200 });
    }) as unknown as typeof fetch;
    const provider = new EnableBankingProvider("app", privateKey, "https://eb.test", fakeFetch);

    await provider.fetchTransactions("uid-1", "2026-10-01");
    await provider.fetchTransactions("uid-1", "2026-10-01", {
      "Psu-Ip-Address": "203.0.113.7",
      "Psu-User-Agent": "Mozilla/5.0",
    });

    expect(seen[0]["Psu-Ip-Address"]).toBeUndefined();
    expect(seen[1]["Psu-Ip-Address"]).toBe("203.0.113.7");
    expect(seen[1]["Psu-User-Agent"]).toBe("Mozilla/5.0");
  });
});
