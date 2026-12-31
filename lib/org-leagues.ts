// An organization's teams in a league's programs (SPEC.md section 14). No approval needed: the organization's Admins and
// Directors of Programs (with Team Management) register its teams into the league's open programs, one at a time or all
// unregistered ones at once. Each team gets a copy in Scenic City (under the organization's partner record, made on its
// first registration; read-only there), placed in the smallest pool of its matching grade group, like any Scenic City
// team. Programs are Scenic City's (the only league so far).
import { pickDiscount } from "./discount-rules";
import { discountRules, saveDiscount, storedDiscount } from "./registration-discounts";
import { noteWho } from "./league-activity";
import { dropEmptyGames } from "./sit-out-games";
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { hasFeature } from "./features";
import { orgName, orgShort } from "./org-registry";
import { lastBatches, type LastBatch } from "./register-batches";
import { teamsManagerOf } from "./org-teams";
import { leagueNameSql } from "./solo-names";
import type { OrgSlug } from "./orgs";
import {
  leagueEntry,
  previewTx,
  programRegStatus,
  recOpenSql,
  registerBatch,
  saveChoice,
  type BatchPay,
  type BatchResult,
  type Entry,
  type ProgramOption,
  type RegStatus,
} from "./scenic-programs";
import { gradeLabel, gradeRange } from "./scenic-teams";
import { SEASON_AT, TEAM_FITS } from "./season-fit";
import { withTx, type Queryable } from "./sql";
import { easternDate } from "./time";
import { isScheduled, SCHEDULED_REFUSAL } from "./team-guards";

type Deps = { pool: Pool; now: () => Date };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };

const LEAGUE = "scenic-city";
const by = (v: SessionUser) => `${v.firstName} ${v.lastName}`;
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const regOpen = (today: string, opens: string, closes: string): RegStatus =>
  today < opens ? "upcoming" : today > closes ? "closed" : "open";

// The organization's partner record in Scenic City (made the first time it registers a team; it registers teams).
export async function partnerFor(q: Pick<Queryable, "query">, org: OrgSlug, byName: string): Promise<string> {
  const name = await orgName(q, org);
  const found = await q.query<{ id: string }>(
    `select id::text from partners where org_slug = $1
     union all select id::text from partners where org_slug is null and lower(name) = lower($2)
     limit 1`,
    [org, name],
  );
  if (found.rows[0]) {
    await q.query("update partners set org_slug = $2, registers_teams = true, approved = true where id = $1", [
      found.rows[0].id,
      org,
    ]);
    return found.rows[0].id;
  }
  const ins = await q.query<{ id: string }>(
    `insert into partners (name, kind, hosts_games, registers_teams, approved, created_by, org_slug)
     values ($1, 'Organization', false, true, true, $2, $3) returning id::text`,
    [name, byName, org],
  );
  return ins.rows[0].id;
}

// The team's copy in Scenic City (its name, as in its organization), made or brought up to date (its Head Coach, or none yet: added later, copied then).
// Two Seasons' teams with the same name (Winter's and Spring's "4B Hixson Smith"; Dec 31, as Thunder's): the newer one's
// League copy also says its Season's first word, "4B Hixson Smith (Spring)", since League names are one per club.
const SEASON_SUFFIX = (t: string) =>
  `coalesce((select ' (' || split_part(sp.name, ' ', 1) || ')' from player_programs sp
     where sp.id = ${t}.season_id and exists (select 1 from org_teams o where o.org = ${t}.org and o.id < ${t}.id
       and o.season_id is distinct from ${t}.season_id and lower(o.name) = lower(${t}.name))), '')`;

