import type { Queryable } from "./sql";

// The tryout interest map (Earl, Dec 26): a pin on each home town of the players signed up for a Season's tryouts, blue
// for Boys and pink for Girls, with how many from that town. No names, no addresses: only the town (from the city and
// state they gave), found once with Google Places and kept in town_points. Shown on the public tryout page.
type Fetch = typeof fetch;
type Q = Pick<Queryable, "query">;
export type MapPin = { lat: number; lng: number; gender: "Boys" | "Girls"; count: number };

const TOWN = /^[a-z][a-z .'-]{0,59}, [a-z]{2}$/;
export const townKey = (city: string | null, state: string | null): string | null => {
  const t = `${(city ?? "").trim().toLowerCase().replace(/\s+/g, " ")}, ${(state ?? "").trim().toLowerCase()}`;
  return TOWN.test(t) ? t : null;
};

// A town's spot from Google Places (only "City, ST" is sent), or null.
async function findTown(town: string, f: Fetch): Promise<{ lat: number; lng: number } | null> {
  const key = process.env.GOOGLE_PLACES_API_KEY ?? "";
  if (!key) return null;
  const r = await f("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": "places.location" },
    body: JSON.stringify({ textQuery: town, includedType: "locality", maxResultCount: 1 }),
  });
  if (!r.ok) return null;
  const loc = ((await r.json()) as { places?: { location?: { latitude: number; longitude: number } }[] }).places?.[0]?.location;
  return loc ? { lat: loc.latitude, lng: loc.longitude } : null;
}

// The pins: active sign-ups grouped by town and gender. Towns not looked up yet are found now (a few at a time) and kept.
export async function mapPins(q: Q, programId: string, f: Fetch = fetch): Promise<MapPin[]> {
  if (!/^\d{1,18}$/.test(programId)) return [];
  const r = await q.query<{ city: string | null; state: string | null; gender: string; n: number }>(
    `select city, state, gender, count(*)::int as n from tryout_signups
      where program_id = $1 and withdrawn_at is null and city is not null and state is not null
      group by 1, 2, 3`,
    [programId],
  );
  const byTown = new Map<string, { gender: "Boys" | "Girls"; count: number }[]>();
  for (const x of r.rows) {
    const t = townKey(x.city, x.state);
    if (!t || (x.gender !== "Boys" && x.gender !== "Girls")) continue;
    const list = byTown.get(t) ?? [];
    const same = list.find((g) => g.gender === x.gender);
    if (same) same.count += x.n;
    else list.push({ gender: x.gender, count: x.n });
    byTown.set(t, list);
  }
  const towns = [...byTown.keys()];
  if (!towns.length) return [];
  const known = await q.query<{ town: string; lat: number | null; lng: number | null }>(
    "select town, lat, lng from town_points where town = any($1::text[])",
    [towns],
  );
  const at = new Map(known.rows.map((k) => [k.town, k]));
  for (const t of towns.filter((x) => !at.has(x)).slice(0, 10)) {
    const p = await findTown(t, f).catch(() => null);
    await q.query("insert into town_points (town, lat, lng) values ($1, $2, $3) on conflict (town) do nothing", [t, p?.lat ?? null, p?.lng ?? null]);
    at.set(t, { town: t, lat: p?.lat ?? null, lng: p?.lng ?? null });
  }
  return towns.flatMap((t) => {
    const p = at.get(t);
    if (!p || p.lat === null || p.lng === null) return [];
    return byTown.get(t)!.map((g) => ({ lat: p.lat!, lng: p.lng!, gender: g.gender, count: g.count }));
  });
}

// The map shows once players come from this many towns (Earl, Dec 27); before that, "Be one of the first from your town".
export const MIN_MAP_TOWNS = 5;
// Web map pixels at zoom 0 (Google's Mercator): x from longitude, y from latitude; at zoom z, times 2^z.
const worldX = (lng: number) => ((lng + 180) / 360) * 256;
const worldY = (lat: number) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256;
};
const lngAt = (x: number) => (x / 256) * 360 - 180;
const latAt = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 256))) * 180) / Math.PI;
// Room a pin needs around its point (pixels): it stands up from the point.
const PAD = { top: 40, bottom: 6, side: 14 };
const MAX_SIDE = 640; // Google's largest picture side (before scale 2)

