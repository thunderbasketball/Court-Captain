// 📋 Game Day Report (SPEC.md section 13; Earl, Dec 6): after a Game Day, did everything get taken care of? For each
// gym: scores entered (and how long after tip-off), coaches checked in at the gate (and any after tip-off), forfeits,
// games short of officials (1 for K and 1st, else 2; and who said they can't make it), the officiating
// ratings (games only: coaches are never named), coaches who confirmed their week, and the gym's note that day.
// Who sees it: Scenic City's Owners, Admins and Directors of Events see every gym in its Leagues; a hosting site's
// Owners see their own gyms. Shown on Home from the first tip-off of the most recent Game Day for 7 days. Read-only.
import type { SessionUser } from "./auth/service";
import { confirmedSides } from "./game-confirm-sides";
import { gameIncidents, type Incident } from "./game-incidents";
import { officialNotes, type OfficialNote } from "./official-notes";
import { isOrgSlug } from "./orgs";
import { orgHasArea } from "./org-admin";
import type { Queryable } from "./sql";
import { easternDate, zonedTime } from "./time";

type Q = Pick<Queryable, "query">;
const LEAGUE = "scenic-city";
export const SHOW_DAYS = 7; // the report stays on Home this many days after its Game Day
export const LATE_SCORE_MIN = 180; // a score entered more than 3 hours after tip-off counts as late

export type ReportGame = {
  id: string;
  starts: string; // "HH:MM" Eastern
  gymKey: string;
  gym: string;
  court: string;
  home: string;
  away: string;
  homeScore: number | null;
  awayScore: number | null;
  forfeit: "home" | "away" | null; // who forfeited
  scoredBy: string | null;
  lag: number | null; // minutes from tip-off to the score being entered (null: not entered, or a forfeit)
  checkedIn: { home: boolean; away: boolean }; // a coach of each team checked in at the gate
  lateIn: number; // coaches checked in after tip-off
  confirmed: { home: boolean; away: boolean }; // each team's coaches confirmed the game as it was played
  officials: number; // assigned and not saying they can't make it
  needed: number; // the game's official spots: 1 for Kindergarten and 1st Grade divisions, else 2 (as Games to Officiate)
  saidNo: number; // assigned officials who said they can't make it
  ratings: number[]; // Head Coaches' 1-5 ratings of the officiating (never who)
  technicals: number; // noted with the score (lib/game-incidents)
  ejections: number;
};
export type ReportGym = {
  key: string;
  name: string;
  games: number;
  scored: number; // a score or a forfeit entered
  forfeits: number;
  avgLag: number | null;
  maxLag: number | null;
  lateScores: number; // entered more than 3 hours after tip-off
  timed: number; // scores with a time to measure (entered, not a forfeit)
  scorers: { name: string; games: number }[]; // most first
  teams: number; // team slots (2 a game)
  teamsIn: number; // checked in at the gate
  lateIn: number;
  confirmed: number; // team slots whose coaches confirmed
  short: number; // games with fewer officials than spots
  saidNo: number;
  rated: number; // games with a rating
  average: number | null;
  note: string[] | null;
  technicals: number;
  ejections: number;
};
export type GameDayReport = {
  day: string;
  scope: "league" | "host";
  total: ReportGym; // every gym together (key "all")
  gyms: ReportGym[]; // by name
  games: ReportGame[]; // by gym, then time, then court
  officialNotes: OfficialNote[]; // the officials' notes on its games (lib/official-notes)
  incidents: Incident[]; // the technicals and ejections noted, each with which ejection of theirs it is and the penalty
};

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// Pure: one gym's (or every gym's) line from its games.
export function gymLine(key: string, name: string, games: readonly ReportGame[], note: string[] | null = null): ReportGym {
  const lags = games.map((g) => g.lag).filter((x): x is number => x !== null);
  const by = new Map<string, number>();
  for (const g of games) if (g.scoredBy) by.set(g.scoredBy, (by.get(g.scoredBy) ?? 0) + 1);
  const ratings = games.flatMap((g) => g.ratings);
  const a = avg(ratings);
  return {
    key,
    name,
    games: games.length,
    scored: games.filter((g) => g.forfeit || g.homeScore !== null).length,
    forfeits: games.filter((g) => g.forfeit).length,
    avgLag: lags.length ? Math.round(avg(lags)!) : null,
    maxLag: lags.length ? Math.max(...lags) : null,
    lateScores: lags.filter((x) => x > LATE_SCORE_MIN).length,
    timed: lags.length,
    scorers: [...by].map(([n, c]) => ({ name: n, games: c })).sort((x, y) => y.games - x.games || x.name.localeCompare(y.name)),
    teams: games.length * 2,
    teamsIn: games.reduce((n, g) => n + +g.checkedIn.home + +g.checkedIn.away, 0),
    lateIn: games.reduce((n, g) => n + g.lateIn, 0),
    confirmed: games.reduce((n, g) => n + +g.confirmed.home + +g.confirmed.away, 0),
    short: games.filter((g) => !g.forfeit && g.officials < g.needed).length,
    saidNo: games.reduce((n, g) => n + g.saidNo, 0),
    rated: games.filter((g) => g.ratings.length).length,
    average: a === null ? null : Math.round(a * 100) / 100,
    note,
    technicals: games.reduce((n, g) => n + g.technicals, 0),
    ejections: games.reduce((n, g) => n + g.ejections, 0),
  };
}

