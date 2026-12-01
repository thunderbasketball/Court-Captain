// CourtCaptain's visits trend (the top of the CourtCaptain page, SPEC.md section 14): page views on every organization's
// pages together (lib/site-visits.ts; signed-in people, not View As or CourtCaptain staff), for the Last 24 Hours (per
// hour), Last 7 Days (per day) and Last 12 Weeks (per week, Monday to Sunday), Eastern time. CourtCaptain staff only.
import { isPlatformAdmin } from "./platform";
import type { Queryable } from "./sql";
import { localParts } from "./time";

type Deps = { pool: Pick<Queryable, "query">; now: () => Date };

export const PLATFORM_VISIT_RANGES = [
  { key: "day", label: "Last 24 Hrs" },
  { key: "week", label: "Last 7 Days" },
  { key: "weeks", label: "Last 12 Weeks" },
] as const;
export type PlatformVisitRange = (typeof PLATFORM_VISIT_RANGES)[number]["key"];

// `start`: Eastern wall-clock time of the bucket ("2026-11-30T14:00"); `orgs`: how many organizations had visits.
export type PlatformVisitStats = { views: number; people: number; orgs: number; buckets: { start: string; n: number }[] };

const HOUR = 3_600_000;
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};
// A local date string moved by n days.
const shift = (day: string, n: number) => ymd(Number(day.slice(0, 4)), Number(day.slice(5, 7)), Number(day.slice(8, 10)) + n);
const mondayOf = (day: string, weekday: number) => shift(day, -((weekday + 6) % 7));

export async function platformVisits(deps: Deps, viewer: { coachId: string }): Promise<Record<PlatformVisitRange, PlatformVisitStats> | null> {
  if (!(await isPlatformAdmin(deps.pool, viewer.coachId))) return null;
  const now = deps.now();
  const n = localParts(now);
  const today = ymd(n.year, n.month, n.day);
  const firstMonday = shift(mondayOf(today, n.weekday), -7 * 11);
  // Everything since the first of those Mondays (a day early, for the time zone), per person per hour, all organizations.
  const r = await deps.pool.query<{ hour: Date; coach_id: string; org: string; views: number }>(
    "select hour, coach_id, org, views from site_visits where hour >= ($1::date - 1)::timestamptz and hour <= $2",
    [firstMonday, now],
  );

  // The buckets of each range, and which one a visit's hour falls in.
  const thisHour = Math.floor(now.getTime() / HOUR) * HOUR;
  const hours = Array.from({ length: 24 }, (_, i) => thisHour - (23 - i) * HOUR);
  const label = (ms: number) => {
    const p = localParts(new Date(ms));
    return `${ymd(p.year, p.month, p.day)}T${pad(p.hour)}:00`;
  };
  const days = Array.from({ length: 7 }, (_, i) => shift(today, i - 6));
  const mondays = Array.from({ length: 12 }, (_, i) => shift(firstMonday, 7 * i));
  const ranges: Record<PlatformVisitRange, { starts: string[]; bucket: (ms: number, day: string, weekday: number) => string | null }> = {
    day: { starts: hours.map(label), bucket: (ms) => (ms >= hours[0] && ms <= thisHour ? label(ms) : null) },
    week: { starts: days.map((d) => `${d}T00:00`), bucket: (_, day) => (day >= days[0] ? `${day}T00:00` : null) },
    weeks: { starts: mondays.map((d) => `${d}T00:00`), bucket: (_, day, wd) => (day >= firstMonday ? `${mondayOf(day, wd)}T00:00` : null) },
  };
  const rows = r.rows.map((v) => {
    const p = localParts(v.hour);
    return { ...v, ms: v.hour.getTime(), day: ymd(p.year, p.month, p.day), weekday: p.weekday };
  });
  return Object.fromEntries(
    PLATFORM_VISIT_RANGES.map(({ key }) => {
      const { starts, bucket } = ranges[key];
      const by = new Map(starts.map((start) => [start, { start, n: 0 }]));
      const people = new Set<string>();
      const orgs = new Set<string>();
      let views = 0;
      for (const v of rows) {
        const b = by.get(bucket(v.ms, v.day, v.weekday) ?? "");
        if (!b) continue;
        b.n += v.views;
        views += v.views;
        people.add(v.coach_id);
        orgs.add(v.org);
      }
      return [key, { views, people: people.size, orgs: orgs.size, buckets: [...by.values()] }];
    }),
  ) as Record<PlatformVisitRange, PlatformVisitStats>;
}
