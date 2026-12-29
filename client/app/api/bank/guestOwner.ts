import crypto from "node:crypto";

export const GUEST_COOKIE = "plenify_guest";
export const PENDING_COOKIE = "plenify_bank_pending";
export const GUEST_COOKIE_MAX_AGE_SECONDS = 7 * 86_400;

interface GuestCookie {
  id: string;
  expires: number;
}

export interface BankOwner {
  owner: string;
  guestCookie?: string;
}

const signatureOf = (payload: string, secret: string) =>
  crypto
    .createHmac("sha256", crypto.createHash("sha256").update(`plenify-guest:${secret}`).digest())
    .update(payload)
    .digest("base64url");

function signedGuestCookie(id: string, secret: string, now: number): string {
  const cookie: GuestCookie = { id, expires: now + GUEST_COOKIE_MAX_AGE_SECONDS * 1000 };
  const payload = Buffer.from(JSON.stringify(cookie), "utf8").toString("base64url");
  return `${payload}.${signatureOf(payload, secret)}`;
}

function guestIdFrom(value: string | undefined, secret: string, now: number): string | undefined {
  const [payload, signature] = (value ?? "").split(".");
  if (!payload || !signature) return undefined;
  const expected = signatureOf(payload, secret);
  if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    return undefined;
  }
  try {
    const { id, expires } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as GuestCookie;
    return typeof id === "string" && typeof expires === "number" && now <= expires ? id : undefined;
  } catch {
    return undefined;
  }
}

export function bankOwnerFor(
  signedInOwner: string | undefined,
  guestCookie: string | undefined,
  secret: string,
  now = Date.now()
): BankOwner {
  if (signedInOwner) return { owner: signedInOwner };
  const guestId = guestIdFrom(guestCookie, secret, now) ?? crypto.randomUUID();
  return { owner: `guest:${guestId}`, guestCookie: signedGuestCookie(guestId, secret, now) };
}
