import crypto from "node:crypto";

export const GUEST_COOKIE = "plenify_guest";
export const GUEST_COOKIE_MAX_AGE_SECONDS = 7 * 86_400;

interface GuestCookie {
  id: string;
  expires: number;
}

const signatureOf = (data: string, secret: string) =>
  crypto
    .createHmac("sha256", crypto.createHash("sha256").update(`plenify-guest:${secret}`).digest())
    .update(data)
    .digest("base64url");

export function mintGuestCookie(secret: string, now = Date.now()) {
  const cookie: GuestCookie = { id: crypto.randomUUID(), expires: now + GUEST_COOKIE_MAX_AGE_SECONDS * 1000 };
  const data = Buffer.from(JSON.stringify(cookie), "utf8").toString("base64url");
  return { owner: `guest:${cookie.id}`, value: `${data}.${signatureOf(data, secret)}` };
}

export function guestOwnerFrom(value: string | undefined, secret: string, now = Date.now()): string | undefined {
  const [data, mac] = (value ?? "").split(".");
  if (!data || !mac) return undefined;
  const expected = signatureOf(data, secret);
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) {
    return undefined;
  }
  try {
    const { id, expires } = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as GuestCookie;
    return typeof id === "string" && typeof expires === "number" && now <= expires ? `guest:${id}` : undefined;
  } catch {
    return undefined;
  }
}
