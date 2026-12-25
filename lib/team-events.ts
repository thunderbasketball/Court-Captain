import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { hasFeature } from "./features";
import { orgHasArea } from "./org-admin";
import { withTx, type Queryable } from "./sql";
import { easternDate } from "./time";
import { GRADES, LEVELS, canPlay, creditsOf, type Level } from "./tournament-rules";

// CourtCredit, step 2 (Earl, Dec 25, 2026; 295_team_events.sql): a Spring team's 🏆 Spring Events. Its Head Coach selects
// events from the organization's approved tournaments that fit the team (its level or below, its gender at its grade),
// within its credits (its Season level's, or its own number a Director set); never two events on the same day (Friday in
// one and Saturday–Sunday in another is fine). A Director of Programs (or an Owner or Admin) can also select, go over the
// credits and one level up, and marks an event Registered once the team is entered; after that the Head Coach can't take it
// off. Each player's availability: their parents answer in 👪 My family (an email asks when an event is selected); the
// team's coaches can set it for them.

type Deps = { pool: Pool; now: () => Date; send?: (m: Mail) => Promise<void>; appUrl?: string };
type Viewer = Pick<SessionUser, "coachId" | "firstName" | "lastName" | "actingBy">;
type Q = Pick<Queryable, "query">;
export type R = { ok: true } | { ok: false; message: string };

export type EventCore = { id: string; name: string; startsOn: string; endsOn: string; location: string; level: Level; credits: number; link: string | null };
export type SelectedEvent = EventCore & {
  selectedBy: string;
  registered: { by: string; at: string } | null;
  players: { id: string; name: string; canGo: boolean | null; by: string | null }[];
};
export type EventOption = EventCore & { ok: boolean; why: string | null; note: string | null; others: string[] }; // others: the organization's other teams going
export type SpringEvents = {
  teamId: string;
  team: string;
  level: string | null;
  gender: string;
  grade: string | null;
  allowed: number | null; // null: no credits set
  basis: string | null; // how the number was found, e.g. "$3,500 paid ÷ $30 ÷ 10"
  ownCredits: boolean; // a Director set this team's own number
  used: number;
  may: "director" | "head" | "coach"; // director: everything; head: select and remove; coach: see and set availability
  selected: SelectedEvent[];
  options: EventOption[];
};

const who = (v: Viewer) => `${v.firstName} ${v.lastName}`.trim();
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const round2 = (n: number) => Math.round(n * 100) / 100;
const overlaps = (a: { startsOn: string; endsOn: string }, b: { startsOn: string; endsOn: string }) => a.startsOn <= b.endsOn && b.startsOn <= a.endsOn;
const topGrade = (g: string[]) => [...g].sort((a, b) => GRADES.indexOf(b as never) - GRADES.indexOf(a as never))[0] ?? null;

type Team = { id: string; name: string; program_id: string | null; level: string | null; gender: string; grades: string[]; own: string | null; level_credits: string | null;
  rate: string | null; from_dollars: boolean | null; paid_cents: string };
async function teamRow(q: Q, id: string, lock = false): Promise<Team | null> {
  return (
    (
      await q.query<Team>(
        `select t.id::text, t.name, t.program_id::text, t.season_level as level, t.gender, t.grades, t.credits::text as own,
                l.credits::text as level_credits, l.dollars_per_credit::text as rate, p.credits_from_dollars as from_dollars,
                (select coalesce(sum(pp.cents), 0) - coalesce(sum((select coalesce(sum(r.cents), 0) from player_refunds r where r.payment_id = pp.id)), 0)
                   from roster_offers o join player_payments pp on pp.offer_id = o.id
                  where o.team_id = t.id and pp.status = 'paid')::text as paid_cents
           from teams t left join program_fee_levels l on l.id = t.fee_level_id left join player_programs p on p.id = t.program_id
          where t.id = $1 ${lock ? "for update of t" : ""}`,
        [id],
      )
    ).rows[0] ?? null
  );
}

