import { NextResponse } from "next/server";
import { GUEST_COOKIE, PENDING_COOKIE } from "../bank/guestOwner";

export async function DELETE() {
  const response = new NextResponse(null, { status: 204 });
  for (const name of [GUEST_COOKIE, PENDING_COOKIE]) response.cookies.set(name, "", { maxAge: 0, path: "/" });
  return response;
}