export async function copyOf(q: Pick<Queryable, "query">, orgTeamId: string, partnerId: string, byName: string, now: Date) {
  const r = await q.query<{ id: string }>(
    `insert into scenic_teams (name, gender, grade_low, grade, level, partner_id, coach_id, created_by, created_at, updated_by, updated_at, org_team_id)
     select ${leagueNameSql("org", "t.name")} || ${SEASON_SUFFIX("t")}, t.gender, t.grade_low, t.grade, t.level, $2, c.coach_id, $3, $4, $3, $4, t.id
     from org_teams t join organizations org on org.slug = t.org left join org_team_coaches c on c.team_id = t.id and c.role = 'HeadCoach' where t.id = $1
     on conflict (org_team_id) do update set name = excluded.name, gender = excluded.gender, grade_low = excluded.grade_low,
       grade = excluded.grade, level = excluded.level, partner_id = excluded.partner_id, coach_id = excluded.coach_id
     returning id::text`,
    [orgTeamId, partnerId, byName, now],
  );
  return r.rows[0].id;
}

// ---- The organization's Teams page: the league's programs, and how many of its teams are in each ----

export type OrgProgram = {
  id: string;
  kind: string;
  name: string;
  startsOn: string;
  endsOn: string;
  regOpens: string;
  regCloses: string;
  feeCents: number | null;
  status: RegStatus;
  registered: number; // of this organization's teams
  unregistered: number; // its teams not in it yet (in the event's Season)
  season: string | null; // the Season the event's start falls in (Earl, Dec 31: events grouped by Season)
  seasonId: string | null; // its id (Create teams for that Season)
  lastBatch: LastBatch | null; // its latest Register all into the program (Undo)
};

export async function orgPrograms(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
): Promise<{ league: string; leagueName: string; programs: OrgProgram[] } | null> {
  const o = await teamsManagerOf(deps.pool, viewer, org);
  if (!o || !(await hasFeature(deps.pool, LEAGUE, "programs"))) return null;
  const today = easternDate(deps.now());
  const r = await deps.pool.query<Omit<OrgProgram, "status" | "lastBatch">>(
    `select p.id::text, p.kind, p.name, p.starts_on::text as "startsOn", p.ends_on::text as "endsOn",
            p.reg_opens::text as "regOpens", p.reg_closes::text as "regCloses", p.fee_cents as "feeCents",
            count(r.team_id)::int as registered, (count(t.id) - count(r.team_id))::int as unregistered,
            ${SEASON_AT("p.starts_on")} as season, season_at(p.starts_on)::text as "seasonId"
     from scenic_programs p
     left join org_teams t on t.org = $1 and t.archived_at is null and ${TEAM_FITS("t", "p.starts_on", "season_id")}
     left join scenic_teams st on st.org_team_id = t.id
     left join scenic_registrations r on r.program_id = p.id and r.team_id = st.id
     where p.reg_closes >= $2::date
     group by p.id order by p.starts_on, lower(p.name)`,
    [o, today],
  );
  const last = await lastBatches(deps.pool, o);
  return {
    league: await orgShort(deps.pool, LEAGUE),
    leagueName: await orgName(deps.pool, LEAGUE),
    programs: r.rows.map((p) => ({
      ...p,
      status: regOpen(today, p.regOpens, p.regCloses),
      lastBatch: last.get(p.id) ?? null,
    })),
  };
}

// ---- A team's programs ----

export type TeamProgram = {
  id: string;
  kind: string;
  name: string;
  startsOn: string;
  endsOn: string;
  regCloses: string;
  feeCents: number | null;
  discount: { percent: number; label: string } | null; // its registration discount (prices shown after it)
  status: RegStatus;
  fits: boolean; // has a grade group for this team's gender, grade and level (and REC is open to it)
  recClosed: boolean; // REC here is limited to organizations Scenic City picked, not this one
  // `removedBy`: taken out of the whole program; `off`: Game Days (YYYY-MM-DD) or "brackets" it was taken out of → by whom.
  // `teamOff`: the ones the team withdrew from itself (it can re-enter them).
  registered: {
    where: string;
    by: string;
    paid: boolean;
    removedBy: string | null;
    off: Record<string, string>;
    teamOff: string[];
  } | null;
  // A League: its options and Game Days, and what this team registered for.
  options: ProgramOption[];
  gameDates: string[];
  entry: Entry | null;
};

