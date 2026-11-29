// My Roles (SPEC.md section 14): on any organization's page, a card for each organization where the person holds a role
// (Owner, Admin, Director areas), the one being viewed first. Each card names the roles and lists what's waiting for them;
// every line opens in place to its details (no page change), with a link there only as a last step. Owners also see a
// $ badge: team or player registrations since they last looked (registrations_seen). Only real roles count (CourtCaptain
// staff acting as Owner in the background get no cards, nor do they for organizations they set up: roles given by
// themselves). Read-only; every count is read on the server for this person.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { orgFeatures } from "./features";
import { AREAS, type Area } from "./org-admin";
import { unpublishedEvents } from "./org-metrics";
import { isOrgSlug } from "./orgs";
import { rosterTeams } from "./roster-done";
import { gamesToCorrect } from "./schedule-corrections";
import { scoreGames } from "./scores";
import type { Queryable } from "./sql";
import { easternDate, timeLabel } from "./time";

type Q = Pick<Queryable, "query">;
export type Detail = { main: string; sub?: string };
export type RoleItem = {
  key: string;
  tone: "red" | "amber" | "green";
  text: string;
  details: Detail[]; // shown when the line is opened (up to MAX, then "and n more")
  more?: number; // details not listed
  link?: { href: string; label: string }; // where to act, at the bottom of the opened line
  money?: number; // new registrations: the $ badge
  seen?: string; // opening it clears this organization's $ badge
};
export type RoleCard = { org: string; name: string; roles: string[]; items: RoleItem[] };

const MAX = 40;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const when = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const rank = { green: 0, red: 1, amber: 2 } as const; // new registrations, then red, then amber
const capped = (all: Detail[]) => ({ details: all.slice(0, MAX), ...(all.length > MAX ? { more: all.length - MAX } : {}) });

// Team (League) and player registrations since this Owner last looked (never looked: the last 7 days), newest first.
export async function newRegistrations(q: Q, coachId: string, org: string, now: Date): Promise<{ n: number; list: Detail[]; program: string | null }> {
  const r = await q.query<{ name: string; program: string; by: string | null; at: Date; program_id: string | null }>(
    `with s as (select coalesce((select seen_at from registrations_seen where coach_id = $1 and org = $2), $3::timestamptz - interval '7 days') as at)
     select t.name, p.name as program, g.registered_by as by, g.registered_at as at, p.id::text as program_id
       from scenic_registrations g join scenic_programs p on p.id = g.program_id join scenic_teams t on t.id = g.team_id
      where p.org = $2 and g.registered_at > (select at from s) and g.removed_by is null
     union all
     select g.first_name || ' ' || g.last_name, coalesce(pp.name, 'Registration'), null, coalesce(g.registered_at, g.added_at), null
       from registrations g left join player_programs pp on pp.id = g.program_id
      where coalesce(pp.org, 'thunder') = $2 and coalesce(g.registered_at, g.added_at) > (select at from s)
      order by at desc`,
    [coachId, org, now],
  );
  return {
    n: r.rows.length,
    list: r.rows.map((x) => ({ main: x.name, sub: `${x.program} · ${when(x.at)}${x.by ? ` · by ${x.by}` : ""}` })),
    program: r.rows.find((x) => x.program_id)?.program_id ?? null,
  };
}

// Opening the new registrations (or Registrations itself) clears the badge. Only the organization's Owners.
export async function markRegistrationsSeen(deps: { pool: Pool; now: () => Date }, viewer: SessionUser, org: unknown): Promise<boolean> {
  if (typeof org !== "string" || !isOrgSlug(org)) return false;
  const r = await deps.pool.query(
    `insert into registrations_seen (coach_id, org, seen_at) select $1, $2, $3 where has_role($1, $2, 'Owner')
     on conflict (coach_id, org) do update set seen_at = excluded.seen_at`,
    [viewer.coachId, org, deps.now()],
  );
  return (r.rowCount ?? 0) > 0;
}

