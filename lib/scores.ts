// Scores (SPEC.md section 13): a League game's final score, entered on or after its Game Day by a Scorer
// (or an Owner or Admin) of the organization whose gym it was played at, or of the League's organization (every game
// of its Leagues), or a Center's Scorer or Director for games at that Center's gym. A forfeit instead of a score: the side that forfeited. Saving (or clearing) works the program's
// Power Index out again (lib/power-index), in the same transaction. Who entered it, and when, is recorded.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { directionsUrl } from "./directions";
import { recomputePi } from "./power-index";
import { takeSnapshots } from "./roster-snapshot";
import { PLACE_SQL } from "./scenic-games";
import { gradeLabel } from "./scenic-teams";
import { withTx, type Queryable } from "./sql";
import { centerGymsFor } from "./centers";
import { gameIncidents, type Incident } from "./game-incidents";
import { gameWrittenIn, type WrittenIn } from "./written-in";
import { officialNotes, type OfficialNote } from "./official-notes";
import { isOrgSlug } from "./orgs";
import { easternDate, zonedTime } from "./time";

type Deps = { pool: Pool; now: () => Date };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };
const by = (v: SessionUser) => `${v.firstName} ${v.lastName}`;
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);

// The organization whose gym a game is at (its court key: "o<gym>-<court>" an organization's gym, digits a partner's court).
const GYM_ORG = `(select coalesce(
    (select g.org from gyms g where m.court_key like 'o%' and g.id::text = split_part(substr(m.court_key, 2), '-', 1)),
    (select pa.org_slug from partner_courts pc join partner_gyms pg on pg.id = pc.gym_id join partners pa on pa.id = pg.partner_id
      where m.court_key ~ '^[0-9]+$' and pc.id = m.court_key::bigint)))`;
// An organization's Owners, Admins (CourtCaptain staff too) and Scorers, read straight from the roles.
const SCORER = (who: string, org: string) =>
  `(acts_as(${who}, ${org}, 'Admin') or (has_role(${who}, ${org}, 'Director')
     and exists (select 1 from active_director_areas a where a.coach_id = ${who} and a.org = ${org} and a.area = 'scores')))`;

// A Center's Scorer or Director (CourtCenters on): the games at that Center's gyms only.
const CENTER_SCORER = (who: string) =>
  `exists (select 1 from gyms g join org_centers c on c.id = g.center_id
            where m.court_key like 'o%' and g.id::text = split_part(substr(m.court_key, 2), '-', 1)
              and exists (select 1 from org_features f where f.org = c.org and f.feature = 'court-centers')
              and (exists (select 1 from org_center_staff s where s.center_id = c.id and s.coach_id = ${who} and s.role = 'scores')
                   or exists (select 1 from org_center_directors d where d.center_id = c.id and d.coach_id = ${who})))`;

// A game this person may score (as saveScore checks it): its program, day, teams and home side; null: not theirs, or
// not a League game with both teams. lib/game-incidents uses it for technicals and ejections.
export async function scorableGame(
  q: Pick<Queryable, "query">,
  coachId: string,
  matchupId: string,
): Promise<{ program_id: string; day: string; team_a: string; team_b: string; home_side: "a" | "b" } | null> {
  const r = await q.query<{ program_id: string; day: string; team_a: string; team_b: string; home_side: "a" | "b"; may: boolean }>(
    `select m.program_id::text, m.day::text, m.team_a::text, m.team_b::text, coalesce(m.home_side, 'a') as home_side,
            (${SCORER("$2", "p.org")} or coalesce(${SCORER("$2", GYM_ORG)}, false) or ${CENTER_SCORER("$2")}) as may
       from scenic_matchups m join scenic_programs p on p.id = m.program_id
      where m.id = $1 and m.team_b is not null`,
    [matchupId, coachId],
  );
  const m = r.rows[0];
  return m?.may ? m : null;
}

// Whether this person enters scores for this organization (its Home's Scores card).
export async function scoresFor(q: Pick<Queryable, "query">, viewer: SessionUser, org: string): Promise<boolean> {
  const r = await q.query<{ ok: boolean }>(`select ${SCORER("$1", "$2")} as ok`, [viewer.coachId, org]);
  return r.rows[0]?.ok ?? false;
}

// A score goes in from 45 minutes after the game starts (a forfeit any time on its Game Day): the instant, or null
// (no start time: the Game Day is enough).
export const SCORE_AFTER_MIN = 45;
export function scoreOpensAt(day: string, starts: string | null): Date | null {
  if (!starts) return null;
  const [y, mo, d] = day.split("-").map(Number);
  const [h, mi] = starts.split(":").map(Number);
  return new Date(zonedTime(y, mo, d, h, mi).getTime() + SCORE_AFTER_MIN * 60_000);
}
const clock = (t: Date) => t.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

