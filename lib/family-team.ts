// A parent's team view (an organization with CourtPlayers; SPEC.md section 15): once they've logged in and their email is
// verified, their cell on a player's registration connects them to each team that player is on. For each: their player's number
// and size, what's coming (✓ / ✗ by them), the whole schedule, the staff, and the roster as first names, last initials and
// numbers. Never other families' contacts. Connected each time from the registrations, so a change there shows at once.
// Every Season (Earl, Dec 24): Winter's registrations and Spring's tryout sign-ups (season_players), each team with its
// Season's name, until that Season ends.
import { teamDoubles } from "./roster-conflicts";
import { ruleWhy } from "./roster-match";
import { upcomingForTeam, type TeamPractice } from "./practice/schedule";
import type { Deps } from "./auth/service";
import { rsvpsFor, type Rsvp } from "./event-attendance";
import { teamSoon } from "./public-league";
import { scheduledGames, type ScheduledGame } from "./scenic-games";
import { teamScrimmages, type TeamScrimmage } from "./scrimmages";
import { upcomingOwnPractices, type OwnPractice } from "./team-practices";
import { easternDate } from "./time";
import { AWAITING, EVER_ORDER, ON_ITS_WAY } from "./uniform-order";

export type FamilyTeam = {
  id: string;
  name: string;
  gender: string;
  level: string;
  season: string | null; // its Season's name (Earl, Dec 24: Winter and Spring side by side)
  kids: {
    player: string;
    firstName: string;
    name: string;
    grade: string;
    number: string | null;
    size: string | null;
    uniform: KidUniform;
    fees: { paid: string; owes: string } | null; // Winter 26/27's registration fees (Earl, Jan 1: a quiet line, paid in TeamSnap)
  }[]; // theirs on it
  staff: { role: string; name: string; cell: string }[];
  roster: { name: string; number: string | null }[]; // "Ava L."
  games: ScheduledGame[]; // published
  soon: string[];
  practices: TeamPractice[];
  own: OwnPractice[];
  scrims: TeamScrimmage[];
  rsvps: Record<string, Record<string, Rsvp>>;
  conflicts: { name: string; text: string }[]; // their player also on another roster in a League, against its rules (and why)
};
// Their player's uniform on the team (CourtUniforms step 3, Earl, Dec 24): their newest vendor order in any Season, whether
// the organization's New uniform design is newer, whether one is ordered at registration or already asked for (not sent
// yet), and the parent's own answer to "Needs a uniform?".
export type KidUniform = {
  lastOrder: { on: string; number: string | null; size: string | null } | null; // on: YYYY-MM-DD, Eastern
  newDesign: boolean;
  registered: boolean; // ordered at registration, not sent yet
  asked: boolean; // a new uniform is asked for (by a coach or a parent), not sent yet
  answer: "yes" | "no" | null;
  answerSize: string | null;
  awaiting: boolean; // their order is waiting for payment (CourtUniforms step 4): not ordered until paid
  coachAsked: string | null; // the coach who asked them to order one (until they answer)
  answerNumber: string | null;
  answerAlt: string | null;
  answeredBy: string | null;
  answeredAt: Date | null;
};
type D = Pick<Deps, "pool" | "now">;
const ROLE: Record<string, string> = { HeadCoach: "Head Coach", AsstCoach: "Asst Coach", Manager: "Team Manager", TeamParent: "Team Parent" };