// A team's credits (Earl, Dec 25): its own number a Director set; else, with the Season's "credits from registration
// dollars" on, its players' paid registration dollars (less refunds) ÷ its level's dollars per credit ÷ 10; else its
// level's credits (the default until registrations are taken).
export const CREDIT_DIVISOR = 10;
export function creditsFor(team: Pick<Team, "own" | "level_credits" | "rate" | "from_dollars" | "paid_cents" | "level">): { allowed: number | null; basis: string | null } {
  const money = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  if (team.own !== null) return { allowed: Number(team.own), basis: "This team's own number" };
  if (team.from_dollars && team.rate !== null) {
    const dollars = Math.max(0, Number(team.paid_cents)) / 100;
    return { allowed: Math.floor((dollars / Number(team.rate) / CREDIT_DIVISOR) * 100) / 100, basis: `${money(dollars)} paid ÷ ${money(Number(team.rate))} ÷ ${CREDIT_DIVISOR}` };
  }
  if (team.level_credits !== null) return { allowed: Number(team.level_credits), basis: `${team.level ?? "Level"} default` };
  return { allowed: null, basis: null };
}

// What this person may do on the team: a Director of Programs (or Owner, Admin), its Head Coach, its other coaches, or nothing.
async function mayOn(q: Q, viewer: Pick<SessionUser, "coachId">, teamId: string): Promise<SpringEvents["may"] | null> {
  const [director, r] = await Promise.all([
    orgHasArea(q, viewer.coachId, "thunder", "teams"),
    q.query<{ role: string }>("select role from team_staff where team_id = $1 and coach_id = $2", [teamId, viewer.coachId]),
  ]);
  if (director) return "director";
  if (r.rows.some((x) => x.role === "HeadCoach")) return "head";
  return r.rows.length ? "coach" : null;
}

const CORE = `t.id::text, t.name, to_char(t.starts_on, 'YYYY-MM-DD') as "startsOn", to_char(t.ends_on, 'YYYY-MM-DD') as "endsOn",
              t.location, t.level, t.fee_cents, t.link, t.boys_grades, t.girls_grades`;
type CoreRow = { id: string; name: string; startsOn: string; endsOn: string; location: string; level: Level; fee_cents: number; link: string | null; boys_grades: string[]; girls_grades: string[] };
const core = (r: CoreRow): EventCore => ({ id: r.id, name: r.name, startsOn: r.startsOn, endsOn: r.endsOn, location: r.location, level: r.level, credits: creditsOf(r.fee_cents), link: r.link });

