import crypto from "node:crypto";

/**
 * Bank connections are sealed into opaque tokens the browser keeps (ADR 0001),
 * and the pending authorisation travels in a signed cookie. Both derive their
 * key from `BANK_TOKEN_KEY`, so rotating it invalidates every token at once.
 */
const deriveKey = (secret: string, purpose: string) =>
  crypto.createHash("sha256").update(`plenify-bank:${purpose}:${secret}`).digest();

const VERSION = "v1";

/** AES-256-GCM: `v1.<iv|tag|ciphertext in base64url>`. */
export function seal(payload: unknown, secret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(secret, "token"), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return `${VERSION}.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url")}`;
}

/** The sealed payload, or undefined when the token is malformed, tampered or sealed under another key. */
export function open<T>(token: unknown, secret: string): T | undefined {
  if (typeof token !== "string" || !token.startsWith(`${VERSION}.`)) return undefined;
  try {
    const raw = Buffer.from(token.slice(VERSION.length + 1), "base64url");
    if (raw.length < 29) return undefined;
    const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKey(secret, "token"), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const json = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
    return JSON.parse(json) as T;
  } catch {
    return undefined;
  }
}

const hmac = (data: string, secret: string) =>
  crypto.createHmac("sha256", deriveKey(secret, "cookie")).update(data).digest("base64url");

/** `<payload in base64url>.<HMAC>`: readable but not forgeable. */
export function sign(payload: unknown, secret: string): string {
  const data = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${data}.${hmac(data, secret)}`;
}

export function verify<T>(value: unknown, secret: string): T | undefined {
  if (typeof value !== "string") return undefined;
  const [data, mac] = value.split(".");
  if (!data || !mac) return undefined;
  const expected = hmac(data, secret);
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) {
    return undefined;
  }
  try {
    return JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as T;
  } catch {
    return undefined;
  }
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}
