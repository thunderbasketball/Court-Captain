// Team staff read the League's rules (SPEC.md section 13): once per person per League, a pop-up shows its rules (the
// rules page kept in the app, lib/rules-doc) to anyone on the staff of a team registered in it (Head and Assistant
// Coaches, Team Managers, Team Parents; Thunder's, an organization's or the League's own team) while it hasn't ended.
// They scroll to the bottom and check "I have read the rules"; when, and the rules they read, are kept. When the rules
// change, they're asked again, with what's new highlighted and what's gone listed. Never while someone views as them.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { parseRules, type RulesSection } from "./rules-doc";
import { withTx, type Queryable } from "./sql";
import { easternDate } from "./time";
import { byOrgTeamPerson, type CoachUse, type PersonRow } from "./coach-use";

type Q = Pick<Queryable, "query">;
type Deps = { pool: Pool; now: () => Date };

// The League teams this person is on the staff of ($1), in any role.
const MY_TEAMS = `
  select st.id from scenic_teams st where st.coach_id = $1 or st.owner_coach_id = $1
  union select s.team_id from scenic_team_staff s where s.coach_id = $1
  union select st.id from scenic_teams st join org_team_coaches c on c.team_id = st.org_team_id where c.coach_id = $1
  union select st.id from scenic_teams st join team_staff s on s.team_id = st.thunder_team_id where s.coach_id = $1`;

// The rules as compared: spacing doesn't count (a refresh from the Google Doc that only moves spaces asks no one again).
const NORM = (col: string) => `regexp_replace(trim(${col}), '\\s+', ' ', 'g')`;
// The Leagues (not ended, with rules in the app) one of their teams is registered in whose rules, as they are now, they
// haven't confirmed: never read, or changed since (`seen`: the rules they confirmed then).
const TO_READ = `
  select p.id, p.name, p.rules_md, md5(${NORM("p.rules_md")}) as version, x.seen_md as seen from scenic_programs p
    left join league_rules_read x on x.program_id = p.id and x.coach_id = $1
   where p.kind = 'League' and p.ends_on >= $2::date and p.rules_md is not null
     and exists (select 1 from scenic_registrations r where r.program_id = p.id and r.removed_by is null and r.team_id in (${MY_TEAMS}))
     and (x.coach_id is null or ${NORM("coalesce(x.seen_md, '')")} <> ${NORM("p.rules_md")})`;

// A block of the rules, marked new when it wasn't in the rules they confirmed before.
export type MarkedSection = Omit<RulesSection, "blocks"> & { isNew: boolean; blocks: (RulesSection["blocks"][number] & { isNew: boolean })[] };
// changed: they confirmed earlier rules (new blocks are highlighted; `removed`: lines taken out since).
export type RulesToRead = { programId: string; name: string; version: string; changed: boolean; sections: MarkedSection[]; removed: string[] };

const key = (kind: string, text: string) => `${kind}|${text.replace(/\s+/g, " ").trim().toLowerCase()}`;
// Pure: the rules now, each section and block marked new when it wasn't in `before` (null: nothing to compare, none new),
// and the lines in `before` that are gone.
export function markChanges(now: RulesSection[], before: RulesSection[] | null): { sections: MarkedSection[]; removed: string[] } {
  if (!before) return { sections: now.map((s) => ({ ...s, isNew: false, blocks: s.blocks.map((b) => ({ ...b, isNew: false })) })), removed: [] };
  const old = new Set(before.flatMap((s) => s.blocks.map((b) => key(b.kind, b.text))));
  const titles = new Set(before.map((s) => key("h", s.title)));
  const still = new Set(now.flatMap((s) => s.blocks.map((b) => key(b.kind, b.text))));
  return {
    sections: now.map((s) => ({ ...s, isNew: !!s.title && !titles.has(key("h", s.title)), blocks: s.blocks.map((b) => ({ ...b, isNew: !old.has(key(b.kind, b.text)) })) })),
    removed: before.flatMap((s) => s.blocks.filter((b) => !still.has(key(b.kind, b.text))).map((b) => b.text)),
  };
}

// The first League whose rules they still need to read (oldest first), or null.
export async function rulesToRead(q: Q, viewer: SessionUser, now: Date): Promise<RulesToRead | null> {
  if (viewer.actingBy) return null;
  const r = await q.query<{ id: string; name: string; rules_md: string; version: string; seen: string | null }>(`${TO_READ} order by p.starts_on, p.id limit 1`, [
    viewer.coachId,
    easternDate(now),
  ]);
  const p = r.rows[0];
  if (!p) return null;
  const marked = markChanges(parseRules(p.rules_md), p.seen ? parseRules(p.seen) : null);
  return { programId: String(p.id), name: p.name, version: p.version, changed: !!p.seen, ...marked };
}