// The team's Spring Events card (its staff and Directors); null when they can't see it, or it isn't a Season team with CourtCredit.
export async function springEvents(deps: Pick<Deps, "pool" | "now">, viewer: Pick<SessionUser, "coachId">, teamId: string): Promise<SpringEvents | null> {
  if (!isId(teamId)) return null;
  // Read together (Earl, Dec 25: the list loaded slowly): each is a trip to the database.
  const today = easternDate(deps.now());
  const [on, team, may, sel, opts, roster, answers, going] = await Promise.all([
    hasFeature(deps.pool, "thunder", "credits"),
    teamRow(deps.pool, teamId),
    mayOn(deps.pool, viewer, teamId),
    deps.pool.query<CoreRow & { selected_by: string; registered_by: string | null; registered_at: Date | null }>(
      `select ${CORE}, e.selected_by, e.registered_by, e.registered_at from team_events e join tournaments t on t.id = e.tournament_id
        where e.team_id = $1 order by t.starts_on, t.ends_on, lower(t.name)`,
      [teamId],
    ),
    deps.pool.query<CoreRow>(
      `select ${CORE} from tournaments t
        where t.org = 'thunder' and t.status = 'approved' and t.ends_on >= $2::date
          and not exists (select 1 from team_events e where e.team_id = $1 and e.tournament_id = t.id)
        order by t.starts_on, t.ends_on, lower(t.name)`,
      [teamId, today],
    ),
    deps.pool.query<{ id: string; name: string }>(
      "select registrant_id as id, first_name || ' ' || last_name as name from team_players where team_id = $1 order by lower(first_name), lower(last_name)",
      [teamId],
    ),
    deps.pool.query<{ tournament_id: string; registrant_id: string; can_go: boolean; answered_by: string }>(
      "select tournament_id::text, registrant_id, can_go, answered_by from team_event_availability where team_id = $1",
      [teamId],
    ),
    // The organization's other teams already going to each event still to come (shown when confirming, as last year).
    deps.pool.query<{ tid: string; name: string }>(
      `select te.tournament_id::text as tid, t.name from team_events te join teams t on t.id = te.team_id join tournaments x on x.id = te.tournament_id
        where x.org = 'thunder' and x.ends_on >= $2::date and te.team_id <> $1 order by lower(t.name)`,
      [teamId, today],
    ),
  ]);
  if (!on || !team?.program_id || !may) return null;
  const selected: SelectedEvent[] = sel.rows.map((r) => ({
    ...core(r),
    selectedBy: r.selected_by,
    registered: r.registered_by && r.registered_at ? { by: r.registered_by, at: r.registered_at.toISOString() } : null,
    players: roster.rows.map((p) => {
      const a = answers.rows.find((x) => x.tournament_id === r.id && x.registrant_id === p.id);
      return { id: p.id, name: p.name, canGo: a ? a.can_go : null, by: a?.answered_by ?? null };
    }),
  }));
  const { allowed, basis } = creditsFor(team);
  const used = round2(selected.reduce((n, e) => n + e.credits, 0));
  const grade = topGrade(team.grades);
  const director = may === "director";
  const options: EventOption[] = [];
  for (const r of opts.rows) {
    const t = { level: r.level, boysGrades: r.boys_grades, girlsGrades: r.girls_grades };
    const fits = !!grade && canPlay({ level: team.level, gender: team.gender, grade }, t);
    const upOne =
      !fits && director && !!grade && team.level !== null && LEVELS.indexOf(r.level) === LEVELS.indexOf(team.level as Level) + 1 &&
      canPlay({ level: r.level, gender: team.gender, grade }, t);
    if (!fits && !upOne) continue; // not for this team
    const e = core(r);
    const clash = selected.find((s) => overlaps(s, e));
    const short = allowed === null ? "No credits are set for this team yet." : used + e.credits > allowed + 1e-9 ? `Needs ${e.credits} credits; ${round2(allowed - used)} left.` : null;
    const why = clash ? `Same day as ${clash.name}.` : !director ? short : null;
    options.push({ ...e, ok: !why, why, note: upOne ? "One level up (Directors)" : director && short ? `Over the credits: ${short}` : null, others: [] });
  }
  for (const o of options) o.others = going.rows.filter((g) => g.tid === o.id).map((g) => g.name);
  return { teamId, team: team.name, level: team.level, gender: team.gender, grade, allowed, basis, ownCredits: team.own !== null, used, may, selected, options };
}

// Select an event (Head Coach or Director): checked again inside a transaction, with the team locked.
export async function selectEvent(deps: Deps, viewer: Viewer, teamId: unknown, tournamentId: unknown): Promise<R> {
  if (viewer.actingBy) return { ok: false, message: "You're viewing as someone else." };
  if (!isId(teamId) || !isId(tournamentId)) return { ok: false, message: "That event isn't there anymore." };
  const may = await mayOn(deps.pool, viewer, teamId);
  if (may !== "director" && may !== "head") return { ok: false, message: "Only the team's Head Coach or a Director of Programs can select events." };
  const view = await springEvents(deps, viewer, teamId);
  if (!view) return { ok: false, message: "This team doesn't have Spring Events." };
  const picked: { message: string } | { opt: EventOption; team: string } = await withTx(deps.pool, async (q): Promise<{ message: string } | { opt: EventOption; team: string }> => {
    await teamRow(q, teamId, true); // one selection at a time per team
    const again = await springEvents({ pool: deps.pool, now: deps.now }, viewer, teamId);
    const opt = again?.options.find((o) => o.id === tournamentId);
    if (!opt) return { message: "That event isn't one this team can select now." };
    if (!opt.ok) return { message: opt.why ?? "That event can't be selected." };
    await q.query(
      "insert into team_events (team_id, tournament_id, selected_by, selected_by_id, selected_at) values ($1, $2, $3, $4, $5) on conflict do nothing",
      [teamId, tournamentId, who(viewer), viewer.coachId, deps.now()],
    );
    return { opt, team: again!.team };
  });
  if ("message" in picked) return { ok: false, message: picked.message as string };
  await tellFamilies(deps, teamId, picked.team, picked.opt);
  return { ok: true };
}

