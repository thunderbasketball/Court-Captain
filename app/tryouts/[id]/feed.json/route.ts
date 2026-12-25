import { db } from "@/lib/db";
import { tryoutFeed } from "@/lib/tryout-marketing";

const SITE = process.env.APP_URL?.startsWith("https://") ? process.env.APP_URL.replace(/\/$/, "") : "https://court-captain.com";

// A Season's public tryout feed (Earl, Dec 24; lib/tryout-marketing): for a marketing bot (Grok) or anyone posting about
// tryouts. Only what the public tryout page shows: dates, times, gyms, grades, the sign-up link and ready-to-post text.
// ?from=grok tags its links so sign-ups from those posts are counted (/t/<season>/grok).
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const from = new URL(req.url).searchParams.get("from");
  const feed = await tryoutFeed(db, id, new Date(), SITE, from);
  if (!feed) return Response.json({ error: "No tryouts for this Season." }, { status: 404, headers: { "Access-Control-Allow-Origin": "*" } });
  return Response.json(feed, {
    headers: { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff" },
  });
}
