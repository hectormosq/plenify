import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/lib/auth";

/**
 * Authenticated proxy for the bank routes of the Express server.
 * 0. Only exists when BANK_ENABLED=true.
 * 1. Requires the existing Google sign-in (NextAuth session).
 * 2. Requires the email to be in BANK_ALLOWED_EMAILS (comma-separated). The
 *    server holds one shared set of connections, so an empty list denies everyone.
 * 3. Adds the shared BANK_API_KEY, which the browser never sees.
 */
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
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.toLowerCase();
  if (!email) {
    return NextResponse.json({ error: "Sign in with Google to use bank sync" }, { status: 401 });
  }

  const allowed = (process.env.BANK_ALLOWED_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (!allowed.includes(email)) {
    return NextResponse.json({ error: "This account is not allowed to use bank sync" }, { status: 403 });
  }

  const apiKey = process.env.BANK_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "BANK_API_KEY is not configured in client/.env.local" },
      { status: 500 }
    );
  }

  const { path } = await params;
  const target = `${API_URL}/bank/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;
  const hasBody = !["GET", "HEAD"].includes(req.method);

  try {
    const res = await fetch(target, {
      method: req.method,
      headers: {
        "Content-Type": "application/json",
        "x-plenify-bank-key": apiKey,
        ...psuHeaders(req),
      },
      body: hasBody ? await req.text() : undefined,
      cache: "no-store",
    });
    return new NextResponse(await res.text(), {
      status: res.status,
      headers: { "Content-Type": "application/json" },
    });
  } catch {
    return NextResponse.json(
      { error: "Cannot reach the Plenify server (is it running on port 3200?)" },
      { status: 502 }
    );
  }
}

export { proxy as GET, proxy as POST, proxy as DELETE };