// What's waiting in one Director area of an organization (nothing waiting: an empty list).
async function areaItems(q: Q, viewer: SessionUser, org: string, area: Area, now: Date): Promise<RoleItem[]> {
  const today = easternDate(now);
  const home = `/org/${org}`;
  const scheduler = { href: org === "scenic-city" ? "/org/scenic-city/scheduler" : `${home}?open=programs#programs`, label: "Open the Scheduler" };
  if (area === "scheduling") {
    const [unpublished, fix, removals] = await Promise.all([
      unpublishedEvents(q, org, now),
      gamesToCorrect(q, { org }, now),
      q.query<{ team: string; program: string; by: string; at: Date; games: number }>(
        `select t.name as team, p.name as program, x.requested_by as by, x.requested_at as at,
                (select count(*)::int from scenic_matchups m where m.program_id = x.program_id and x.team_id in (m.team_a, m.team_b)) as games
           from scenic_schedule_removals x join scenic_programs p on p.id = x.program_id join scenic_teams t on t.id = x.team_id
          where p.org = $1 and x.decision is null order by x.requested_at`,
        [org],
      ),
    ]);
    const out: RoleItem[] = [];
    const due = unpublished.filter((x) => x.day <= addDays(today, 14));
    if (due.length)
      out.push({
        key: "publish",
        tone: due.some((e) => e.day <= addDays(today, 2)) ? "red" : "amber",
        text: `${plural(due.length, "schedule")} to publish in the next 2 weeks`,
        ...capped(due.map((e) => ({ main: `${short(e.day)}: ${e.levels.join(" and ")}`, sub: `${e.program}${e.bracket ? " Brackets" : ""}` }))),
        link: scheduler,
      });
    if (fix.length)
      out.push({
        key: "fix",
        tone: "red",
        text: `${plural(fix.length, "game")} to correct`,
        ...capped(fix.map((g) => ({ main: `${g.a.name} vs ${g.b?.name ?? "TBD"}`, sub: `${short(g.day)}${g.starts ? ` ${timeLabel(g.starts)}` : ""} · ${g.why.join("; ")}` }))),
        link: scheduler,
      });
    if (removals.rows.length)
      out.push({
        key: "removals",
        tone: "red",
        text: `${plural(removals.rows.length, "team")} asking to come off the schedule`,
        ...capped(removals.rows.map((x) => ({ main: x.team, sub: `${x.program} · ${plural(x.games, "game")} · asked by ${x.by}, ${when(x.at)}` }))),
        link: scheduler,
      });
    return out;
  }
  if (area === "scores") {
    const games = (await scoreGames(q, viewer, org, now)) ?? [];
    const open = games.filter((g) => g.day < today && g.homeScore === null && !g.forfeit);
    return open.length
      ? [
          {
            key: "scores",
            tone: "red",
            text: `${plural(open.length, "played game")} with no score`,
            ...capped(open.map((g) => ({ main: `${g.home} vs ${g.away}`, sub: `${short(g.day)}${g.starts ? ` ${timeLabel(g.starts)}` : ""}${g.gym ? ` · ${g.gym}` : ""} · ${g.group}` }))),
            link: { href: `${home}?open=scores#scores`, label: "Enter scores" },
          },
        ]
      : [];
  }
  if (area === "support") {
    const r = await q.query<{ who: string; question: string; status: string; at: Date }>(
      `select u.first_name || ' ' || u.last_name as who, q.question, q.status, q.asked_at as at
         from support_questions q join users u on u.coach_id = q.coach_id
        where q.org = $1 and q.status in ('new', 'working') order by q.asked_at`,
      [org],
    );
    const list = (status: string) => r.rows.filter((x) => x.status === status).map((x) => ({ main: x.who, sub: `${when(x.at)} · ${x.question.slice(0, 120)}` }));
    const out: RoleItem[] = [];
    const fresh = list("new");
    const working = list("working");
    if (fresh.length) out.push({ key: "chats", tone: "red", text: `${plural(fresh.length, "new Support chat")}`, ...capped(fresh) });
    if (working.length) out.push({ key: "working", tone: "amber", text: `${plural(working.length, "Support chat")} being worked on`, ...capped(working) });
    for (const i of out) i.details.push({ main: "Answer them: tap ? at the top of the page → New." });
    return out;
  }
  if (area === "teams") {
    const numbers = org !== "thunder" || (await orgFeatures(q, org)).has("uniforms");
    const teams = await rosterTeams(q, org, now, numbers);
    const open = teams.filter((t) => t.missing.length);
    return open.length
      ? [
          {
            key: "rosters",
            tone: "amber",
            text: `${open.length} of ${teams.length} rosters not complete`,
            ...capped(open.map((t) => ({ main: t.name, sub: t.missing.join(", ").replace(/^./, (ch) => ch.toUpperCase()) }))),
          },
        ]
      : [];
  }
  return [];
}