// Pure: what still needs a look on a gym's line (empty: all taken care of).
export function gymFlags(g: ReportGym): string[] {
  const out: string[] = [];
  if (g.scored < g.games) out.push(`${g.games - g.scored} score${g.games - g.scored === 1 ? "" : "s"} missing`);
  if (g.teamsIn < g.teams) out.push(`${g.teams - g.teamsIn} of ${g.teams} teams not checked in`);
  if (g.short) out.push(`${g.short} game${g.short === 1 ? "" : "s"} short of officials`);
  if (g.lateScores) out.push(`${g.lateScores} score${g.lateScores === 1 ? "" : "s"} entered 3+ hours after tip-off`);
  if (g.lateIn) out.push(`${g.lateIn} check-in${g.lateIn === 1 ? "" : "s"} after tip-off`);
  return out;
}

// Which games they may see: every League game (Scenic City's Owners, Admins, Directors of Events), or the games at
// their own organization's gyms (its Owners). Null: neither.
async function scopeFor(q: Q, viewer: SessionUser, org: string): Promise<"league" | "host" | null> {
  if (!isOrgSlug(org)) return null;
  if (org === LEAGUE) return (await orgHasArea(q, viewer.coachId, org, "programs")) ? "league" : null;
  const r = await q.query<{ ok: boolean }>("select acts_as($1, $2, 'Owner') as ok", [viewer.coachId, org]);
  return r.rows[0]?.ok ? "host" : null;
}

// The games in scope: League games placed on a court with both teams. $1 day, $2 org, $3 league scope.
const GAMES = `
  with g as (
    select m.id, m.program_id, m.starts,
           case when coalesce((select d.grade_high from scenic_divisions d where d.id = m.division_id), 99) <= 1 then 1 else 2 end as needed, m.team_a, m.team_b, coalesce(m.home_side, 'a') as home_side, m.score_a, m.score_b, m.forfeit,
           m.scored_by, m.scored_at, (m.day + m.starts) at time zone 'America/New_York' as start_at,
           coalesce('o' || gy.id, 'p' || pg.id) as gym_key, coalesce(gy.name, pg.name) as gym, gy.id as org_gym,
           coalesce(c.name, pc.name, 'Main') as court
      from scenic_matchups m join scenic_programs p on p.id = m.program_id and p.kind = 'League'
      left join gyms gy on m.court_key like 'o%' and gy.id::text = split_part(substr(m.court_key, 2), '-', 1)
      left join courts c on m.court_key like 'o%' and c.id::text = split_part(substr(m.court_key, 2), '-', 2)
      left join partner_courts pc on m.court_key ~ '^[0-9]+$' and pc.id::text = m.court_key
      left join partner_gyms pg on pg.id = pc.gym_id
     where m.day = $1::date and m.starts is not null and m.team_b is not null and m.court_key is not null
       and (case when $3 then p.org = $2 else gy.org = $2 end))`;

// The most recent Game Day in scope whose first game has started, within the last 7 days (null: none).
async function reportDay(q: Q, org: string, league: boolean, now: Date): Promise<string | null> {
  const today = easternDate(now);
  const r = await q.query<{ day: string; first: string }>(
    `select m.day::text as day, to_char(min(m.starts), 'HH24:MI') as first
       from scenic_matchups m join scenic_programs p on p.id = m.program_id and p.kind = 'League'
       left join gyms gy on m.court_key like 'o%' and gy.id::text = split_part(substr(m.court_key, 2), '-', 1)
      where m.day between $1::date - ${SHOW_DAYS} and $1::date and m.starts is not null and m.team_b is not null and m.court_key is not null
        and (case when $3 then p.org = $2 else gy.org = $2 end)
      group by m.day order by m.day desc`,
    [today, org, league],
  );
  for (const x of r.rows) {
    const [y, mo, d] = x.day.split("-").map(Number);
    if (zonedTime(y, mo, d, Number(x.first.slice(0, 2)), Number(x.first.slice(3, 5))) <= now) return x.day;
  }
  return null;
}

