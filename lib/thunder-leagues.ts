// Thunder's teams in Scenic City programs (SPEC.md section 14), like every organization's: Thunder's Directors of Programs
// register its teams (all unregistered ones at once, as ALL Season). Each team gets a copy in Scenic City under Thunder's
// partner record, named like every organization's team: grade and gender, its Alternate name (else Thunder's short
// name), its Head Coach's last name ("4G Thunder Epps"); read-only there and kept in step with the team.
import type { Pool, PoolClient } from "pg";
import type { SessionUser } from "./auth/service";
import { hasFeature } from "./features";
import { hasArea } from "./org-admin";
import { partnerFor, type OrgProgram } from "./org-leagues";
import { orgName, orgShort } from "./org-registry";
import { lastBatches } from "./register-batches";
import { previewTx, programRegStatus, registerBatch, type BatchPay, type BatchResult } from "./scenic-programs";
import { easternDate } from "./time";
import { addToCart, findTeam } from "./cart";
import { withTx } from "./sql";

type Deps = { pool: Pool; now: () => Date };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };
const LEAGUE = "scenic-city";
const by = (v: SessionUser) => `${v.firstName} ${v.lastName}`;
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const regOpen = (today: string, opens: string, closes: string) =>
  today < opens ? "upcoming" : today > closes ? "closed" : "open";

// A Thunder team's name in leagues (SQL on its `teams` row): "5B Johnson" → "5B Thunder Johnson": its Alternate name in
// Thunder's place when it has one, else Thunder's Default Alternate name, else Thunder's short name.
const BASE_NAME = (t: string) =>
  `regexp_replace(${t}.name, '^(\\S+)\\s+', '\\1 ' || coalesce(nullif(trim(${t}.alt_name), ''),
     (select coalesce(default_alt_name, short_name) from organizations where slug = 'thunder'), 'Thunder') || ' ')`;
// Two Seasons' teams with the same name (Winter's and Spring's 6B Lopez; Earl, Dec 26): the newer one also says its
// Season's first word, "6B Thunder Lopez (Spring)", so the League can tell them apart (its names are one per club).
const COPY_NAME = (t: string) =>
  `(${BASE_NAME(t)} || coalesce((select ' (' || split_part(sp.name, ' ', 1) || ')' from player_programs sp
     where sp.id = ${t}.program_id and exists (select 1 from teams o where o.id < ${t}.id
       and o.program_id is distinct from ${t}.program_id and lower(${BASE_NAME("o")}) = lower(${BASE_NAME(t)}))), ''))`;

// A Thunder team's level in League events (REC or COMP): a Spring team (one with a Season level: Local, Regional or
// National) plays as COMP (Earl, Dec 26: Spring events are open to any level); else its own REC or COMP.
const LEAGUE_LEVEL = (t: string) => `(case when ${t}.season_level is not null then 'COMP' else ${t}.level end)`;

// The copy of a Thunder team in Scenic City, made or brought up to date: its name (COPY_NAME), gender,
// grade (one, or two in a row; a wider team plays as its top grade), level and Head Coach.
async function thunderCopy(q: PoolClient, teamId: string, partnerId: string, byName: string, now: Date): Promise<string> {
  const r = await q.query<{ id: string }>(
    `with t as (
       select t.id, t.name, t.alt_name, t.gender, ${LEAGUE_LEVEL("t")} as level, t.program_id,
              (select min(case g when 'K' then 0 else g::int end) from unnest(t.grades) g) as lo,
              (select max(case g when 'K' then 0 else g::int end) from unnest(t.grades) g) as hi,
              (select s.coach_id from team_staff s where s.team_id = t.id and s.role = 'HeadCoach') as head
       from teams t where t.id = $1)
     insert into scenic_teams (name, gender, grade_low, grade, level, partner_id, coach_id, created_by, created_at, updated_by, updated_at, thunder_team_id)
     select ${COPY_NAME("t")}, t.gender,
            case when t.hi - t.lo > 1 then t.hi else t.lo end, t.hi, t.level, $2, t.head, $3, $4, $3, $4, t.id from t
     on conflict (thunder_team_id) do update set name = excluded.name, gender = excluded.gender, grade_low = excluded.grade_low,
       grade = excluded.grade, level = excluded.level, partner_id = excluded.partner_id, coach_id = excluded.coach_id
     returning id::text`,
    [teamId, partnerId, byName, now],
  );
  return r.rows[0].id;
}

