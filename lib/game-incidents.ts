// Technical fouls and ejections (SPEC.md section 13; Earl, Dec 6): noted, if any, with a League game's score by those
// who score it (lib/scores scorableGame: the gym's or the League's Scorers, Owners and Admins, a Center's), or by the
// game's officials from their games. Each one: the team, Technical or Ejection, who (a player or coach picked from the
// team's roster or staff, or the bench or a fan), a short note, and who noted it. The other side confirms or rejects it
// (asked in a pop-up; the same one reported by both sides is confirmed); a rejected one goes to the League and the
// officials group's Schedulers, who settle it: it stands, or it's removed (then it counts for nothing). A person's ejections in the League are counted (by Game Day, then start, then entry)
// for the League's rules: the 1st is a 1-game suspension (they may attend: a coach sits in the stands, a player on the
// bench not dressed out); the 2nd and later, the League's next 3 Game Days out of the gym (a coach: all their teams). Shown on the Scores card, the Game Day Report
// and to the teams' organizations.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { COACHES_SQL } from "./coach-checkin";
import { keptRoster, leagueRoster } from "./league-roster";
import { scorableGame } from "./scores";
import { withTx, type Queryable } from "./sql";
import { orgHasArea } from "./org-admin";
import { schedulesOfficials } from "./officials";
import { isOrgSlug } from "./orgs";

type Q = Pick<Queryable, "query">;
type Deps = { pool: Pool; now: () => Date };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);

export type IncidentKind = "technical" | "ejection";
export type IncidentWho = "player" | "coach" | "bench" | "fan";
export const NOTE_MAX = 200;
export type Incident = {
  id: string;
  matchupId: string;
  side: "home" | "away";
  team: string;
  kind: IncidentKind;
  who: IncidentWho;
  name: string | null; // the person (a player "#12 Jo Doe", a coach), or what was typed for the bench or a fan
  note: string | null;
  nth: number | null; // an ejection of a player or coach: their 1st, 2nd… in this League
  penalty: string | null; // what the League's rules say for it
  notedBy: string;
  source: Side; // who reported it: a Scorer or an official
  status: string; // where it stands: "Waiting for the officials to confirm", "Confirmed by Al X", "Rejected by Al X: …"
  waiting: boolean; // not yet confirmed or rejected
  disputed: boolean; // rejected and not settled yet
};
export type Side = "scorer" | "official";
const OTHER: Record<Side, string> = { scorer: "the officials", official: "the Scorer" };

const ordinalN = (n: number) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);
// Pure: the League's rule for a person's nth ejection.
export function penaltyFor(nth: number, who: IncidentWho): string {
  if (nth === 1)
    return `1st ejection: 1-game suspension (the team's next game). They may attend: ${who === "coach" ? "a coach sits in the stands" : "a player sits on the bench, not dressed out"}.`;
  return `${ordinalN(nth)} ejection: suspended for the League's next 3 Game Days, OUT of the gym${who === "coach" ? " (every team they coach)" : ""}.`;
}

// The game, if this person may note on it as a Scorer (lib/scores scorableGame) or as one of its officials (on it in
// game_officials; officialsOrg: their group). Null: not theirs.
type NoteGame = { program_id: string; day: string; team_a: string; team_b: string; home_side: "a" | "b"; officialsOrg: string | null };
async function gameFor(q: Q, coachId: string, matchupId: string, as: Side): Promise<NoteGame | null> {
  if (as === "scorer") {
    const g = await scorableGame(q, coachId, matchupId);
    return g && { ...g, officialsOrg: null };
  }
  const r = await q.query<NoteGame & { officials_org: string }>(
    `select m.program_id::text, m.day::text, m.team_a::text, m.team_b::text, coalesce(m.home_side, 'a') as home_side, x.officials_org
       from game_officials x join scenic_matchups m on m.id = x.matchup_id
      where x.matchup_id = $1 and x.coach_id = $2 and m.team_b is not null`,
    [matchupId, coachId],
  );
  const g = r.rows[0];
  return g ? { program_id: g.program_id, day: g.day, team_a: g.team_a, team_b: g.team_b, home_side: g.home_side, officialsOrg: g.officials_org } : null;
}