export type ScoreGame = {
  scoreOpens: number | null; // when scores can go in (ms; null: now); a forfeit any time
  id: string;
  day: string;
  starts: string | null;
  gym: string | null;
  court: string | null;
  map: string | null;
  group: string; // "5th Boys COMP"
  program: string;
  home: string;
  away: string;
  homeScore: number | null;
  awayScore: number | null;
  forfeit: "home" | "away" | null;
  scoredBy: string | null;
  note: string[] | null; // the gym's note while it lasts (lib/gym-notes.ts)
  incidents: Incident[]; // technicals and ejections noted (lib/game-incidents)
  writtenIn: (WrittenIn & { fixedBy: string | null })[]; // players written in on the scoresheet (lib/written-in)
  officialNotes: OfficialNote[]; // the officials' notes on it (lib/official-notes)
};

// The games this organization scores (played at its gyms, or every game of its own Leagues) up to today, newest Game
// Day first, in current programs (and those ended in the last 2 weeks). A Center's Scorer or Director: the games at its
// gyms. Null: not one of its scorers.
export async function scoreGames(q: Pick<Queryable, "query">, viewer: SessionUser, org: string, now: Date): Promise<ScoreGame[] | null> {
  const gyms = (await scoresFor(q, viewer, org)) ? null : isOrgSlug(org) ? await centerGymsFor(q, viewer.coachId, org, "scores") : [];
  if (gyms && !gyms.length) return null;
  const today = easternDate(now);
  const r = await q.query<{
    id: string;
    day: string;
    starts: string | null;
    gym: string | null;
    court: string | null;
    map_lat: number | null;
    map_lng: number | null;
    map_place: string | null;
    grade: number;
    gender: string;
    level: string;
    program: string;
    a: string;
    b: string;
    home_side: string | null;
    score_a: number | null;
    score_b: number | null;
    forfeit: "a" | "b" | null;
    scored_by: string | null;
    gym_note: string[] | null;
  }>(
    `select m.id::text, m.day::text, to_char(m.starts, 'HH24:MI') as starts, place.gym, place.court, place.map_lat, place.map_lng,
            place.map_place, gg.grade, d.gender, gg.level, p.name as program, ta.name as a, tb.name as b, m.home_side,
            m.score_a, m.score_b, m.forfeit, m.scored_by, place.gym_note
       from scenic_matchups m join scenic_programs p on p.id = m.program_id
       join scenic_teams ta on ta.id = m.team_a join scenic_teams tb on tb.id = m.team_b
       join scenic_registrations r on r.program_id = m.program_id and r.team_id = m.team_a
       join scenic_pools po on po.id = r.pool_id join scenic_grade_groups gg on gg.id = po.group_id
       join scenic_divisions d on d.id = gg.division_id
       ${PLACE_SQL}
      where m.day <= $2::date and p.ends_on >= $2::date - 14 and ta.name not like '%(DEV)' and tb.name not like '%(DEV)'
        and (case when $3::text[] is null then (p.org = $1 or ${GYM_ORG} = $1)
                  else m.court_key like 'o%' and split_part(substr(m.court_key, 2), '-', 1) = any($3::text[]) end)
      order by m.day desc, m.starts nulls last, lower(place.gym), lower(place.court), m.id`,
    [org, today, gyms],
  );
  const played = r.rows.filter((m) => m.score_a !== null || m.forfeit || m.day <= today).map((m) => m.id);
  const [incidents, writtenIn, notes] = await Promise.all([gameIncidents(q, played), gameWrittenIn(q, played), officialNotes(q, played)]);
  return r.rows.map((m) => {
    const aHome = (m.home_side ?? "a") === "a";
    return {
      incidents: incidents.filter((x) => x.matchupId === m.id),
      writtenIn: writtenIn.filter((x) => x.matchupId === m.id),
      officialNotes: notes.filter((x) => x.matchupId === m.id),
      id: m.id,
      scoreOpens: scoreOpensAt(m.day, m.starts)?.getTime() ?? null,
      day: m.day,
      starts: m.starts,
      gym: m.gym,
      court: m.court,
      map: directionsUrl(m.map_lat, m.map_lng, m.map_place),
      group: `${gradeLabel(m.grade, m.grade)} ${m.gender} ${m.level}`,
      program: m.program,
      home: aHome ? m.a : m.b,
      away: aHome ? m.b : m.a,
      homeScore: aHome ? m.score_a : m.score_b,
      awayScore: aHome ? m.score_b : m.score_a,
      forfeit: m.forfeit ? ((m.forfeit === "a") === aHome ? "home" : "away") : null,
      scoredBy: m.scored_by,
      note: m.gym_note,
    };
  });
}