// Whether a Thunder team's Season is on at a League event's start (Earl, Dec 26: a March Shootout is for Spring teams,
// not Winter's). A Season runs from its start (none: always before) to its end (none: the day before the next Season
// with a start; none: open-ended). A team without a Season fits any event.
export const TEAM_FITS = (t: string, eventStart: string) => `(${t}.program_id is null or exists (
  select 1 from player_programs s where s.id = ${t}.program_id
     and coalesce(s.starts_on, '-infinity'::date) <= ${eventStart}
     and ${eventStart} <= coalesce(s.ends_on,
           (select min(n.starts_on) - 1 from player_programs n
             where n.org = s.org and n.kind = 'Season' and n.starts_on > coalesce(s.starts_on, '-infinity'::date)),
           'infinity'::date)))`;

// The Register tab: Scenic City's programs whose registration hasn't closed, with how many of Thunder's teams are in.
export async function thunderPrograms(
  deps: Deps,
  viewer: SessionUser,
): Promise<{ league: string; leagueName: string; programs: OrgProgram[] } | null> {
  if (!hasArea(viewer, "teams") || !(await hasFeature(deps.pool, LEAGUE, "programs"))) return null;
  const today = easternDate(deps.now());
  const r = await deps.pool.query<Omit<OrgProgram, "status" | "lastBatch">>(
    `select p.id::text, p.kind, p.name, p.starts_on::text as "startsOn", p.ends_on::text as "endsOn",
            p.reg_opens::text as "regOpens", p.reg_closes::text as "regCloses", p.fee_cents as "feeCents",
            count(r.team_id)::int as registered, (count(t.id) - count(r.team_id))::int as unregistered
     from scenic_programs p
     left join teams t on ${TEAM_FITS("t", "p.starts_on")}
     left join scenic_teams st on st.thunder_team_id = t.id
     left join scenic_registrations r on r.program_id = p.id and r.team_id = st.id
     where p.reg_closes >= $1::date
     group by p.id order by p.starts_on, lower(p.name)`,
    [today],
  );
  const last = await lastBatches(deps.pool, "thunder");
  return {
    league: await orgShort(deps.pool, LEAGUE),
    leagueName: await orgName(deps.pool, LEAGUE),
    programs: r.rows.map((p) => ({
      ...p,
      status: regOpen(today, p.regOpens, p.regCloses) as OrgProgram["status"],
      lastBatch: last.get(p.id) ?? null,
    })),
  };
}

// Register every Thunder team not in the program yet, each into its division (as ALL Season); skipped ones say why.
// `preview`: what it would do, nothing kept (the confirmation before Register all); otherwise one batch Undo can take out.
export async function registerAllThunderTeams(
  deps: Deps,
  viewer: SessionUser,
  programId: unknown,
  preview = false,
  only?: unknown, // the teams left checked in the confirmation
  pay?: BatchPay | null, // the League takes cards: one payment for all, registered once it's paid
  choices?: unknown, // what each registers for, when not ALL Season
): Promise<Result<BatchResult>> {
  if (!hasArea(viewer, "teams")) return { ok: false, message: "Only a Director of Programs can register teams." };
  if (!isId(programId)) return { ok: false, message: "Pick a program." };
  return previewTx(
    deps.pool,
    async (q) => {
      const status = await programRegStatus(q, programId, deps.now());
      if (!status) return { ok: false as const, message: "That program no longer exists." };
      if (status !== "open") return { ok: false as const, message: "Registration isn't open for this program." };
      const teams = await q.query<{ id: string; name: string }>(
        `select t.id::text, t.name from teams t
         where not exists (select 1 from scenic_teams st join scenic_registrations r on r.team_id = st.id
                           where st.thunder_team_id = t.id and r.program_id = $1)
           and ${TEAM_FITS("t", "(select starts_on from scenic_programs where id = $1)")}
         order by t.gender, t.grade_sort, t.name for update`,
        [programId],
      );
      const partnerId = await partnerFor(q, "thunder", by(viewer));
      const now = deps.now();
      const r = await registerBatch(
        q,
        { programId, org: "thunder", viewer, now, preview, only, pay, choices },
        teams.rows.map((t) => ({ id: t.id, name: t.name, teamId: () => thunderCopy(q, t.id, partnerId, by(viewer), now) })),
      );
      return { ok: true as const, ...r };
    },
    (r) => ({ ok: true as const, ...r }),
  );
}

