// /classic: open the old view for this visit (Earl, Dec 21), recorded; /classic?off=1: back to the new view.
// lib/classic-view.ts.
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/server";
import { CLASSIC_COOKIE, CLASSIC_HOURS, recordClassic } from "@/lib/classic-view";
import { db } from "@/lib/db";

export async function GET(req: NextRequest) {
  const user = await currentUser();
  const home = new URL("/", req.url);
  if (!user) return NextResponse.redirect(new URL("/login", req.url));
  const off = req.nextUrl.searchParams.get("off") === "1";
  const from = req.nextUrl.searchParams.get("org");
  const c = await cookies();
  if (off) c.delete(CLASSIC_COOKIE);
  else
    c.set(CLASSIC_COOKIE, "1", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: CLASSIC_HOURS * 3600,
    });
  try {
    await recordClassic({ pool: db, now: () => new Date() }, user, from, off ? "back" : "switch", "");
  } catch (e) {
    console.error("Recording a Classic view switch failed:", e);
  }
  return NextResponse.redirect(home);
}
