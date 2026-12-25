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

// Google's map picture with the pins (Maps Static API): Boys blue, Girls pink, each labeled with its count (1–9; more: no label).
// Boys and Girls from one town sit a hair apart so both show.
export function staticMapUrl(pins: MapPin[], key: string): string {
  const u = new URL("https://maps.googleapis.com/maps/api/staticmap");
  u.searchParams.set("size", "640x400");
  u.searchParams.set("scale", "2");
  u.searchParams.set("maptype", "roadmap");
  for (const p of pins) {
    const nudge = p.gender === "Girls" ? 0.02 : -0.02;
    const label = p.count <= 9 ? `label:${p.count}|` : ""; // Google labels are one letter or digit
    u.searchParams.append("markers", `color:${p.gender === "Girls" ? "0xec4899" : "0x2563eb"}|${label}${p.lat.toFixed(4)},${(p.lng + nudge).toFixed(4)}`);
  }
  if (pins.length === 1) u.searchParams.set("zoom", "9");
  u.searchParams.set("key", key);
  return u.toString();
}

// The card's line: how many players and towns (no lookups).
export async function mapCounts(q: Q, programId: string): Promise<{ boys: number; girls: number; towns: number }> {
  const r = await q.query<{ city: string | null; state: string | null; gender: string; n: number }>(
    `select city, state, gender, count(*)::int as n from tryout_signups
      where program_id = $1 and withdrawn_at is null and city is not null and state is not null group by 1, 2, 3`,
    [programId],
  );
  const towns = new Set(r.rows.map((x) => townKey(x.city, x.state)).filter(Boolean));
  const sum = (g: string) => r.rows.filter((x) => x.gender === g).reduce((n, x) => n + x.n, 0);
  return { boys: sum("Boys"), girls: sum("Girls"), towns: towns.size };
}