// Null: they aren't a parent on any registration. `verified` false: their email isn't confirmed yet, so nothing is shown.
export async function familyTeams(deps: D, coachId: string): Promise<{ verified: boolean; teams: FamilyTeam[] } | null> {
  const r = await deps.pool.query<{ verified: boolean; parent: boolean }>(
    `select (u.active and u.email is not null and lower(trim(u.email)) = lower(trim(coalesce(u.verified_email, '')))) as verified,
            exists (select 1 from season_players g where u.cell in (g.parent1_cell, g.parent2_cell)) as parent
       from users u where u.coach_id = $1`,
    [coachId],
  );
  if (!r.rows[0]?.parent) return null;
  if (!r.rows[0].verified) return { verified: false, teams: [] };
  // Every Season's (Winter's registrations and Spring's tryout sign-ups), while its Season hasn't ended: earliest first.
  const kids = await deps.pool.query<{
    team: string;
    name: string;
    gender: string;
    level: string;
    season: string | null;
    player: string;
    first: string;
    last: string;
    grade: string;
    number: string | null;
    size: string | null;
    ever_on: string | null;
    ever_number: string | null;
    ever_size: string | null;
    new_design: boolean;
    registered: boolean;
    asked: boolean;
    answer: "yes" | "no" | null;
    answer_size: string | null;
    awaiting: boolean;
    coach_asked: string | null;
    answer_number: string | null;
    answer_alt: string | null;
    answered_by: string | null;
    answered_at: Date | null;
    fees_paid: string | null;
    fees_owes: string | null;
  }>(
    `select t.id::text as team, t.name, t.gender, coalesce(t.season_level, t.level) as level, pp.name as season, p.registrant_id as player,
            g.first_name as first, g.last_name as last, g.grade, un.number, un.size,
            to_char((eo.sent_at at time zone 'America/New_York')::date, 'YYYY-MM-DD') as ever_on, eo.number as ever_number, eo.size as ever_size,
            (us.design_date is not null and (eo.sent_at is null or (eo.sent_at at time zone 'America/New_York')::date < us.design_date)) as new_design,
            (coalesce(rg.uniform_needed, false) and eo.sent_at is null) as registered,
            ((un.needs_uniform_at is not null or un.reorder_at is not null)
              and (eo.sent_at is null or greatest(un.needs_uniform_at, un.reorder_at) > eo.sent_at)) as asked,
            un.parent_answer as answer, un.parent_size as answer_size, ${AWAITING("un", "eo")} as awaiting,
            case when un.ask_parent_at is not null and (un.parent_at is null or un.parent_at < un.ask_parent_at) and not coalesce(${ON_ITS_WAY("un", "eo")}, false)
                 then un.ask_parent_by end as coach_asked,
            un.parent_number as answer_number, un.parent_alt as answer_alt, un.parent_by as answered_by, un.parent_at as answered_at,
            case when rg.total_fees is not null and rg.fees_waived_by is null and g.program_id = t.program_id
                 then coalesce(rg.amount_paid, 0)::text end as fees_paid,
            case when rg.total_fees is not null and rg.fees_waived_by is null and g.program_id = t.program_id
                 then greatest(coalesce(rg.total_fees, 0) - coalesce(rg.amount_paid, 0), 0)::text end as fees_owes
       from users u join season_players g on u.cell in (g.parent1_cell, g.parent2_cell)
       join team_players p on p.registrant_id = g.registrant_id join teams t on t.id = p.team_id
       left join player_programs pp on pp.id = t.program_id
       left join team_uniforms un on un.team_id = p.team_id and un.registrant_id = p.registrant_id
       left join registrations rg on rg.registrant_id = p.registrant_id
       left join lateral (${EVER_ORDER}) eo on true
       left join uniform_settings us on us.org = 'thunder'
      where u.coach_id = $1 and (pp.ends_on is null or pp.ends_on >= $2::date)
      order by lower(p.first_name), coalesce(pp.starts_on, pp.reg_opens) nulls first, t.grade_sort, lower(t.name)`,
    [coachId, easternDate(deps.now())],
  );
  const ids = [...new Set(kids.rows.map((k) => k.team))];
  return {
    verified: true,
    teams: await Promise.all(
      ids.map(async (id) => {
        const mine = kids.rows.filter((k) => k.team === id);
        const theirs = mine.map((k) => ({
          player: k.player,
          firstName: k.first,
          name: `${k.first} ${k.last}`,
          grade: k.grade,
          number: k.number,
          size: k.size,
          // This team's Season's registration fees (Winter 26/27, kept in the app), unless waived.
          fees: k.fees_paid != null && k.fees_owes != null ? { paid: k.fees_paid, owes: k.fees_owes } : null,
          uniform: {
            lastOrder: k.ever_on ? { on: k.ever_on, number: k.ever_number, size: k.ever_size } : null,
            newDesign: k.new_design,
            registered: k.registered,
            asked: k.asked,
            answer: k.answer,
            answerSize: k.answer_size,
            awaiting: k.awaiting,
            coachAsked: k.coach_asked,
            answerNumber: k.answer_number,
            answerAlt: k.answer_alt,
            answeredBy: k.answered_by,
            answeredAt: k.answered_at,
          },
        }));
        const names = new Set(theirs.map((k) => k.name.trim().toLowerCase()));
        // Only their own players, and only ones against the rules (the other team isn't named when it's another organization's).
        const conflicts = (await teamDoubles(deps.pool, { thunderTeamId: id }, deps.now()))
          .filter((d) => !d.allowed && names.has(d.name.trim().toLowerCase()))
          .map((d) => ({ name: d.name, text: `${d.name} ${d.maybe ? "may also be" : "is also"} on ${d.other} in ${d.program}. ${ruleWhy(d.broken)}` }));
        return { id, name: mine[0].name, gender: mine[0].gender, level: mine[0].level, season: mine[0].season, kids: theirs, conflicts, ...(await teamDetails(deps, id, mine.map((k) => k.player))) };
      }),
    ),
  };
}