// The people to pick from, for each team of a game: its players (any roster: kept here, an organization's or Thunder's;
// by number then name) and its Head and Assistant Coaches. Null: not theirs to score.
export type PickPerson = { key: string; label: string };
export type GamePeople = { side: "home" | "away"; team: string; players: PickPerson[]; coaches: PickPerson[] }[];
export async function incidentPeople(q: Q, viewer: SessionUser, matchupId: unknown, as: Side = "scorer"): Promise<GamePeople | null> {
  if (!isId(matchupId)) return null;
  const g = await gameFor(q, viewer.coachId, matchupId, as);
  if (!g) return null;
  return Promise.all(
    (["home", "away"] as const).map(async (side) => {
      const id = (side === "home") === (g.home_side === "a") ? g.team_a : g.team_b;
      return { side, ...(await teamPeople(q, id)) };
    }),
  );
}
async function teamPeople(q: Q, teamId: string): Promise<{ team: string; players: PickPerson[]; coaches: PickPerson[] }> {
  const [name, here, kept, coaches] = await Promise.all([
    q.query<{ name: string }>("select name from scenic_teams where id = $1", [teamId]),
    leagueRoster(q, teamId),
    keptRoster(q, teamId),
    q.query<{ coach: string; role: string; name: string }>(
      `with k as (${COACHES_SQL})
       select distinct k.coach, k.role, u.first_name || ' ' || u.last_name as name from k join users u on u.coach_id = k.coach
        where k.team = $1 order by k.role desc, name`,
      [teamId],
    ),
  ]);
  const num = (j: string | null) => (j ? `#${j} ` : "");
  return {
    team: name.rows[0]?.name ?? "",
    players: [
      ...here.map((p) => ({ key: `l${p.id}`, label: `${num(p.jersey)}${p.first} ${p.last}` })),
      ...kept.map((p) => ({ key: p.key, label: `${num(p.jersey)}${p.first} ${p.last}` })),
    ],
    coaches: coaches.rows.map((c) => ({ key: `c${c.coach}`, label: `${c.name} (${c.role === "HeadCoach" ? "Head Coach" : "Asst Coach"})` })),
  };
}