// Who may register a team, or add to its registration: the organization's Admins and Directors of Programs (any of its
// teams, first registration too), or the team's own Head or Assistant Coach or Manager (adding dates or a 2nd Game to a
// registration it already has; a COMP team only: a REC team's dates are its directors'). Read from the roles each time;
// null for anyone else.
export async function teamRegistrar(
  q: Pick<Queryable, "query">,
  viewer: SessionUser,
  org: unknown,
  orgTeamId: unknown,
): Promise<{ org: OrgSlug; manager: boolean } | null> {
  const manager = await teamsManagerOf(q, viewer, org);
  if (manager) return { org: manager, manager: true };
  if (typeof org !== "string" || !isId(orgTeamId)) return null;
  if (await hasFeature(q, org, "player-registration")) return null; // CourtPlayers: registrations are its Directors'
  const r = await q.query<{ org: string }>(
    `select t.org from org_teams t join org_team_coaches c on c.team_id = t.id
      where t.id = $1 and t.org = $2 and t.archived_at is null and c.coach_id = $3 and c.role in ('HeadCoach', 'AsstCoach', 'Manager')
        and t.level <> 'REC'`, // a REC team's dates are added by its directors only
    [orgTeamId, org, viewer.coachId],
  );
  return r.rows[0] ? { org: r.rows[0].org as OrgSlug, manager: false } : null;
}

// A coach adds only to a registration the team already has (the first one is the Directors').
async function alreadyIn(q: Pick<Queryable, "query">, orgTeamId: string, programId: string): Promise<boolean> {
  const r = await q.query(
    `select 1 from scenic_teams st join scenic_registrations r on r.team_id = st.id
      where st.org_team_id = $1 and r.program_id = $2 and r.removed_at is null`,
    [orgTeamId, programId],
  );
  return !!r.rowCount;
}