// Thunder's checked teams into the person's cart (Pick teams → Add to cart; Earl, Dec 27): each one's League copy
// first (made if it isn't there), then into the cart like any team, with its pick. Those that can't are named with why.
export async function addThunderToCart(
  deps: Deps,
  viewer: SessionUser,
  programId: unknown,
  items: unknown,
): Promise<Result<{ added: number; refused: string[] }>> {
  if (!hasArea(viewer, "teams")) return { ok: false, message: "Only a Director of Programs can register teams." };
  if (!isId(programId)) return { ok: false, message: "Pick a program." };
  if (!Array.isArray(items) || !items.length || items.length > 200) return { ok: false, message: "Check at least one team." };
  let added = 0;
  const refused: string[] = [];
  for (const x of items as { id?: unknown; choice?: unknown }[]) {
    if (!isId(x?.id)) continue;
    const copy = await withTx(deps.pool, async (q) => {
      const t = await q.query<{ id: string; name: string }>(
        `select t.id::text, t.name from teams t
          where t.id = $2 and ${TEAM_FITS("t", "(select starts_on from scenic_programs where id = $1)")} for update`,
        [programId, x.id],
      );
      if (!t.rows[0]) return null;
      return { name: t.rows[0].name, teamId: await thunderCopy(q, t.rows[0].id, await partnerFor(q, "thunder", by(viewer)), by(viewer), deps.now()) };
    });
    if (!copy) {
      refused.push("A team isn't in a Season this event falls in.");
      continue;
    }
    const r = await addToCart(deps, viewer, programId, { teamId: copy.teamId }, x?.choice, true);
    if (r.ok) added++;
    else {
      const name = (await findTeam(deps.pool, { teamId: copy.teamId }))?.name ?? copy.name;
      refused.push(r.message.startsWith(name) ? r.message : `${name}: ${r.message}`);
    }
  }
  return added || !refused.length ? { ok: true, added, refused } : { ok: false, message: refused.join(" ") };
}

// Every Thunder team's copy named again (after Thunder's Default Alternate name changes).
export async function syncThunderCopyNames(q: Pick<PoolClient, "query">) {
  await q.query(`update scenic_teams st set name = ${COPY_NAME("t")} from teams t where st.thunder_team_id = t.id`);
}

// After a Thunder team's name, Alternate name, Head Coach, gender, grades or level changes: its copy in Scenic City follows.
export async function syncThunderCopy(q: Pick<PoolClient, "query">, teamId: string) {
  await q.query(
    `update scenic_teams st set name = ${COPY_NAME("t")},
            coach_id = (select s.coach_id from team_staff s where s.team_id = t.id and s.role = 'HeadCoach'),
            gender = t.gender, level = ${LEAGUE_LEVEL("t")}, grade = g.hi, grade_low = case when g.hi - g.lo > 1 then g.hi else g.lo end
     from teams t cross join lateral (select min(case x when 'K' then 0 else x::int end) as lo, max(case x when 'K' then 0 else x::int end) as hi from unnest(t.grades) x) g
     where st.thunder_team_id = t.id and t.id = $1`,
    [teamId],
  );
}