export async function gameDayReport(q: Q, viewer: SessionUser, org: string, now: Date): Promise<GameDayReport | null> {
  if (viewer.actingBy) return null;
  const scope = await scopeFor(q, viewer, org);
  if (!scope) return null;
  const league = scope === "league";
  const day = await reportDay(q, org, league, now);
  if (!day) return null;
  const [y, mo, d] = day.split("-").map(Number);
  const dayStart = zonedTime(y, mo, d, 0, 0);
  const dayEnd = zonedTime(y, mo, d, 23, 59);
  const r = await q.query<{
    id: string;
    starts: string;
    gym_key: string;
    gym: string;
    court: string;
    a: string;
    b: string;
    team_a: string;
    team_b: string;
    home_side: "a" | "b";
    score_a: number | null;
    score_b: number | null;
    forfeit: "a" | "b" | null;
    scored_by: string | null;
    lag: number | null;
    teams_in: string[];
    late_in: number;
    refs: number;
    needed: number;
    refs_no: number;
        ratings: number[];
    note: string[] | null;
  }>(
    `${GAMES}
     select g.id::text, g.needed, to_char(g.starts, 'HH24:MI') as starts, g.gym_key, g.gym, g.court, ta.name as a, tb.name as b,
            g.team_a::text, g.team_b::text, g.home_side, g.score_a, g.score_b, g.forfeit, g.scored_by,
            case when g.score_a is not null then round(extract(epoch from g.scored_at - g.start_at) / 60)::int end as lag,
            coalesce((select array_agg(distinct c.team_id::text) from coach_checkins c where c.matchup_id = g.id), '{}') as teams_in,
            (select count(*)::int from coach_checkins c where c.matchup_id = g.id and c.checked_in_at > g.start_at) as late_in,
            (select count(*)::int from game_officials go where go.matchup_id = g.id and go.response is distinct from 'no') as refs,
            (select count(*)::int from game_officials go where go.matchup_id = g.id and go.response = 'no') as refs_no,
            coalesce((select array_agg(r.rating::int order by r.rating) from official_ratings r where r.matchup_id = g.id), '{}') as ratings,
            (select n.bullets from gym_notes n where n.gym_id = g.org_gym and n.set_at <= $5 and n.expires_at > $4) as note
       from g join scenic_teams ta on ta.id = g.team_a join scenic_teams tb on tb.id = g.team_b
      order by lower(g.gym), g.gym_key, g.starts, g.court, g.id`,
    [day, org, league, dayStart, dayEnd],
  );
  const [seen, incidents, notes_] = await Promise.all([
    confirmedSides(q, r.rows.map((x) => x.id)),
    gameIncidents(q, r.rows.map((x) => x.id)),
    officialNotes(q, r.rows.map((x) => x.id)),
  ]);
  const notes = new Map<string, string[] | null>();
  const games: ReportGame[] = r.rows.map((x) => {
    const aHome = x.home_side === "a";
    const [home, away] = aHome ? [x.team_a, x.team_b] : [x.team_b, x.team_a];
    if (x.note) notes.set(x.gym_key, x.note);
    return {
      id: x.id,
      starts: x.starts,
      gymKey: x.gym_key,
      gym: x.gym,
      court: x.court,
      home: aHome ? x.a : x.b,
      away: aHome ? x.b : x.a,
      homeScore: aHome ? x.score_a : x.score_b,
      awayScore: aHome ? x.score_b : x.score_a,
      forfeit: x.forfeit === null ? null : (x.forfeit === "a") === aHome ? "home" : "away",
      scoredBy: x.scored_by,
      lag: x.lag,
      checkedIn: { home: x.teams_in.includes(home), away: x.teams_in.includes(away) },
      lateIn: x.late_in,
      confirmed: { home: seen.has(`${x.id}:${home}`), away: seen.has(`${x.id}:${away}`) },
      officials: x.refs,
      needed: x.needed,
      saidNo: x.refs_no,
      ratings: x.ratings,
      technicals: incidents.filter((i) => i.matchupId === x.id && i.kind === "technical").length,
      ejections: incidents.filter((i) => i.matchupId === x.id && i.kind === "ejection").length,
    };
  });
  const byGym = new Map<string, ReportGame[]>();
  for (const g of games) (byGym.get(g.gymKey) ?? byGym.set(g.gymKey, []).get(g.gymKey)!).push(g);
  const gyms = [...byGym].map(([key, list]) => gymLine(key, list[0].gym, list, notes.get(key) ?? null));
  return { day, scope, total: gymLine("all", "All gyms", games), gyms, games, incidents, officialNotes: notes_ };
}