// For the team's page: the league's programs this team can register for (registration open, upcoming) or is in.
// Coaches see it; managers register.
export async function teamPrograms(
  deps: Deps,
  viewer: SessionUser,
  org: OrgSlug,
  orgTeamId: string,
): Promise<{ league: string; canRegister: boolean; canAddDates: boolean; programs: TeamProgram[] } | null> {
  if (!(await hasFeature(deps.pool, LEAGUE, "programs"))) return null;
  const [registrar, league] = await Promise.all([teamRegistrar(deps.pool, viewer, org, orgTeamId), orgShort(deps.pool, LEAGUE)]);
  const manager = registrar?.manager;
  const r = await deps.pool.query<{
    id: string;
    kind: string;
    name: string;
    startsOn: string;
    endsOn: string;
    regOpens: string;
    regCloses: string;
    feeCents: number | null;
    fits: boolean;
    recClosed: boolean;
    pool: string | null;
    gender: string | null;
    low: number | null;
    high: number | null;
    grade: number | null;
    level: string | null;
    regBy: string | null;
    paid: boolean | null;
    removedBy: string | null;
    off: Record<string, string>;
    teamOff: string[];
  }>(
    `select p.id::text, p.kind, p.name, p.starts_on::text as "startsOn", p.ends_on::text as "endsOn",
            p.reg_opens::text as "regOpens", p.reg_closes::text as "regCloses", p.fee_cents as "feeCents",
            exists (select 1 from scenic_divisions d join scenic_grade_groups g on g.division_id = d.id
                    where d.program_id = p.id and (d.gender = t.gender or d.gender = 'Coed') and g.grade = t.grade and g.level = t.level) as fits,
            not ${recOpenSql("p.id", "t.level", "(select pa.id from partners pa where pa.org_slug = t.org)")} as "recClosed",
            o.name as pool, d.gender, d.grade_low as low, d.grade_high as high, g.grade, g.level,
            r.registered_by as "regBy", r.paid, r.removed_by as "removedBy",
            coalesce((select json_object_agg(x.off, x.set_by) from scenic_team_off x
                      where x.program_id = r.program_id and x.team_id = r.team_id), '{}') as off,
            array(select x.off from scenic_team_off x
                  where x.program_id = r.program_id and x.team_id = r.team_id and x.by_team) as "teamOff"
     from org_teams t
     cross join scenic_programs p
     left join scenic_teams st on st.org_team_id = t.id
     left join scenic_registrations r on r.program_id = p.id and r.team_id = st.id
     left join scenic_pools o on o.id = r.pool_id
     left join scenic_grade_groups g on g.id = o.group_id
     left join scenic_divisions d on d.id = g.division_id
     where t.id = $1 and t.org = $2
       and (r.team_id is not null or (p.reg_closes >= $3::date and ${TEAM_FITS("t", "p.starts_on", "season_id")}))
     order by p.starts_on, lower(p.name)`,
    [orgTeamId, org, easternDate(deps.now())],
  );
  const today = easternDate(deps.now());
  const copy = (await deps.pool.query<{ id: string }>("select id::text from scenic_teams where org_team_id = $1", [orgTeamId]))
    .rows[0]?.id;
  const level = (await deps.pool.query<{ level: string }>("select level from org_teams where id = $1", [orgTeamId])).rows[0]?.level;
  const terms = new Map(
    await Promise.all(
      r.rows.map(async (p) => [p.id, p.kind === "League" ? await leagueEntry(deps.pool, p.id, copy ?? null, org, level) : null] as const),
    ),
  );
  // Registration discounts: a new registration on its own gets the organization's Discount Group; a registered team keeps
  // what it got (lib/registration-discounts).
  const group = pickDiscount(await discountRules(deps.pool, org), 1);
  const kept = new Map(
    await Promise.all(r.rows.filter((p) => p.pool && copy).map(async (p) => [p.id, await storedDiscount(deps.pool, p.id, copy!)] as const)),
  );
  return {
    league,
    canRegister: !!manager,
    canAddDates: !!registrar, // its coaches too: Add dates (and a 2nd Game) once it's registered
    programs: r.rows.map((p) => ({
      options: terms.get(p.id)?.options ?? [],
      gameDates: terms.get(p.id)?.gameDates ?? [],
      entry: terms.get(p.id)?.entry ?? null,
      id: p.id,
      kind: p.kind,
      name: p.name,
      startsOn: p.startsOn,
      endsOn: p.endsOn,
      regCloses: p.regCloses,
      feeCents: p.feeCents,
      discount: p.pool ? (kept.get(p.id) ?? null) : group,
      status: regOpen(today, p.regOpens, p.regCloses),
      fits: p.fits && !p.recClosed,
      recClosed: p.recClosed,
      registered: p.pool
        ? {
            where: `${p.gender} ${gradeRange(p.low!, p.high!)} · ${gradeLabel(p.grade!, p.grade!)} ${p.level} · ${p.pool}`,
            by: p.regBy!,
            paid: !!p.paid,
            removedBy: p.removedBy,
            off: p.off,
            teamOff: p.teamOff ?? [],
          }
        : null,
    })),
  };
}