// "I have read the rules": only for a League they're asked about, and only the rules they were shown (`version`; changed
// since: they're shown the new ones). Keeps the rules they confirmed and when.
export async function markRulesRead(deps: Deps, viewer: SessionUser, programId: unknown, version: unknown): Promise<{ ok: true } | { ok: false; message: string }> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (typeof programId !== "string" || !/^\d{1,18}$/.test(programId)) return { ok: false, message: "That League wasn't found." };
  return withTx(deps.pool, async (q) => {
    const asked = (await q.query<{ rules_md: string; version: string }>(`${TO_READ} and p.id = $3`, [viewer.coachId, easternDate(deps.now()), programId])).rows[0];
    if (!asked) return { ok: true as const }; // already confirmed (or not one of theirs): nothing to do
    if (asked.version !== version) return { ok: false as const, message: "The rules were just changed. Reload to read the new ones." };
    await q.query(
      `insert into league_rules_read (program_id, coach_id, read_at, seen_md) values ($1, $2, $3, $4)
       on conflict (program_id, coach_id) do update set read_at = excluded.read_at, seen_md = excluded.seen_md`,
      [programId, viewer.coachId, deps.now(), asked.rules_md],
    );
    return { ok: true as const };
  });
}

// Home's Metrics: of the staff (with a login) of the organization's teams registered in a current League with rules in
// the app (the League itself: every team in its Leagues), how many have read them. By organization, then team, then person
// (with when they read them), fewest first; `waiting`
// names who hasn't (by last name). Null: no such staff.
export type RulesReadMetric = CoachUse & { waiting: { name: string; teams: string[] }[] };
export async function rulesReadMetric(q: Q, org: string, now: Date): Promise<RulesReadMetric | null> {
  const r = await q.query<PersonRow>(
    `with p as (select id, org, rules_md, md5(${NORM("rules_md")}) as v from scenic_programs where kind = 'League' and ends_on >= $2::date and rules_md is not null),
     -- Who read each League's rules as they are now: once per reading (not per staff row), the exact text first (fast),
     -- spacing-only differences after.
     rd as (select x.program_id, x.coach_id, x.read_at from league_rules_read x join p on p.id = x.program_id
             where case when x.seen_md = p.rules_md then true else md5(${NORM("coalesce(x.seen_md, '')")}) = p.v end),
     t as (select distinct r.program_id, st.id as team_id, st.name
             from scenic_registrations r join p on p.id = r.program_id join scenic_teams st on st.id = r.team_id
             left join org_teams ot on ot.id = st.org_team_id left join partners pa on pa.id = st.partner_id
            where r.removed_by is null and st.name not like '%(DEV)'
              and (p.org = $1 or ot.org = $1 or ($1 = 'thunder' and st.thunder_team_id is not null) or pa.org_slug = $1)),
     s as (select t.program_id, t.team_id, t.name, x.coach_id from t join scenic_teams st on st.id = t.team_id
             cross join lateral (
               select st.coach_id union select st.owner_coach_id
               union select ss.coach_id from scenic_team_staff ss where ss.team_id = st.id
               union select c.coach_id from org_team_coaches c where c.team_id = st.org_team_id
               union select ts.coach_id from team_staff ts where ts.team_id = st.thunder_team_id) x (coach_id)
            where x.coach_id is not null)
     select distinct u.coach_id as coach, u.first_name as first, u.last_name as last, s.name as team, s.team_id::text as "teamId",
            coalesce(pa2.name, (select o.name from organizations o where o.slug = ot2.org),
                     case when st.thunder_team_id is not null then (select o.name from organizations o where o.slug = 'thunder') end, 'Solo teams') as org,
            exists (select 1 from rd where rd.program_id = s.program_id and rd.coach_id = s.coach_id) as done,
            (select x.read_at from league_rules_read x where x.program_id = s.program_id and x.coach_id = s.coach_id) as at
       from s join users u on u.coach_id = s.coach_id and u.active
       join scenic_teams st on st.id = s.team_id left join partners pa2 on pa2.id = st.partner_id left join org_teams ot2 on ot2.id = st.org_team_id`,
    [org, easternDate(now)],
  );
  if (!r.rows.length) return null;
  const people = new Map<string, { name: string; first: string; last: string; teams: string[]; done: boolean }>();
  for (const x of r.rows) {
    const c = people.get(x.coach) ?? people.set(x.coach, { name: `${x.first} ${x.last}`, first: x.first, last: x.last, teams: [], done: true }).get(x.coach)!;
    c.teams.push(x.team);
    c.done &&= x.done;
  }
  const pct = (a: number, b: number) => Math.round((a * 100) / b);
  const all = [...people.values()];
  const using = all.filter((c) => c.done).length;
  return {
    using,
    total: all.length,
    percent: pct(using, all.length),
    by: "organization",
    parts: byOrgTeamPerson(r.rows),
    waiting: all
      .filter((c) => !c.done)
      .sort((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first))
      .map((c) => ({ name: c.name, teams: [...new Set(c.teams)].sort((a, b) => a.localeCompare(b)) })),
  };
}