const day = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
export const eventDates = (e: { startsOn: string; endsOn: string }) =>
  e.startsOn === e.endsOn
    ? day(e.startsOn, { weekday: "short", month: "short", day: "numeric" })
    : `${day(e.startsOn, { month: "short", day: "numeric" })}–${e.startsOn.slice(0, 7) === e.endsOn.slice(0, 7) ? day(e.endsOn, { day: "numeric" }) : day(e.endsOn, { month: "short", day: "numeric" })}`;

// The team's families: one email each, asking whether their player can go.
async function tellFamilies(deps: Deps, teamId: string, team: string, e: EventCore) {
  if (!deps.send) return;
  const r = await deps.pool.query<{ email: string; kids: string }>(
    `select lower(x.email) as email, string_agg(distinct g.first_name, ' and ') as kids
       from team_players p join season_players g on g.registrant_id = p.registrant_id
       cross join lateral (values (g.parent1_email), (g.parent2_email)) as x(email)
      where p.team_id = $1 and x.email ~ '@' group by 1 order by 1`,
    [teamId],
  );
  const site = (deps.appUrl || "http://localhost:3000").replace(/\/+$/, "");
  for (const f of r.rows) {
    try {
      await deps.send({
        to: f.email,
        subject: `${team}: ${e.name}, ${eventDates(e)}`,
        text: [
          `${team} is going to ${e.name}: ${eventDates(e)} in ${e.location}.`,
          "",
          `Can ${f.kids} go? Tap Can go or Can't go in 👪 My family: ${site}/`,
          "",
          "Thunder Basketball",
        ].join("\n"),
      });
    } catch (err) {
      console.error("Spring Events email failed:", err);
    }
  }
}

// Take an event off: the Head Coach until it's Registered; a Director any time.
export async function removeEvent(deps: Deps, viewer: Viewer, teamId: unknown, tournamentId: unknown): Promise<R> {
  if (viewer.actingBy) return { ok: false, message: "You're viewing as someone else." };
  if (!isId(teamId) || !isId(tournamentId)) return { ok: false, message: "That event isn't there anymore." };
  const may = await mayOn(deps.pool, viewer, teamId);
  if (may !== "director" && may !== "head") return { ok: false, message: "Only the team's Head Coach or a Director of Programs can take events off." };
  const r = await deps.pool.query("delete from team_events where team_id = $1 and tournament_id = $2 and ($3 or registered_at is null)", [
    teamId,
    tournamentId,
    may === "director",
  ]);
  if (r.rowCount) return { ok: true };
  const reg = await deps.pool.query("select 1 from team_events where team_id = $1 and tournament_id = $2", [teamId, tournamentId]);
  return { ok: false, message: reg.rowCount ? "The team is already registered for it. Ask a Director of Programs to take it off." : "That event isn't selected anymore." };
}

// Registered (or not): Directors only.
export async function setRegistered(deps: Deps, viewer: Viewer, teamId: unknown, tournamentId: unknown, on: boolean): Promise<R> {
  if (viewer.actingBy) return { ok: false, message: "You're viewing as someone else." };
  if (!isId(teamId) || !isId(tournamentId)) return { ok: false, message: "That event isn't there anymore." };
  if ((await mayOn(deps.pool, viewer, teamId)) !== "director") return { ok: false, message: "Only a Director of Programs marks an event Registered." };
  const r = await deps.pool.query("update team_events set registered_by = $3, registered_at = $4 where team_id = $1 and tournament_id = $2", [
    teamId,
    tournamentId,
    on ? who(viewer) : null,
    on ? deps.now() : null,
  ]);
  return r.rowCount ? { ok: true } : { ok: false, message: "That event isn't selected anymore." };
}

