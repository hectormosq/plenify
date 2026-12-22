import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import type { DevCheckout } from "@app/lib/devCheckout";

export const dynamic = "force-dynamic";

const run = promisify(execFile);
const git = async (...args: string[]) => (await run("git", args)).stdout.trim();

export async function GET() {
  if (process.env.NODE_ENV !== "development") return new NextResponse(null, { status: 404 });
  try {
    const [branch, commit, behind] = await Promise.all([
      git("branch", "--show-current"),
      git("rev-parse", "--short", "HEAD"),
      git("rev-list", "--count", "HEAD..origin/main").catch(() => "0"),
    ]);
    const checkout: DevCheckout = { branch, commit, commitsBehindMain: Number(behind) };
    return NextResponse.json(checkout);
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
