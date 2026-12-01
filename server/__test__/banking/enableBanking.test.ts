import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { signEnableBankingJwt } from "../../src/banking/providers/enableBanking/jwt";
import { mapTransactions, maskIban } from "../../src/banking/providers/enableBanking/mapper";
import { EnableBankingProvider } from "../../src/banking/providers/enableBanking/EnableBankingProvider";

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
    expect(maskIban("ES91 2100 0418 4502 0005 1332")).toBe("•••• 1332");
    expect(maskIban(undefined)).toBeUndefined();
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
  const keyFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "eb-")), "key.pem");
  fs.writeFileSync(keyFile, privateKey);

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

    const provider = new EnableBankingProvider("app", keyFile, "https://eb.test", fakeFetch);
    const txs = await provider.fetchTransactions("uid-1", "2026-10-01");
    expect(txs.map((t) => t.externalId)).toEqual(["1"]);
    expect(urls[0]).toBe("https://eb.test/accounts/uid-1/transactions?date_from=2026-10-01");
    expect(urls[1]).toContain("continuation_key=next");
  });

  it("sends PSU headers only when the user is present", async () => {
    const seen: Record<string, string>[] = [];
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      seen.push(init.headers as Record<string, string>);
      return new Response(JSON.stringify({ transactions: [], continuation_key: null }), { status: 200 });
    }) as unknown as typeof fetch;
    const provider = new EnableBankingProvider("app", keyFile, "https://eb.test", fakeFetch);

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
