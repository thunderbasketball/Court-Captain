import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { eventLink } from "@/lib/event-link";
import { countRegClick, findRegEvent, regSourceCookie } from "@/lib/registration-links";

// A tracked team registration link (Earl, Dec 27; lib/registration-links): /r/<event>/<source>, e.g.
// /r/2027-SC-March-Shootout/website. Counts the open, remembers the source on this phone for 30 days (a new team
// registered after it is tagged with it), and opens the event's registration page.
export async function GET(req: Request, ctx: { params: Promise<{ event: string; source: string }> }) {
  const { event, source } = await ctx.params;
  const p = await findRegEvent(db, decodeURIComponent(event)).catch(() => null);
  if (!p) return NextResponse.redirect(new URL("/register-team/scenic-city", req.url));
  const res = NextResponse.redirect(new URL(eventLink("scenic-city", p), req.url));
  try {
    const s = await countRegClick(db, p.id, source, new Date());
    if (s) res.cookies.set(regSourceCookie(p.id), s, { maxAge: 30 * 86_400, httpOnly: true, sameSite: "lax", secure: req.url.startsWith("https:"), path: "/" });
  } catch (e) {
    console.error("Counting a registration link failed:", e);
  }
  return res;
}