// The person's cards: one per organization where they hold Owner, Admin or Director, `here` first, then by name. Owners
// and Admins hold every area: their card gathers what's waiting in all of them. Empty: no role anywhere.
export async function myRoles(deps: { pool: Q; now: () => Date }, viewer: SessionUser, here: string): Promise<RoleCard[]> {
  const now = deps.now();
  const r = await deps.pool.query<{ org: string; name: string; roles: string[]; areas: string[] }>(
    `select r.org, coalesce(nullif(o.short_name, ''), o.name) as name, array_agg(r.role order by r.role desc) as roles,
            coalesce((select array_agg(a.area) from active_director_areas a where a.coach_id = $1 and a.org = r.org), '{}') as areas
       from org_roles r join organizations o on o.slug = r.org
      where r.coach_id = $1 and r.role in ('Owner', 'Admin', 'Director')
      group by r.org, o.name, o.short_name
      -- CourtCaptain staff who set an organization up hold its roles by default (given by themselves): not a purpose
      -- there, so not shown. A role someone else gave them there shows it.
     having not (exists (select 1 from platform_admins pa where pa.coach_id = $1) and bool_and(r.granted_by is not distinct from $2))`,
    [viewer.coachId, `${viewer.firstName} ${viewer.lastName}`],
  );
  const rows = r.rows.sort((a, b) => Number(b.org === here) - Number(a.org === here) || a.name.localeCompare(b.name));
  return Promise.all(
    rows.map(async (x) => {
      const owner = x.roles.includes("Owner");
      const admin = owner || x.roles.includes("Admin");
      const areas = admin ? AREAS.map((a) => a.key) : AREAS.filter((a) => x.areas.includes(a.key)).map((a) => a.key);
      const roles = admin ? [owner ? "Owner" : "Admin"] : areas.length ? areas.map((k) => `Director of ${AREAS.find((a) => a.key === k)!.name}`) : ["Director"];
      const [regs, ...each] = await Promise.all([owner ? newRegistrations(deps.pool, viewer.coachId, x.org, now) : null, ...areas.map((a) => areaItems(deps.pool, viewer, x.org, a, now))]);
      const items = each.flat();
      if (regs?.n)
        items.push({
          key: "regs",
          tone: "green",
          text: `${plural(regs.n, "new registration")} since you last looked`,
          ...capped(regs.list),
          money: regs.n,
          seen: x.org,
          link: {
            href: regs.program && x.org === "scenic-city" ? `/org/scenic-city/programs/${regs.program}?open=registrations#registrations` : `/org/${x.org}?open=registrations#registrations`,
            label: "Open Registrations",
          },
        });
      return { org: x.org, name: x.name, roles, items: items.sort((a, b) => rank[a.tone] - rank[b.tone]) };
    }),
  );
}