// Note one: the team (home or away), Technical or Ejection, who (a player or coach from the lists, or the bench or a
// fan by name), an optional note; as a Scorer or one of the game's officials. Checked against the game's own people; in
// a transaction. The same one already reported by the other side and waiting (same game, team, kind and person) is
// confirmed instead of noted twice.
export async function addIncident(
  deps: Deps,
  viewer: SessionUser,
  matchupId: unknown,
  input: { side?: unknown; kind?: unknown; who?: unknown; person?: unknown; name?: unknown; note?: unknown },
  as: Side = "scorer",
): Promise<Result<{ matched?: boolean }>> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!isId(matchupId)) return { ok: false, message: "That game wasn't found." };
  const { side, kind, who } = input;
  if (side !== "home" && side !== "away") return { ok: false, message: "Pick the team." };
  if (kind !== "technical" && kind !== "ejection") return { ok: false, message: "Pick Technical or Ejection." };
  if (who !== "player" && who !== "coach" && who !== "bench" && who !== "fan") return { ok: false, message: "Pick who it was." };
  const note = typeof input.note === "string" ? input.note.replace(/\s+/g, " ").trim() : "";
  if (note.length > NOTE_MAX) return { ok: false, message: `The note can be up to ${NOTE_MAX} characters.` };
  const typed = typeof input.name === "string" ? input.name.replace(/\s+/g, " ").trim() : "";
  if (typed.length > 80) return { ok: false, message: "The name can be up to 80 characters." };
  return withTx(deps.pool, async (q) => {
    const g = await gameFor(q, viewer.coachId, matchupId, as);
    if (!g) return { ok: false as const, message: as === "scorer" ? "Only a Scorer of the gym's organization (or the League's) can note this." : "Only the game's officials can report this." };
    const teamId = (side === "home") === (g.home_side === "a") ? g.team_a : g.team_b;
    let key: string | null = null;
    let name: string | null = typed || null;
    if ((who === "bench" || who === "fan") && !typed) return { ok: false as const, message: `Say who it's on: the ${who === "bench" ? "bench member's" : "fan's"} name.` };
    if (who === "player" || who === "coach") {
      const people = await teamPeople(q, teamId);
      const hit = (who === "player" ? people.players : people.coaches).find((p) => p.key === input.person);
      if (!hit) return { ok: false as const, message: `Pick the ${who} from the team's list.` };
      key = hit.key;
      name = hit.label;
    }
    const by = `${viewer.firstName} ${viewer.lastName}`;
    // Already reported by the other side, waiting: this confirms it.
    const same = await q.query(
      `update game_incidents set review = 'confirmed', reviewed_by = $7, reviewed_by_id = $8, reviewed_at = $9
        where id = (select id from game_incidents
                     where matchup_id = $1 and team_id = $2 and kind = $3 and who = $4 and source <> $6 and review is null
                       and (person_key = $5 or ($5::text is null and person_key is null and lower(coalesce(person_name, '')) = lower($10)))
                     order by noted_at limit 1 for update)`,
      [matchupId, teamId, kind, who, key, as, by, viewer.coachId, deps.now(), name ?? ""],
    );
    if (same.rowCount) return { ok: true as const, matched: true };
    await q.query(
      `insert into game_incidents (matchup_id, team_id, kind, who, person_key, person_name, note, noted_by, noted_by_id, noted_at, source, officials_org)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [matchupId, teamId, kind, who, key, name, note || null, by, viewer.coachId, deps.now(), as, g.officialsOrg],
    );
    return { ok: true as const };
  });
}

// Take one off (noted by mistake): the side that reported it, until the other side has answered (then the League settles).
export async function removeIncident(deps: Deps, viewer: SessionUser, id: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!isId(id)) return { ok: false, message: "That wasn't found." };
  return withTx(deps.pool, async (q) => {
    const row = (
      await q.query<{ matchup_id: string; source: Side; answered: boolean }>(
        "select matchup_id::text, source, reviewed_by_id is not null as answered from game_incidents where id = $1 for update",
        [id],
      )
    ).rows[0];
    if (!row) return { ok: false as const, message: "That wasn't found." };
    if (!(await gameFor(q, viewer.coachId, row.matchup_id, row.source)))
      return { ok: false as const, message: row.source === "scorer" ? "Only a Scorer of the gym's organization (or the League's) can change this." : "Only the game's officials can change this." };
    if (row.answered) return { ok: false as const, message: "The other side has already answered it: the League settles it from here." };
    await q.query("delete from game_incidents where id = $1", [id]);
    return { ok: true as const };
  });
}

// The other side answers one: ✓ confirm (a note optional), or ✗ reject with a reason (required). A Scorer's report is the game's officials'
// to answer; an official's, the game's Scorers'. Never their own report. Once only.
export async function reviewIncident(deps: Deps, viewer: SessionUser, id: unknown, answer: unknown, reason?: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!isId(id)) return { ok: false, message: "That wasn't found." };
  if (answer !== "confirm" && answer !== "reject") return { ok: false, message: "Confirm or reject it." };
  const why = typeof reason === "string" ? reason.replace(/\s+/g, " ").trim() : "";
  if (answer === "reject" && !why) return { ok: false, message: "Say why it's wrong, for the League." };
  if (why.length > NOTE_MAX) return { ok: false, message: `The reason can be up to ${NOTE_MAX} characters.` };
  return withTx(deps.pool, async (q) => {
    const row = (
      await q.query<{ matchup_id: string; source: Side; review: string | null; noted_by_id: string | null }>(
        "select matchup_id::text, source, review, noted_by_id from game_incidents where id = $1 for update",
        [id],
      )
    ).rows[0];
    if (!row) return { ok: false as const, message: "That wasn't found." };
    if (row.noted_by_id === viewer.coachId) return { ok: false as const, message: "You reported this one: the other side confirms it." };
    if (!(await gameFor(q, viewer.coachId, row.matchup_id, row.source === "scorer" ? "official" : "scorer")))
      return { ok: false as const, message: row.source === "scorer" ? "Only the game's officials can answer this." : "Only the game's Scorers can answer this." };
    if (row.review) return { ok: true as const }; // already answered
    await q.query("update game_incidents set review = $2, review_note = $3, reviewed_by = $4, reviewed_by_id = $5, reviewed_at = $6 where id = $1", [
      id,
      answer === "confirm" ? "confirmed" : "rejected",
      why || null,
      `${viewer.firstName} ${viewer.lastName}`,
      viewer.coachId,
      deps.now(),
    ]);
    return { ok: true as const };
  });
}

// A rejected one, settled: it stands, or it's removed. The League (its Owners, Admins, Directors of Scores or Programs)
// or the officials group's Schedulers (Director of Officials, Schedulers). Once only; who and when kept.
export async function settleIncident(deps: Deps, viewer: SessionUser, id: unknown, how: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!isId(id)) return { ok: false, message: "That wasn't found." };
  if (how !== "stands" && how !== "removed") return { ok: false, message: "It stands, or remove it." };
  return withTx(deps.pool, async (q) => {
    const row = (
      await q.query<{ league: string; officials: string | null; review: string | null; settled: string | null }>(
        `select p.org as league, coalesce(i.officials_org, (select x.officials_org from game_officials x where x.matchup_id = i.matchup_id limit 1)) as officials,
                i.review, i.settled
           from game_incidents i join scenic_matchups m on m.id = i.matchup_id join scenic_programs p on p.id = m.program_id
          where i.id = $1 for update of i`,
        [id],
      )
    ).rows[0];
    if (!row) return { ok: false as const, message: "That wasn't found." };
    if (!(await maySettle(q, viewer, row.league, row.officials))) return { ok: false as const, message: "Only the League or the officials' Schedulers settle these." };
    if (row.review !== "rejected" || row.settled) return { ok: true as const };
    await q.query("update game_incidents set settled = $2, settled_by = $3, settled_by_id = $4, settled_at = $5 where id = $1", [
      id,
      how,
      `${viewer.firstName} ${viewer.lastName}`,
      viewer.coachId,
      deps.now(),
    ]);
    return { ok: true as const };
  });
}
async function maySettle(q: Q, viewer: SessionUser, league: string, officials: string | null): Promise<boolean> {
  if (isOrgSlug(league) && (await orgHasArea(q, viewer.coachId, league, "scores", "programs"))) return true;
  return !!officials && (await schedulesOfficials(q, viewer, officials));
}

// The technicals and ejections of these games (removed ones left out), each with its team's side, where it stands, and
// (an ejection of a player or coach) which of theirs it is in the League and what the rules say. Callers check who may see them.
export async function gameIncidents(q: Q, matchupIds: string[]): Promise<Incident[]> {
  if (!matchupIds.length) return [];
  const r = await q.query<IncidentRow>(
    `with e as (
       select i.id, row_number() over (partition by m.program_id, i.person_key order by m.day, m.starts nulls last, i.noted_at, i.id)::int as nth
         from game_incidents i join scenic_matchups m on m.id = i.matchup_id
        where i.kind = 'ejection' and i.person_key is not null and i.settled is distinct from 'removed'
          and i.person_key in (select person_key from game_incidents where matchup_id = any($1::bigint[]) and person_key is not null))
     select ${INCIDENT_COLS}, e.nth
       from game_incidents i join scenic_matchups m on m.id = i.matchup_id join scenic_teams t on t.id = i.team_id
       left join e on e.id = i.id
      where i.matchup_id = any($1::bigint[]) and i.settled is distinct from 'removed'
      order by i.matchup_id, i.kind desc, i.noted_at, i.id`,
    [matchupIds],
  );
  return r.rows.map(toIncident);
}
const INCIDENT_COLS = `i.id::text, i.matchup_id::text,
            case when (i.team_id = m.team_a) = (coalesce(m.home_side, 'a') = 'a') then 'home' else 'away' end as side,
            t.name as team, i.kind, i.who, i.person_name, i.note, i.noted_by, i.source, i.review, i.review_note, i.reviewed_by,
            i.reviewed_by_id, i.settled, i.settled_by`;
type IncidentRow = {
  id: string;
  matchup_id: string;
  side: "home" | "away";
  team: string;
  kind: IncidentKind;
  who: IncidentWho;
  person_name: string | null;
  note: string | null;
  noted_by: string;
  nth: number | null;
  source: Side;
  review: "confirmed" | "rejected" | null;
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_by_id: string | null;
  settled: "stands" | "removed" | null;
  settled_by: string | null;
};
// Pure: where one stands, in words.
export function statusOf(x: Pick<IncidentRow, "source" | "review" | "review_note" | "reviewed_by" | "reviewed_by_id" | "settled" | "settled_by">): string {
  if (!x.review) return `Waiting for ${OTHER[x.source]} to confirm`;
  if (x.review === "confirmed") return x.reviewed_by_id ? `Confirmed by ${x.reviewed_by}${x.review_note ? `: ${x.review_note}` : ""}` : "Confirmed";
  const rejected = `Rejected by ${x.reviewed_by}${x.review_note ? `: ${x.review_note}` : ""}`;
  return x.settled ? `${rejected} · ${x.settled_by} settled it: it stands` : `${rejected} · the League settles it`;
}
function toIncident(x: IncidentRow): Incident {
  return {
    id: x.id,
    matchupId: x.matchup_id,
    side: x.side,
    team: x.team,
    kind: x.kind,
    who: x.who,
    name: x.person_name,
    note: x.note,
    nth: x.nth,
    penalty: x.nth ? penaltyFor(x.nth, x.who) : null,
    notedBy: `${x.noted_by}${x.source === "official" ? " (official)" : ""}`,
    source: x.source,
    status: statusOf(x),
    waiting: !x.review,
    disputed: x.review === "rejected" && !x.settled,
  };
}

// One to answer or settle, with its game: when, where and who played.
export type IncidentToAnswer = Incident & { day: string; starts: string | null; home: string; away: string; program: string };
const GAME_COLS = `m.day::text as day, to_char(m.starts, 'HH24:MI') as starts, p.name as program,
       case when coalesce(m.home_side, 'a') = 'a' then ta.name else tb.name end as home,
       case when coalesce(m.home_side, 'a') = 'a' then tb.name else ta.name end as away`;
const GAME_JOINS = `join scenic_programs p on p.id = m.program_id join scenic_teams ta on ta.id = m.team_a join scenic_teams tb on tb.id = m.team_b`;
type ToAnswerRow = IncidentRow & { day: string; starts: string | null; home: string; away: string; program: string };
const toAnswer = (x: ToAnswerRow): IncidentToAnswer => ({ ...toIncident({ ...x, nth: null }), day: x.day, starts: x.starts, home: x.home, away: x.away, program: x.program });

// Pop-up: the ones waiting for this person to confirm or reject (never their own): officials' reports on games they may
// score, and Scorers' reports on games they officiated. From the last 30 days; by game.
export async function incidentsToAnswer(q: Q, viewer: SessionUser, now: Date): Promise<IncidentToAnswer[]> {
  if (viewer.actingBy) return [];
  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
  const r = await q.query<ToAnswerRow>(
    `select ${INCIDENT_COLS}, ${GAME_COLS}
       from game_incidents i join scenic_matchups m on m.id = i.matchup_id join scenic_teams t on t.id = i.team_id ${GAME_JOINS}
      where i.review is null and m.day >= $2::date and i.noted_by_id is distinct from $1
        and (i.source = 'official'
             or exists (select 1 from game_officials x where x.matchup_id = i.matchup_id and x.coach_id = $1))
      order by m.day, m.starts nulls last, i.matchup_id, i.noted_at, i.id`,
    [viewer.coachId, since],
  );
  // An official's report: only for the game's Scorers.
  const mine = new Map<string, boolean>();
  const out: IncidentToAnswer[] = [];
  for (const x of r.rows) {
    if (x.source === "official") {
      if (!mine.has(x.matchup_id)) mine.set(x.matchup_id, !!(await scorableGame(q, viewer.coachId, x.matchup_id)));
      if (!mine.get(x.matchup_id)) continue;
    }
    out.push(toAnswer(x));
  }
  return out;
}

// To settle: rejected ones not settled yet, for a League's organization (its games) or an officials group (games its
// officials are on or reported). Callers check who may see them (lib/org-metrics: Owners and Admins; the officials board).
export async function incidentsToSettle(q: Q, org: string): Promise<IncidentToAnswer[]> {
  const r = await q.query<ToAnswerRow>(
    `select ${INCIDENT_COLS}, ${GAME_COLS}
       from game_incidents i join scenic_matchups m on m.id = i.matchup_id join scenic_teams t on t.id = i.team_id ${GAME_JOINS}
      where i.review = 'rejected' and i.settled is null
        and (p.org = $1 or i.officials_org = $1 or exists (select 1 from game_officials x where x.matchup_id = i.matchup_id and x.officials_org = $1))
      order by m.day desc, m.starts nulls last, i.noted_at, i.id`,
    [org],
  );
  return r.rows.map(toAnswer);
}

// An official's League games to report on (their games): ones they're on from the last 7 days through today, newest
// first, with what's been noted on each (either side).
export type OfficialGame = { id: string; day: string; starts: string | null; home: string; away: string; program: string; gym: string | null; incidents: Incident[] };
export async function officialGamesToReport(q: Q, coachId: string, today: string): Promise<OfficialGame[]> {
  const r = await q.query<{ id: string; day: string; starts: string | null; home: string; away: string; program: string }>(
    `select m.id::text, ${GAME_COLS}
       from game_officials x join scenic_matchups m on m.id = x.matchup_id ${GAME_JOINS}
      where x.coach_id = $1 and m.day between $2::date - 7 and $2::date
      order by m.day desc, m.starts nulls last, m.id`,
    [coachId, today],
  );
  const incidents = await gameIncidents(q, r.rows.map((g) => g.id));
  return r.rows.map((g) => ({ ...g, gym: null, incidents: incidents.filter((x) => x.matchupId === g.id) }));
}
