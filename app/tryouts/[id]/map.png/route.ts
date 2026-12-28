import { db } from "@/lib/db";
import { MIN_MAP_TOWNS, mapCounts, mapPins, staticMapUrl } from "@/lib/tryout-map";

// The tryout interest map's picture (public, like the tryout page): pins on home towns only, no names. The key stays on
// the server; the picture is kept by browsers and the host for an hour.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const key = process.env.GOOGLE_PLACES_API_KEY ?? "";
  if (!/^\d{1,18}$/.test(id) || !key) return new Response(null, { status: 404 });
  if ((await mapCounts(db, id)).towns < MIN_MAP_TOWNS) return new Response(null, { status: 404 }); // not shown yet
  const pins = await mapPins(db, id);
  if (!pins.length) return new Response(null, { status: 404 });
  const r = await fetch(staticMapUrl(pins, key));
  if (!r.ok || !r.headers.get("content-type")?.startsWith("image/")) return new Response(null, { status: 404 });
  return new Response(await r.arrayBuffer(), {
    headers: { "Content-Type": r.headers.get("content-type")!, "Cache-Control": "public, max-age=3600, s-maxage=3600" },
  });
}
