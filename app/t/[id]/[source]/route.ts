import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { cleanSource, countClick, currentTryoutSeason, sourceCookie } from "@/lib/tryout-marketing";

// A tracked tryout link (Earl, Dec 24; lib/tryout-marketing): /t/<season>/<source>, e.g. /t/12/grok. Counts the open,
// /t/<org>/<source> (e.g. /t/thunder/website) opens that organization's current tryouts. Remembers the source for 30 days on this phone (a new sign-up is tagged with it), and opens the Season's tryout page.
export async function GET(req: Request, ctx: { params: Promise<{ id: string; source: string }> }) {
  const { id: key, source } = await ctx.params;
  // /t/thunder/website: the organization's current tryouts (one link for every season).
  const id = (await currentTryoutSeason(db, key, new Date()).catch(() => null)) ?? "";
  if (!id) return NextResponse.redirect(new URL(/^[a-z0-9-]{1,40}$/.test(key) ? `/login/${key}` : "/", req.url));
  let ok = false;
  try {
    ok = await countClick(db, id, source, new Date());
  } catch (e) {
    console.error("Counting a tryout link failed:", e);
    ok = /^\d{1,18}$/.test(id);
  }
  if (!ok) return NextResponse.redirect(new URL("/", req.url));
  const res = NextResponse.redirect(new URL(`/tryouts/${id}`, req.url));
  const s = cleanSource(source);
  if (s) res.cookies.set(sourceCookie(id), s, { maxAge: 30 * 86_400, httpOnly: true, sameSite: "lax", secure: req.url.startsWith("https:"), path: "/" });
  return res;
}
