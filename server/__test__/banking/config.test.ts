import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseRealBankUsers, readPrivateKeyPem } from "../../src/banking/config.js";

const { privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

describe("readPrivateKeyPem", () => {
  const keyFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "eb-")), "key.pem");
  fs.writeFileSync(keyFile, privateKey);

  it("decodes the base64 variable a Vercel function receives", () => {
    const b64 = Buffer.from(privateKey).toString("base64");
    expect(readPrivateKeyPem({ ENABLE_BANKING_PRIVATE_KEY_B64: b64 })).toBe(privateKey);
  });

  it("prefers the base64 variable over the file path", () => {
    const b64 = Buffer.from(privateKey).toString("base64");
    expect(
      readPrivateKeyPem({ ENABLE_BANKING_PRIVATE_KEY_B64: b64, ENABLE_BANKING_PRIVATE_KEY_PATH: "/missing.pem" })
    ).toBe(privateKey);
  });

  it("reads the file path kept for local use", () => {
    expect(readPrivateKeyPem({ ENABLE_BANKING_PRIVATE_KEY_PATH: keyFile })).toBe(privateKey);
  });

  it("has no key, and warns instead of failing, when the file path points nowhere", () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);

    expect(readPrivateKeyPem({ ENABLE_BANKING_PRIVATE_KEY_PATH: path.join(os.tmpdir(), "no-such-key.pem") })).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("ENABLE_BANKING_PRIVATE_KEY_PATH"));

    warn.mockRestore();
  });

  it("has no key when neither is set", () => {
    expect(readPrivateKeyPem({})).toBeUndefined();
  });
});

describe("parseRealBankUsers", () => {
  it("reads a comma-separated list of Google subs", () => {
    expect(parseRealBankUsers(" 111 ,222,, ")).toEqual(["111", "222"]);
  });

  it("lists nobody when unset", () => {
    expect(parseRealBankUsers(undefined)).toEqual([]);
  });
});