// The square that just holds the pins (Earl, Dec 27): the closest zoom where they fit in a 640-pixel square, and the
// square's side then set by the pins (the north and south pins at the top and bottom edges, or the east and west ones
// at the sides when they're wider apart). One town alone: its area at zoom 10.
export function mapFrame(points: { lat: number; lng: number }[]): { lat: number; lng: number; zoom: number; side: number } | null {
  if (!points.length) return null;
  const xs = points.map((p) => worldX(p.lng));
  const ys = points.map((p) => worldY(p.lat));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const one = x1 - x0 < 1e-9 && y1 - y0 < 1e-9;
  let zoom = one ? 10 : 0;
  if (!one) for (let z = 18; z >= 0; z--) if (Math.max((x1 - x0) * 2 ** z + 2 * PAD.side, (y1 - y0) * 2 ** z + PAD.top + PAD.bottom) <= MAX_SIDE) {
    zoom = z;
    break;
  }
  const k = 2 ** zoom;
  const w = (x1 - x0) * k + 2 * PAD.side;
  const h = (y1 - y0) * k + PAD.top + PAD.bottom;
  const side = one ? 400 : Math.max(200, Math.ceil(Math.max(w, h)));
  // The middle of the pins' box, the pins' own room included (more above, where the pins stand).
  const cx = (x0 + x1) / 2;
  const cy = (y0 * k - PAD.top + y1 * k + PAD.bottom) / 2 / k;
  return { lat: latAt(cy), lng: lngAt(cx), zoom, side };
}

// Google's map picture with the pins (Maps Static API): Boys blue, Girls pink, one pin per town and gender, no counts
// (Earl, Dec 27). Boys and Girls from one town sit a hair apart so both show. A square that the pins fill (mapFrame).
export function staticMapUrl(pins: MapPin[], key: string): string {
  const u = new URL("https://maps.googleapis.com/maps/api/staticmap");
  const shown = pins.map((p) => ({ lat: p.lat, lng: p.lng + (p.gender === "Girls" ? 0.02 : -0.02) }));
  const f = mapFrame(shown);
  u.searchParams.set("size", f ? `${f.side}x${f.side}` : "480x480");
  if (f) {
    u.searchParams.set("center", `${f.lat.toFixed(5)},${f.lng.toFixed(5)}`);
    u.searchParams.set("zoom", String(f.zoom));
  }
  u.searchParams.set("scale", "2");
  u.searchParams.set("maptype", "roadmap");
  for (const p of pins) {
    const nudge = p.gender === "Girls" ? 0.02 : -0.02;
    u.searchParams.append("markers", `color:${p.gender === "Girls" ? "0xec4899" : "0x2563eb"}|${p.lat.toFixed(4)},${(p.lng + nudge).toFixed(4)}`);
  }
  u.searchParams.set("key", key);
  return u.toString();
}

// The card's lines (no lookups): players and towns, and the players registered in the last 7 days (still signed up).
export async function mapCounts(q: Q, programId: string, now: Date = new Date()): Promise<{ boys: number; girls: number; towns: number; week: number }> {
  const r = await q.query<{ city: string | null; state: string | null; gender: string; n: number; week: number }>(
    `select city, state, gender, count(*)::int as n, count(*) filter (where created_at > $2::timestamptz - interval '7 days')::int as week
       from tryout_signups
      where program_id = $1 and withdrawn_at is null group by 1, 2, 3`,
    [programId, now],
  );
  const placed = r.rows.filter((x) => x.city !== null && x.state !== null);
  const towns = new Set(placed.map((x) => townKey(x.city, x.state)).filter(Boolean));
  const sum = (g: string) => placed.filter((x) => x.gender === g).reduce((n, x) => n + x.n, 0);
  return { boys: sum("Boys"), girls: sum("Girls"), towns: towns.size, week: r.rows.reduce((n, x) => n + x.week, 0) };
}