// ---- The share picture (Earl, Dec 6): where the Game Day succeeded and where it fell short ----

export type Grade = "good" | "fair" | "poor"; // green, amber, red
export type Tile = { label: string; value: string; note: string; grade: Grade };
const pctGrade = (p: number): Grade => (p >= 90 ? "good" : p >= 75 ? "fair" : "poor");
const pct = (n: number, of: number) => (of ? Math.round((n * 100) / of) : 100);

// Pure: the League-wide tiles, each graded: 90%+ green, 75%+ amber, else red (officiating: 4+ green, 3+ amber;
// forfeits: none green, up to 3% of games amber).
export function reportTiles(r: Pick<GameDayReport, "total" | "games">): Tile[] {
  const t = r.total;
  const played = t.games - t.forfeits;
  const timed = t.timed;
  const onTime = timed - t.lateScores;
  const staffed = played - t.short;
  const f = pct(t.forfeits, t.games);
  return [
    { label: "Scores in", value: `${pct(t.scored, t.games)}%`, note: `${t.scored} of ${t.games} games`, grade: pctGrade(pct(t.scored, t.games)) },
    { label: "Scores on time", value: `${pct(onTime, timed)}%`, note: "within 3 hours of tip-off", grade: pctGrade(pct(onTime, timed)) },
    { label: "Teams checked in", value: `${pct(t.teamsIn, t.teams)}%`, note: `${t.teamsIn} of ${t.teams} at the gate`, grade: pctGrade(pct(t.teamsIn, t.teams)) },
    { label: "Week confirmed", value: `${pct(t.confirmed, t.teams)}%`, note: `${t.confirmed} of ${t.teams} teams`, grade: pctGrade(pct(t.confirmed, t.teams)) },
    { label: "Officials on every game", value: `${pct(staffed, played)}%`, note: t.short ? `${t.short} game${t.short === 1 ? "" : "s"} short` : "none short", grade: pctGrade(pct(staffed, played)) },
    {
      label: "Officiating",
      value: t.average === null ? "—" : t.average.toFixed(2),
      note: `out of 5 · ${t.rated} games rated`,
      grade: t.average === null ? "fair" : t.average >= 4 ? "good" : t.average >= 3 ? "fair" : "poor",
    },
    { label: "Forfeits", value: String(t.forfeits), note: `of ${t.games} games`, grade: t.forfeits === 0 ? "good" : f <= 3 ? "fair" : "poor" },
  ];
}

export type Indicator = { label: string; value: string; grade: Grade };
// Pure: a gym's key indicators that day, graded as the picture's tiles (Forfeits only when there were any).
export function gymIndicators(g: ReportGym): Indicator[] {
  const played = g.games - g.forfeits;
  const p = (n: number, of: number): Indicator["grade"] => pctGrade(pct(n, of));
  return [
    { label: "Scores in", value: `${g.scored}/${g.games}`, grade: p(g.scored, g.games) },
    { label: "On time", value: `${g.timed - g.lateScores}/${g.timed}`, grade: p(g.timed - g.lateScores, g.timed) },
    { label: "Checked in", value: `${g.teamsIn}/${g.teams}`, grade: p(g.teamsIn, g.teams) },
    { label: "Confirmed", value: `${g.confirmed}/${g.teams}`, grade: p(g.confirmed, g.teams) },
    { label: "Officials", value: `${played - g.short}/${played}`, grade: p(played - g.short, played) },
    ...(g.average !== null
      ? [{ label: "🦓", value: g.average.toFixed(2), grade: (g.average >= 4 ? "good" : g.average >= 3 ? "fair" : "poor") as Grade }]
      : []),
    ...(g.forfeits ? [{ label: "Forfeits", value: String(g.forfeits), grade: (pct(g.forfeits, g.games) <= 3 ? "fair" : "poor") as Grade }] : []),
    ...(g.technicals ? [{ label: "🟨 Technicals", value: String(g.technicals), grade: "fair" as Grade }] : []),
    ...(g.ejections ? [{ label: "🟥 Ejections", value: String(g.ejections), grade: "poor" as Grade }] : []),
  ];
}