// Register the team into a program while its registration is open (its coach can come later).
export async function registerOrgTeam(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  orgTeamId: unknown,
  programId: unknown,
  choice?: unknown, // a League: what it registers for (adds to an earlier registration)
): Promise<Result<{ division: string | null; entry: Entry | null }>> {
  if (!isId(orgTeamId) || !isId(programId)) return { ok: false, message: "Pick a team and a program." };
  const who = await teamRegistrar(deps.pool, viewer, org, orgTeamId);
  if (!who) return { ok: false, message: "Only an Admin, a Director of Programs or the team's coach can register teams." };
  const o = who.org;
  return withTx(deps.pool, async (q) => {
    if (!who.manager && !(await alreadyIn(q, orgTeamId, programId)))
      return { ok: false as const, message: "Your Director registers the team first; then you can add dates." };
    const status = await programRegStatus(q, programId, deps.now());
    if (!status) return { ok: false as const, message: "That program no longer exists." };
    if (status !== "open") return { ok: false as const, message: "Registration isn't open for this program." };
    const t = await q.query("select 1 from org_teams where id = $1 and org = $2 and archived_at is null for update", [
      orgTeamId,
      o,
    ]);
    if (!t.rowCount) return { ok: false as const, message: "That team no longer exists (or is archived)." };
    const fitsSeason = await q.query(
      `select 1 from org_teams t where t.id = $1 and ${TEAM_FITS("t", "(select starts_on from scenic_programs where id = $2)", "season_id")}`,
      [orgTeamId, programId],
    );
    if (!fitsSeason.rowCount && !(await alreadyIn(q, orgTeamId, programId)))
      return { ok: false as const, message: "This team's Season isn't the one this event falls in. Register its team for that Season." };
    const copy = await copyOf(q, orgTeamId, await partnerFor(q, o, by(viewer)), by(viewer), deps.now());
    const fresh = !(await q.query("select 1 from scenic_registrations where program_id = $1 and team_id = $2", [programId, copy])).rowCount;
    const placed = await saveChoice(q, programId, copy, choice, by(viewer), deps.now());
    if ("error" in placed) return { ok: false as const, message: placed.error };
    // A new registration on its own (Pay later): its organization's Discount Group stays with it (its invoice uses it).
    if (fresh) await saveDiscount(q, programId, [copy], pickDiscount(await discountRules(q, o), 1));
    return { ok: true as const, ...placed };
  });
}

// Register every team of the organization not in the program yet, each into its matching division (smallest pool).
// Teams with no division for their gender, grade and level are skipped and say why. A team needs no coach yet.
// `preview`: what it would do, nothing kept (the confirmation before Register all); otherwise one batch Undo can take out.
export async function registerAllOrgTeams(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  programId: unknown,
  preview = false,
  only?: unknown, // the teams left checked in the confirmation
  pay?: BatchPay | null, // the League takes cards: one payment for all, registered once it's paid
  choices?: unknown, // what each registers for, when not ALL Season
): Promise<Result<BatchResult>> {
  if (!isId(programId)) return { ok: false, message: "Pick a program." };
  const o = await teamsManagerOf(deps.pool, viewer, org);
  if (!o) return { ok: false, message: "Only an Admin or Director of Programs can register teams." };
  return previewTx(
    deps.pool,
    async (q) => {
      const status = await programRegStatus(q, programId, deps.now());
      if (!status) return { ok: false as const, message: "That program no longer exists." };
      if (status !== "open") return { ok: false as const, message: "Registration isn't open for this program." };
      const teams = await q.query<{ id: string; name: string }>(
        `select t.id::text, t.name from org_teams t
         where t.org = $1 and t.archived_at is null
           and ${TEAM_FITS("t", "(select starts_on from scenic_programs where id = $2)", "season_id")}
           and not exists (select 1 from scenic_teams st join scenic_registrations r on r.team_id = st.id
                                          where st.org_team_id = t.id and r.program_id = $2)
         order by t.gender, t.grade, lower(t.name) for update`,
        [o, programId],
      );
      const partnerId = await partnerFor(q, o, by(viewer));
      const now = deps.now();
      const r = await registerBatch(
        q,
        { programId, org: o, viewer, now, preview, only, pay, choices },
        teams.rows.map((t) => ({ id: t.id, name: t.name, teamId: () => copyOf(q, t.id, partnerId, by(viewer), now) })),
      );
      return { ok: true as const, ...r };
    },
    (r) => ({ ok: true as const, ...r }),
  );
}