// A player's availability: their parent, the team's coaches, or a Director. null clears it.
export async function setAvailability(deps: Deps, viewer: Viewer, teamId: unknown, tournamentId: unknown, playerId: unknown, canGo: boolean | null): Promise<R> {
  if (viewer.actingBy) return { ok: false, message: "You're viewing as someone else." };
  if (!isId(teamId) || !isId(tournamentId) || typeof playerId !== "string" || playerId.length > 80) return { ok: false, message: "That event isn't there anymore." };
  const onTeam = await deps.pool.query("select 1 from team_players where team_id = $1 and registrant_id = $2", [teamId, playerId]);
  if (!onTeam.rowCount) return { ok: false, message: "That player isn't on the team." };
  const staff = !!(await mayOn(deps.pool, viewer, teamId));
  const parent =
    !staff &&
    !!(
      await deps.pool.query(
        `select 1 from users u join season_players g on u.cell in (g.parent1_cell, g.parent2_cell)
          where u.coach_id = $1 and g.registrant_id = $2`,
        [viewer.coachId, playerId],
      )
    ).rowCount;
  if (!staff && !parent) return { ok: false, message: "Only the player's parents or coaches can answer." };
  const picked = await deps.pool.query("select 1 from team_events where team_id = $1 and tournament_id = $2", [teamId, tournamentId]);
  if (!picked.rowCount) return { ok: false, message: "That event isn't selected anymore." };
  if (canGo === null) {
    await deps.pool.query("delete from team_event_availability where team_id = $1 and tournament_id = $2 and registrant_id = $3", [teamId, tournamentId, playerId]);
    return { ok: true };
  }
  await deps.pool.query(
    `insert into team_event_availability (team_id, tournament_id, registrant_id, can_go, answered_by, answered_at) values ($1, $2, $3, $4, $5, $6)
     on conflict (team_id, tournament_id, registrant_id) do update set can_go = excluded.can_go, answered_by = excluded.answered_by, answered_at = excluded.answered_at`,
    [teamId, tournamentId, playerId, canGo, who(viewer), deps.now()],
  );
  return { ok: true };
}

// A team's own credits (a Director): a number, or null to use its Season level's again.
export async function setTeamCredits(deps: Deps, viewer: Viewer, teamId: unknown, credits: unknown): Promise<R> {
  if (viewer.actingBy) return { ok: false, message: "You're viewing as someone else." };
  if (!isId(teamId)) return { ok: false, message: "That team isn't there anymore." };
  if ((await mayOn(deps.pool, viewer, teamId)) !== "director") return { ok: false, message: "Only a Director of Programs changes a team's credits." };
  const raw = credits === null || credits === undefined ? "" : String(credits).trim();
  if (raw && (!/^\d{1,5}(\.\d{1,2})?$/.test(raw) || Number(raw) > 10000)) return { ok: false, message: "Credits is a number, like 15 or 7.5." };
  await deps.pool.query("update teams set credits = $2, credits_by = $3, credits_at = $4 where id = $1", [teamId, raw ? Number(raw) : null, who(viewer), deps.now()]);
  return { ok: true };
}

// A family's view (👪 My family): each of their players' teams' selected events, with that player's answer.
export type FamilyEvent = EventCore & { registered: boolean; kids: { id: string; name: string; canGo: boolean | null }[] };
export async function familyEvents(q: Q, teamId: string, kids: { player: string; firstName: string }[]): Promise<FamilyEvent[]> {
  if (!(await hasFeature(q, "thunder", "credits"))) return [];
  const [sel, answers] = await Promise.all([
    q.query<CoreRow & { registered: boolean }>(
      `select ${CORE}, e.registered_at is not null as registered from team_events e join tournaments t on t.id = e.tournament_id
        where e.team_id = $1 order by t.starts_on, t.ends_on, lower(t.name)`,
      [teamId],
    ),
    q.query<{ tournament_id: string; registrant_id: string; can_go: boolean }>(
      "select tournament_id::text, registrant_id, can_go from team_event_availability where team_id = $1 and registrant_id = any($2::text[])",
      [teamId, kids.map((k) => k.player)],
    ),
  ]);
  return sel.rows.map((r) => ({
    ...core(r),
    registered: r.registered,
    kids: kids.map((k) => ({ id: k.player, name: k.firstName, canGo: answers.rows.find((a) => a.tournament_id === r.id && a.registrant_id === k.player)?.can_go ?? null })),
  }));
}
