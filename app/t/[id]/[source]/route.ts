import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { cleanSource, countClick, sourceCookie } from "@/lib/tryout-marketing";

// A tracked tryout link (Earl, Dec 24; lib/tryout-marketing): /t/<season>/<source>, e.g. /t/12/grok. Counts the open,
// remembers the source for 30 days on this phone (a new sign-up is tagged with it), and opens the Season's tryout page.
export async function GET(req: Request, ctx: { params: Promise<{ id: string; source: string }> }) {
  const { id, source } = await ctx.params;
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
