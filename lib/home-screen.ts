// Home screen pop-up tracking (Earl, Dec 14): each phone or tablet keeps a random id and reports what happened with the
// 📲 pop-up (app/AddToHomeScreen.tsx): shown, Got it, Not now, Installed (Android's button), and each day it's opened
// from the home screen icon. Logged in or not; the person logged in on it is kept with it. 📊 Reports shows the counts
// to CourtCaptain staff (homeScreenReport).
import type { Queryable } from "./sql";

export const HOME_EVENTS = ["shown", "got_it", "not_now", "installed", "app"] as const;
export type HomeEvent = (typeof HOME_EVENTS)[number];
export const HOME_KINDS = ["iphone", "iphone-other", "iphone-inapp", "android", "other"] as const;
export type HomeKind = (typeof HOME_KINDS)[number];

// Checks what a phone sent (never trusted): null when it isn't one of ours.
export function parseHomeReport(body: unknown): { device: string; kind: HomeKind; event: HomeEvent } | null {
  if (!body || typeof body !== "object") return null;
  const { device, kind, event } = body as Record<string, unknown>;
  if (typeof device !== "string" || !/^[A-Za-z0-9-]{16,64}$/.test(device)) return null;
  if (typeof kind !== "string" || !(HOME_KINDS as readonly string[]).includes(kind)) return null;
  if (typeof event !== "string" || !(HOME_EVENTS as readonly string[]).includes(event)) return null;
  return { device, kind: kind as HomeKind, event: event as HomeEvent };
}

// Records one event for a device (one statement, so two at once can't collide). A logged-out visit keeps who was last
// logged in on it.
export async function recordHomeScreen(
  q: Pick<Queryable, "query">,
  r: { device: string; kind: HomeKind; event: HomeEvent; coachId: string | null },
  now: Date,
): Promise<void> {
  const choice = r.event === "got_it" || r.event === "not_now" || r.event === "installed" ? r.event : null;
  await q.query(
    `insert into home_screen_devices as d (device_id, coach_id, kind, first_seen, shown_count, last_shown, choice, choice_at, app_first, app_last)
     values ($1, $2, $3, $4::timestamptz, case when $5::text = 'shown' then 1 else 0 end, case when $5::text = 'shown' then $4::timestamptz end,
             $6::text, case when $6::text is not null then $4::timestamptz end, case when $5::text = 'app' then $4::timestamptz end, case when $5::text = 'app' then $4::timestamptz end)
     on conflict (device_id) do update set
       coach_id = coalesce(excluded.coach_id, d.coach_id),
       kind = excluded.kind,
       shown_count = d.shown_count + excluded.shown_count,
       last_shown = coalesce(excluded.last_shown, d.last_shown),
       choice = coalesce(excluded.choice, d.choice),
       choice_at = coalesce(excluded.choice_at, d.choice_at),
       app_first = coalesce(d.app_first, excluded.app_first),
       app_last = coalesce(excluded.app_last, d.app_last)`,
    [r.device, r.coachId, r.kind, now, r.event, choice],
  );
}

export type HomeScreenPerson = { name: string; devices: number; app: boolean; choice: string | null; lastApp: string | null };
export type HomeScreenReport = {
  devices: number; // phones and tablets seen
  shown: number; // the pop-up showed on them
  gotIt: number;
  notNow: number;
  installed: number;
  usingApp: number; // opened from the home screen icon at least once
  appWeek: number; // … in the last 7 days
  byKind: { kind: HomeKind; devices: number; usingApp: number }[];
  people: HomeScreenPerson[]; // logged-in people: using the app first, then by name
};

// The numbers for 📊 Reports (CourtCaptain staff only; the caller checks).
export async function homeScreenReport(q: Pick<Queryable, "query">, now: Date): Promise<HomeScreenReport> {
  const t = await q.query<Omit<HomeScreenReport, "byKind" | "people">>(
    `select count(*)::int as devices,
            count(*) filter (where shown_count > 0)::int as "shown",
            count(*) filter (where choice = 'got_it')::int as "gotIt",
            count(*) filter (where choice = 'not_now')::int as "notNow",
            count(*) filter (where choice = 'installed')::int as installed,
            count(*) filter (where app_first is not null)::int as "usingApp",
            count(*) filter (where app_last > $1::timestamptz - interval '7 days')::int as "appWeek"
       from home_screen_devices`,
    [now],
  );
  const k = await q.query<{ kind: HomeKind; devices: number; usingApp: number }>(
    `select kind, count(*)::int as devices, count(*) filter (where app_first is not null)::int as "usingApp"
       from home_screen_devices group by kind order by count(*) desc, kind`,
  );
  const p = await q.query<HomeScreenPerson>(
    `select trim(u.first_name || ' ' || u.last_name) as name, count(*)::int as devices,
            bool_or(d.app_first is not null) as app,
            (array_agg(d.choice order by d.choice_at desc nulls last))[1] as choice,
            max(d.app_last)::text as "lastApp"
       from home_screen_devices d join users u on u.coach_id = d.coach_id
      group by u.coach_id, u.first_name, u.last_name
      order by bool_or(d.app_first is not null) desc, lower(u.last_name), lower(u.first_name)`,
  );
  return { ...t.rows[0], byKind: k.rows, people: p.rows };
}
