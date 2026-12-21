// Classic view (Earl, Dec 21: everyone switches to the new view; "Classic view" opens the old one for that visit, and
// what people do there is recorded to improve the new view). SPEC.md section 14.
import type { SessionUser } from "./auth/service";
import type { Queryable } from "./sql";

// The cookie that says this visit is in Classic: set by /classic, ends when the browser closes, after 12 hours, at
// login, or with "New view".
export const CLASSIC_COOKIE = "cc_classic";
export const CLASSIC_HOURS = 12;

export const CLASSIC_KINDS = ["switch", "page", "card", "back"] as const;
export type ClassicKind = (typeof CLASSIC_KINDS)[number];

type Deps = { pool: Pick<Queryable, "query">; now: () => Date };

// A page's address with its numbers and ids masked (/org/thunder/teams/2373 → /org/thunder/teams/#), no query values.
export function maskPath(path: string): string {
  const [p] = path.split(/[?#]/);
  return (
    p
      .split("/")
      .map((s) => (/^\d+$/.test(s) || /^[0-9a-f-]{16,}$/i.test(s) ? "#" : s))
      .join("/")
      .slice(0, 80) || "/"
  );
}

// A card's title, tidied: one line, at most 80 characters.
export function cleanWhat(s: string): string {
  return s.replace(/\s+/g, " ").trim().slice(0, 80);
}

// One thing done in Classic. View As and CourtCaptain staff aren't recorded.
export async function recordClassic(deps: Deps, viewer: SessionUser, org: string | null, kind: ClassicKind, what: string) {
  if (viewer.actingBy || !CLASSIC_KINDS.includes(kind)) return;
  const w = kind === "page" ? maskPath(what) : cleanWhat(what);
  await deps.pool.query(
    `insert into classic_events (coach_id, org, kind, what, at)
     select $1, $2, $3, $4, $5 where not exists (select 1 from platform_admins where coach_id = $1)`,
    [viewer.coachId, org && /^[a-z0-9-]{1,40}$/.test(org) ? org : null, kind, w, deps.now()],
  );
}

export type ClassicReport = {
  days: number;
  people: number;
  switches: number;
  backs: number;
  pages: { what: string; n: number; people: number }[];
  cards: { what: string; n: number; people: number }[];
  who: { name: string; org: string | null; switches: number; last: string }[];
};

// For CourtCaptain staff (the caller checks): the last `days` days of Classic view use.
export async function classicReport(deps: Deps, days = 7): Promise<ClassicReport> {
  const since = new Date(deps.now().getTime() - days * 24 * 3600 * 1000);
  const [tot, pages, cards, who] = await Promise.all([
    deps.pool.query<{ people: number; switches: number; backs: number }>(
      `select count(distinct coach_id)::int people, count(*) filter (where kind = 'switch')::int switches,
              count(*) filter (where kind = 'back')::int backs
         from classic_events where at >= $1`,
      [since],
    ),
    deps.pool.query<{ what: string; n: number; people: number }>(
      `select what, count(*)::int n, count(distinct coach_id)::int people from classic_events
        where at >= $1 and kind = 'page' group by what order by n desc, what limit 25`,
      [since],
    ),
    deps.pool.query<{ what: string; n: number; people: number }>(
      `select what, count(*)::int n, count(distinct coach_id)::int people from classic_events
        where at >= $1 and kind = 'card' group by what order by n desc, what limit 25`,
      [since],
    ),
    deps.pool.query<{ name: string; org: string | null; switches: number; last: Date }>(
      `select trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) as name,
              (array_agg(e.org order by e.at desc) filter (where e.org is not null))[1] as org,
              count(*) filter (where e.kind = 'switch')::int switches, max(e.at) last
         from classic_events e left join users u on u.coach_id = e.coach_id
        where e.at >= $1 group by e.coach_id, u.first_name, u.last_name
        order by switches desc, last desc limit 50`,
      [since],
    ),
  ]);
  return {
    days,
    ...tot.rows[0],
    pages: pages.rows,
    cards: cards.rows,
    who: who.rows.map((r) => ({ ...r, last: r.last.toISOString() })),
  };
}

// Whether the new view has something for this person (Earl, Dec 21): a role in an organization, a team (staff or coach),
// a family, or an officials group they referee for (the Official view). Anyone else keeps the Classic Home.
export async function newViewFor(q: Pick<Queryable, "query">, coachId: string): Promise<boolean> {
  const r = await q.query(
    `select 1 where exists (select 1 from org_roles where coach_id = $1)
        or exists (select 1 from team_staff where coach_id = $1)
        or exists (select 1 from org_team_coaches where coach_id = $1)
        or exists (select 1 from scenic_teams where coach_id = $1 or owner_coach_id = $1)
        or exists (select 1 from org_officials where coach_id = $1 and level is not null)`,
    [coachId],
  );
  return !!r.rowCount;
}
