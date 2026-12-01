import crypto from "node:crypto";

const base64url = (input: Buffer | string) =>
  (typeof input === "string" ? Buffer.from(input, "utf8") : input).toString(
    "base64url"
  );

/**
 * Builds the RS256 JWT Enable Banking expects on every request.
 * Max lifetime allowed by the API is 24h; we use 1h.
 */
export function signEnableBankingJwt(
  applicationId: string,
  privateKeyPem: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  ttlSeconds = 3600
): string {
  const header = { typ: "JWT", alg: "RS256", kid: applicationId };
  const payload = {
    iss: "enablebanking.com",
    aud: "api.enablebanking.com",
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(
    JSON.stringify(payload)
  )}`;
  const signature = crypto
    .createSign("RSA-SHA256")
    .update(signingInput)
    .sign(privateKeyPem);
  return `${signingInput}.${base64url(signature)}`;
}
