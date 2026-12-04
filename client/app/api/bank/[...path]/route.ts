import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";

/**
 * Proxy for the bank routes of the Express server.
 * 0. Only exists when BANK_ENABLED=true.
 * 1. Forwards the signed-in user's Google `sub` as the owner: the server seals
 *    it into each connection token and refuses tokens of other owners.
 * 2. Adds the shared BANK_API_KEY, which the browser never sees, and the
 *    origin, so the mock provider can send the browser back here.
 * 3. Passes cookies both ways (the pending authorisation lives in one).
 */
const PENDING_COOKIE = "plenify_bank_pending";

const API_URL =
  process.env.BANK_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3200";

/**
 * Every request through this proxy comes from the signed-in user's browser, so
 * the user is present: forward their details for the bank's PSU headers.
 */
function psuHeaders(req: NextRequest): Record<string, string> {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("x-real-ip") ||
    "127.0.0.1";
  const out: Record<string, string> = { "x-plenify-psu-ip-address": ip };
  for (const h of ["user-agent", "accept", "accept-language", "accept-encoding", "referer"]) {
    const v = req.headers.get(h);
    if (v) out[`x-plenify-psu-${h}`] = v;
  }
  return out;
}

async function proxy(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  if (process.env.BANK_ENABLED !== "true") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const jwt = await getToken({ req });
  const owner = jwt?.sub;
  if (!owner) {
    return NextResponse.json({ error: "Sign in with Google to use bank sync" }, { status: 401 });
  }

  const apiKey = process.env.BANK_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "BANK_API_KEY is not configured in client/.env.local" },
      { status: 500 }
    );
  }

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
        // Only the bank's own cookie; the NextAuth session never leaves Next.js.
        ...(pending ? { cookie: `${PENDING_COOKIE}=${pending}` } : {}),
        ...psuHeaders(req),
      },
      body: hasBody ? await req.text() : undefined,
      cache: "no-store",
    });
    const headers = new Headers({ "Content-Type": "application/json" });
    for (const cookie of res.headers.getSetCookie()) headers.append("Set-Cookie", cookie);
    return new NextResponse(await res.text(), { status: res.status, headers });
  } catch {
    return NextResponse.json(
      { error: "Cannot reach the Plenify server (is it running on port 3200?)" },
      { status: 502 }
    );
  }
}

export { proxy as GET, proxy as POST, proxy as DELETE };