async function teamDetails(deps: D, id: string, players: string[]): Promise<Omit<FamilyTeam, "id" | "name" | "gender" | "level" | "season" | "kids" | "conflicts">> {
  const ref = { org: "thunder", teamId: id };
  const [staff, roster, league, practices, own, scrims] = await Promise.all([
    deps.pool.query<{ role: string; name: string; cell: string }>(
      `select s.role, u.first_name || ' ' || u.last_name as name, u.cell from team_staff s join users u on u.coach_id = s.coach_id where s.team_id = $1
        order by array_position(array['HeadCoach', 'AsstCoach', 'Manager', 'TeamParent'], s.role), lower(u.last_name)`,
      [id],
    ),
    deps.pool.query<{ first: string; last: string; number: string | null }>(
      `select p.first_name as first, p.last_name as last, u.number from team_players p
         left join team_uniforms u on u.team_id = p.team_id and u.registrant_id = p.registrant_id
        where p.team_id = $1 order by (case when u.number ~ '^[0-9]+$' then u.number::int end) nulls last, lower(p.first_name)`,
      [id],
    ),
    deps.pool.query<{ id: string }>("select id::text from scenic_teams where thunder_team_id = $1", [id]).then(async (x) => {
      const copy = x.rows[0]?.id;
      return copy ? { games: ((await scheduledGames(deps.pool, [copy]))[copy] ?? []).filter((g) => g.published), soon: await teamSoon(deps.pool, copy, deps.now()) } : { games: [], soon: [] };
    }),
    upcomingForTeam(deps as Deps, id, 60),
    upcomingOwnPractices(deps as Deps, ref, 60),
    teamScrimmages(deps as Deps, "thunder", [id]).then((x) => x[id] ?? []),
  ]);
  const rsvps = await rsvpsFor(
    deps.pool,
    ref,
    [
      ...practices.map((p) => ({ kind: "slot" as const, id: p.id })),
      ...own.map((p) => ({ kind: "own" as const, id: p.id })),
      ...league.games.map((g) => ({ kind: "game" as const, id: g.id })),
      ...scrims.map((x) => ({ kind: "scrimmage" as const, id: x.id })),
    ],
    players,
  );
  return {
    staff: staff.rows.map((s) => ({ ...s, role: ROLE[s.role] ?? s.role })),
    roster: roster.rows.map((p) => ({ name: `${p.first.trim()} ${p.last.trim().charAt(0).toUpperCase()}.`, number: p.number })),
    games: league.games,
    soon: league.soon,
    practices,
    own,
    scrims,
    rsvps,
  };
}