const points = (v: unknown): number | null | undefined => {
  if (v === "" || v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  return Number.isInteger(n) && n >= 0 && n <= 250 ? n : undefined;
};

// Save a game's final score (home and away points), a forfeit ("home" or "away": who forfeited), or clear it (both
// blank, no forfeit). On or after its Game Day, a score from 45 minutes after its start (a forfeit any time); no ties. Its program's PIs are worked out again.
export async function saveScore(
  deps: Deps,
  viewer: SessionUser,
  matchupId: unknown,
  input: { home?: unknown; away?: unknown; forfeit?: unknown },
): Promise<Result> {
  if (!isId(matchupId)) return { ok: false, message: "That game wasn't found." };
  const home = points(input.home);
  const away = points(input.away);
  const forfeit = input.forfeit === "home" || input.forfeit === "away" ? input.forfeit : null;
  if (home === undefined || away === undefined) return { ok: false, message: "Scores are whole numbers from 0 to 250." };
  if (!forfeit && (home === null) !== (away === null)) return { ok: false, message: "Enter both scores (or neither to clear it)." };
  if (!forfeit && home !== null && home === away) return { ok: false, message: "A game can't end tied: check the scores." };
  return withTx(deps.pool, async (q) => {
    const m = (
      await q.query<{ program_id: string; day: string; starts: string | null; home_side: string | null; may: boolean }>(
        `select m.program_id::text, m.day::text, to_char(m.starts, 'HH24:MI') as starts, m.home_side,
                (${SCORER("$2", "p.org")} or coalesce(${SCORER("$2", GYM_ORG)}, false) or ${CENTER_SCORER("$2")}) as may
           from scenic_matchups m join scenic_programs p on p.id = m.program_id
          where m.id = $1 and m.team_b is not null for update of m`,
        [matchupId, viewer.coachId],
      )
    ).rows[0];
    if (!m) return { ok: false as const, message: "That game wasn't found." };
    if (!m.may) return { ok: false as const, message: "Only a Scorer of the gym's organization (or the League's) can enter this score." };
    if (m.day > easternDate(deps.now())) return { ok: false as const, message: "Scores go in on or after the Game Day." };
    const opens = scoreOpensAt(m.day, m.starts);
    if (!forfeit && home !== null && opens && deps.now() < opens)
      return { ok: false as const, message: `Scores go in from ${clock(opens)}, 45 minutes after the game starts (a forfeit any time).` };
    const aHome = (m.home_side ?? "a") === "a";
    const scoreA = forfeit ? null : aHome ? home : away;
    const scoreB = forfeit ? null : aHome ? away : home;
    const ff = forfeit ? ((forfeit === "home") === aHome ? "a" : "b") : null;
    const cleared = !forfeit && home === null;
    await q.query(
      "update scenic_matchups set score_a = $2, score_b = $3, forfeit = $4, scored_by = $5, scored_at = $6 where id = $1",
      [matchupId, scoreA, scoreB, ff, cleared ? null : by(viewer), cleared ? null : deps.now()],
    );
    await recomputePi(q, m.program_id, deps.now());
    // Both teams have played: their League roster snapshots are saved if it was their 1st game (a forfeit counts).
    const ab = (await q.query<{ a: string; b: string }>("select team_a::text as a, team_b::text as b from scenic_matchups where id = $1", [matchupId])).rows[0];
    await takeSnapshots(q, [ab.a, ab.b], deps.now());
    return { ok: true as const };
  });
}

// The phone app's Scores (app/api/mobile/scores): each organization this person scores for (a role there: Owner, Admin,
// Director with Scores, or a Center's Scorer or Director), by name, with its games as on its Home's Scores card. Only
// organizations with games to show. Who may is checked by scoreGames itself, from the roles read now.
export type ScoreOrg = { slug: string; name: string; games: ScoreGame[] };
export async function scoreOrgs(q: Pick<Queryable, "query">, viewer: SessionUser, now: Date): Promise<ScoreOrg[]> {
  const orgs = (
    await q.query<{ slug: string; name: string }>(
      `select o.slug, o.name from organizations o
        where o.slug in (select org from org_roles where coach_id = $1
                         union select c.org from org_center_staff s join org_centers c on c.id = s.center_id where s.coach_id = $1 and s.role = 'scores'
                         union select c.org from org_center_directors d join org_centers c on c.id = d.center_id where d.coach_id = $1)
        order by lower(o.name)`,
      [viewer.coachId],
    )
  ).rows;
  const out: ScoreOrg[] = [];
  for (const o of orgs) {
    const games = await scoreGames(q, viewer, o.slug, now);
    if (games?.length) out.push({ slug: o.slug, name: o.name, games });
  }
  return out;
}