// The team withdraws from one of its upcoming dates (or the Brackets), or re-enters one it withdrew from (`out` false).
// Its registration and fee stay. A date Scenic City took it out of is restored only by Scenic City.
export async function setOrgTeamDayOff(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  orgTeamId: unknown,
  programId: unknown,
  what: unknown,
  out: boolean,
): Promise<Result> {
  if (!isId(orgTeamId) || !isId(programId)) return { ok: false, message: "Pick a team and a program." };
  const isDay = typeof what === "string" && /^\d{4}-\d{2}-\d{2}$/.test(what);
  if (what !== "brackets" && !isDay) return { ok: false, message: "Pick a date." };
  const o = await teamsManagerOf(deps.pool, viewer, org);
  if (!o) return { ok: false, message: "Only an Admin or Director of Programs can change this." };
  return withTx(deps.pool, async (q) => {
    const st = await q.query<{ id: string }>(
      `select st.id::text from scenic_teams st join org_teams t on t.id = st.org_team_id
       join scenic_registrations r on r.team_id = st.id and r.program_id = $3
       where t.id = $1 and t.org = $2 for update of r`,
      [orgTeamId, o, programId],
    );
    const teamId = st.rows[0]?.id;
    if (!teamId) return { ok: false as const, message: "That team isn't registered." };
    const { entry } = await leagueEntry(q, programId, teamId);
    if (isDay) {
      if (!entry?.perDate[what as string]) return { ok: false as const, message: "The team isn't registered for that date." };
      if ((what as string) < easternDate(deps.now())) return { ok: false as const, message: "That date has passed." };
    } else if (!entry?.bracket) return { ok: false as const, message: "The team isn't in the Brackets." };
    const now = await q.query<{ by_team: boolean }>(
      "select by_team from scenic_team_off where program_id = $1 and team_id = $2 and off = $3",
      [programId, teamId, what],
    );
    if (out) {
      if (now.rowCount) return { ok: true as const };
      await q.query(
        `insert into scenic_team_off (program_id, team_id, off, set_by, set_at, by_team) values ($1, $2, $3, $4, $5, true)`,
        [programId, teamId, what, by(viewer), deps.now()],
      );
      await dropEmptyGames(q, programId as string, teamId as string, what as string); // its game against TBD comes off
      return { ok: true as const };
    }
    if (now.rows[0] && !now.rows[0].by_team)
      return {
        ok: false as const,
        message: `${await orgShort(q, LEAGUE)} took the team out of that date. Ask a ${await orgShort(q, LEAGUE)} Scheduler.`,
      };
    await noteWho(q, viewer); // who did it, for the League activity log
    await q.query("delete from scenic_team_off where program_id = $1 and team_id = $2 and off = $3", [programId, teamId, what]);
    return { ok: true as const };
  });
}

// Take the team out while registration is open (after that, the league's Directors of Events can).
export async function withdrawOrgTeam(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  orgTeamId: unknown,
  programId: unknown,
): Promise<Result> {
  if (!isId(orgTeamId) || !isId(programId)) return { ok: false, message: "Pick a team and a program." };
  const o = await teamsManagerOf(deps.pool, viewer, org);
  if (!o) return { ok: false, message: "Only an Admin or Director of Programs can withdraw teams." };
  return withTx(deps.pool, async (q) => {
    const status = await programRegStatus(q, programId, deps.now());
    if (!status) return { ok: false as const, message: "That program no longer exists." };
    if (status !== "open")
      return { ok: false as const, message: `Registration is closed. Ask a ${await orgShort(q, LEAGUE)} Director of Events.` };
    const reg = await q.query<{ team_id: string }>(
      `select r.team_id::text from scenic_registrations r join scenic_teams st on st.id = r.team_id
         join org_teams t on t.id = st.org_team_id
        where r.program_id = $1 and t.id = $2 and t.org = $3 for update of r`,
      [programId, orgTeamId, o],
    );
    if (!reg.rowCount) return { ok: false as const, message: "That team isn't registered." };
    // On the schedule: it requests removal instead (the Scheduler puts TBD in its games).
    if (await isScheduled(q, programId, reg.rows[0].team_id)) return { ok: false as const, message: SCHEDULED_REFUSAL };
    await noteWho(q, viewer); // who did it, for the League activity log
    await q.query("delete from scenic_registrations where program_id = $1 and team_id = $2", [programId, reg.rows[0].team_id]);
    return { ok: true as const };
  });
}
