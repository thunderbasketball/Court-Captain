// What someone does in the Classic view (Earl, Dec 21): each page and card opened there, sent by app/ClassicTracker.tsx.
// Only while this visit is in Classic, for a logged-in person (checked here); lib/classic-view.ts.
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/server";
import { CLASSIC_COOKIE, recordClassic } from "@/lib/classic-view";
import { db } from "@/lib/db";

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user || (await cookies()).get(CLASSIC_COOKIE)?.value !== "1") return new NextResponse(null, { status: 204 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const b = (body ?? {}) as { kind?: unknown; what?: unknown; org?: unknown };
  if ((b.kind !== "page" && b.kind !== "card") || typeof b.what !== "string" || b.what.length > 500)
    return new NextResponse(null, { status: 400 });
  try {
    await recordClassic({ pool: db, now: () => new Date() }, user, typeof b.org === "string" ? b.org : null, b.kind, b.what);
  } catch (e) {
    console.error("Recording Classic view use failed:", e);
  }
  return new NextResponse(null, { status: 204 });
}
