import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { GUEST_COOKIE, GUEST_COOKIE_MAX_AGE_SECONDS, guestOwnerFrom, mintGuestCookie } from "../guestOwner";

const PENDING_COOKIE = "plenify_bank_pending";

const API_URL = process.env.API_URL ?? "http://localhost:3200";

function psuHeaders(req: NextRequest): Record<string, string> {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim();
  const out: Record<string, string> = ip ? { "x-plenify-psu-ip-address": ip } : {};
  for (const h of ["user-agent", "accept", "accept-language", "accept-encoding", "referer"]) {
    const v = req.headers.get(h);
    if (v) out[`x-plenify-psu-${h}`] = v;
  }
  return out;
}

const sandboxOwner = () =>
  process.env.NODE_ENV === "development" ? process.env.BANK_SANDBOX_OWNER : undefined;

async function proxy(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  if (process.env.BANK_ENABLED !== "true") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const apiKey = process.env.BANK_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "BANK_API_KEY is not configured in client/.env.local" },
      { status: 500 }
    );
  }

  const jwt = await getToken({ req });
  const signedInOwner = jwt?.sub ?? sandboxOwner();
  const returningGuest = guestOwnerFrom(req.cookies.get(GUEST_COOKIE)?.value, apiKey);
  const guest = returningGuest ? { owner: returningGuest } : mintGuestCookie(apiKey);
  const owner = signedInOwner ?? guest.owner;
  const guestCookieToSet = !signedInOwner && "value" in guest ? guest.value : undefined;

  const pending = req.cookies.get(PENDING_COOKIE)?.value;
  const { path } = await params;
  const target = `${API_URL}/bank/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;
  const hasBody = !["GET", "HEAD"].includes(req.method);

  try {
    const res = await fetch(target, {
      method: req.method,
      headers: {
        "Content-Type": "application/json",
        "x-plenify-bank-key": apiKey,
        "x-plenify-owner": owner,
        "x-plenify-origin": req.nextUrl.origin,
        ...(pending ? { cookie: `${PENDING_COOKIE}=${pending}` } : {}),
        ...psuHeaders(req),
      },
      body: hasBody ? await req.text() : undefined,
      cache: "no-store",
    });
    const headers = new Headers({ "Content-Type": "application/json" });
    for (const cookie of res.headers.getSetCookie()) headers.append("Set-Cookie", cookie);
    const response = new NextResponse(await res.text(), { status: res.status, headers });
    if (guestCookieToSet) {
      response.cookies.set(GUEST_COOKIE, guestCookieToSet, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: GUEST_COOKIE_MAX_AGE_SECONDS,
        path: "/",
      });
    }
    return response;
  } catch {
    return NextResponse.json(
      { error: `Cannot reach the Plenify server at ${API_URL}` },
      { status: 502 }
    );
  }
}

export { proxy as GET, proxy as POST, proxy as DELETE };
