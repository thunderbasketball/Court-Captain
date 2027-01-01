// 🦓 The Assigner's next Game Day (Earl, Dec 31: "each time the scheduler logs in, pop up the next games: officials
// scheduled for the date, and a breakdown of what he has for that day"). For each officials group this person assigns
// for: its next day with games on the board, how many games and referee spots, how many are filled and open, and the
// officials on it (confirmed, said no, waiting), gym by gym. Read from the same board as Games to officiate.
import type { SessionUser } from "./auth/service";
import { schedulesOfficials } from "./officials";
import { orgHasOwnArea } from "./org-admin";
import { officialsBoard } from "./officiating-schedule";
import { dayCrew, gymCrews } from "./officiating-crew";
import { TZ, easternDate } from "./time";
import type { Pool } from "pg";

type Deps = { pool: Pool; now: () => Date };
type Counts = { games: number; spots: number; filled: number; open: number; scheduled: number; yes: number; no: number; waiting: number };
export type ReplaceAsk = { official: string; date: string; time: string; place: string; game: string; note: string | null };
export type AssignerDay = Counts & {
  org: string;
  orgName: string;
  date: string;
  gyms: (Counts & { key: string; place: string })[];
  replace: ReplaceAsk[]; // every coming game's officials who confirmed and asked to be replaced (any day), soonest first
  // Officials on this day who have never logged in to the app (Earl, Dec 31), by last name, to text how to log in and
  // confirm their games (loginUrl: the group's login page).
  neverIn: { id: string; name: string; first: string; cell: string }[];
  loginUrl: string;
};

function counts(games: { spots: { official: unknown }[] }[], crew: { status: string }[]): Counts {
  const spots = games.reduce((n, g) => n + g.spots.length, 0);
  const filled = games.reduce((n, g) => n + g.spots.filter((s) => s.official).length, 0);
  const yes = crew.filter((c) => c.status === "yes").length;
  const no = crew.filter((c) => c.status === "no").length;
  return { games: games.length, spots, filled, open: spots - filled, scheduled: crew.length, yes, no, waiting: crew.length - yes - no };
}

// Only Wednesday, Thursday and Friday, for a Game Day that weekend (Earl, Jan 1): Wed up to 4 days ahead, Thu 3, Fri 2
// (through Sunday). Dates are Eastern "YYYY-MM-DD".
export function popupDay(today: string, gameDay: string): boolean {
  const day = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const wd = new Date(day(today)).getUTCDay(); // 0 Sunday … 6 Saturday
  if (wd < 3 || wd > 5) return false;
  const ahead = Math.round((day(gameDay) - day(today)) / 86_400_000);
  return ahead >= 0 && ahead <= 7 - wd;
}

export async function assignerNextDays(deps: Deps, viewer: SessionUser): Promise<AssignerDay[]> {
  const orgs = await deps.pool.query<{ org: string; name: string }>(
    `select distinct r.org, o.name from org_roles r join organizations o on o.slug = r.org where r.coach_id = $1 order by o.name`,
    [viewer.coachId],
  );
  const today = easternDate(deps.now());
  const out: AssignerDay[] = [];
  for (const o of orgs.rows) {
    if (!(await schedulesOfficials(deps.pool, viewer, o.org))) continue;
    // Only a Scheduler themselves (Earl, Jan 1: not an Owner or CourtCaptain staff, who can see everything; they see it
    // when they View as the Scheduler).
    if (!(await orgHasOwnArea(deps.pool, viewer.coachId, o.org, "assign"))) continue;
    const board = await officialsBoard(deps, viewer, o.org);
    const coming = (board?.days ?? []).filter((d) => d.date >= today).sort((a, b) => a.date.localeCompare(b.date));
    const day = coming[0];
    if (!day || !popupDay(today, day.date)) continue;
    const replace: ReplaceAsk[] = coming.flatMap((d) =>
      d.gyms.flatMap((g) =>
        g.games
          .filter((x) => !x.started)
          .flatMap((x) =>
            x.spots
              .filter((s) => s.official && s.replace)
              .map((s) => ({
                official: s.official!.name,
                date: d.date,
                time: new Date(x.start).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }),
                place: x.court ? `${g.place} · ${x.court}` : g.place,
                game: `${x.home} vs ${x.away}`,
                note: s.replace!.note,
              })),
          ),
      ),
    );
    const crews = new Map(gymCrews(day).map((g) => [g.key, g.crew]));
    const crewIds = dayCrew(day).map((c) => c.id);
    const neverIn = crewIds.length
      ? (
          await deps.pool.query<{ id: string; name: string; first: string; cell: string }>(
            `select coach_id as id, first_name || ' ' || last_name as name, first_name as first, cell
               from users where coach_id = any($1::text[]) and last_login_at is null and coalesce(cell, '') <> ''
              order by lower(last_name), lower(first_name)`,
            [crewIds],
          )
        ).rows
      : [];
    out.push({
      org: o.org,
      orgName: o.name,
      date: day.date,
      ...counts(day.gyms.flatMap((g) => g.games), dayCrew(day)),
      gyms: day.gyms.map((g) => ({ key: g.key, place: g.place, ...counts(g.games, crews.get(g.key) ?? []) })),
      replace,
      neverIn,
      loginUrl: `${(process.env.APP_URL ?? "https://court-captain.com").replace(/\/$/, "")}/login/${o.org}`,
    });
  }
  return out;
}
