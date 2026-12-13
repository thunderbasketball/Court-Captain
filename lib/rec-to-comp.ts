// 📈 REC teams that may belong in COMP (Earl, Dec 12; SPEC.md section 13). Not just winning (Earl): dominant, and not
// projected to face competition. In the League's current programs, a REC team is listed when both hold:
// - Dominant: unbeaten in `MIN_GAMES` or more scored games, winning by `MARGIN` or more a game on average;
// - No test ahead: every opponent it's scheduled to play (games not yet scored) has a Power Index at least `GAP` below
//   its own; with none scheduled, no other REC team in its gender and grade comes within `GAP` of it.
// Each with its reasons, plus, when they hold, two more: strong enough for COMP (its Power Index, less the points the
// League counts COMP stronger, `levelPoints` in lib/power-index, at or above the middle COMP team's in its gender and
// grade) and `BLOWOUTS`+ wins by `BLOWOUT` or more; or a note that its grade has no COMP teams. Forfeits count in the
// record, not in margins. Strongest first. For those who see the Scheduler, as a guide: nothing moves a team.
import type { SessionUser } from "./auth/service";
import { gradeRange } from "./scenic-teams";
import { piSettings, programPi, type PiResult } from "./power-index";
import { seesSchedule } from "./scenic-programs";
import type { Queryable } from "./sql";
import { easternDate } from "./time";

type Q = Pick<Queryable, "query">;

export const MIN_GAMES = 2;
export const MARGIN = 15;
export const GAP = 50;
export const BLOWOUT = 20;
export const BLOWOUTS = 2;

export type RecTeam = { id: string; name: string; club: string | null; gender: string; grade: number; level: string };
export type ScoredGame = { a: string; b: string; scoreA: number | null; scoreB: number | null; forfeit: "a" | "b" | null; day?: string };
export type ComingGame = { a: string; b: string; day?: string };
export type RecFlag = {
  id: string;
  name: string;
  club: string | null;
  group: string; // "5th Boys"
  wins: number;
  losses: number;
  pi: number;
  margin: number; // average points a game (forfeits left out)
  reasons: string[];
  notes: string[]; // more that backs it up, or that there's no COMP in its grade
  support: Support; // the numbers behind it, opened under the team (Earl, Dec 12)
};
// day: "YYYY-MM-DD" (none in tests). pi: the other team's Power Index now; score: ours–theirs; forfeit: who forfeited.
export type Support = {
  played: { day: string | null; opponent: string; pi: number; score: string | null; margin: number | null; forfeit: "us" | "them" | null }[];
  coming: { day: string | null; opponent: string; pi: number; gap: number }[];
  rivals: { name: string; pi: number; record: string }[]; // the strongest other REC teams in its gender and grade (up to 3)
  comp: { name: string; pi: number; record: string; middle: boolean }[]; // its gender and grade's COMP teams with games, strongest first
};

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};
const games = (n: number) => `${n} game${n === 1 ? "" : "s"}`;

// Pure: the REC teams that are dominant with no test ahead, with the reasons, strongest first.
export function recToComp(
  teams: readonly RecTeam[],
  played: readonly ScoredGame[],
  coming: readonly ComingGame[],
  pi: ReadonlyMap<string, PiResult>,
  levelPoints: number,
): RecFlag[] {
  const margins = new Map<string, number[]>();
  for (const g of played) {
    if (g.forfeit || g.scoreA === null || g.scoreB === null) continue;
    const d = g.scoreA - g.scoreB;
    (margins.get(g.a) ?? margins.set(g.a, []).get(g.a)!).push(d);
    (margins.get(g.b) ?? margins.set(g.b, []).get(g.b)!).push(-d);
  }
  const piOf = (id: string) => pi.get(id)?.pi ?? 500;
  const key = (t: RecTeam) => `${t.gender}|${t.grade}`;
  const byId = new Map(teams.map((t) => [t.id, t]));
  return teams
    .flatMap((t): RecFlag[] => {
      const r = pi.get(t.id);
      const m = margins.get(t.id) ?? [];
      if (t.level !== "REC" || !r || r.games < MIN_GAMES || r.losses > 0 || !m.length) return [];
      const margin = m.reduce((n, x) => n + x, 0) / m.length;
      if (margin < MARGIN) return [];
      const me = piOf(t.id);
      // Who it's scheduled to play, else the other REC teams in its grade.
      const next = coming.flatMap((g) => (g.a === t.id ? [g.b] : g.b === t.id ? [g.a] : []));
      const field = teams.filter((x) => x.id !== t.id && x.level === "REC" && key(x) === key(t) && (pi.get(x.id)?.games ?? 0) > 0);
      const closest = next.length ? Math.max(...next.map(piOf)) : field.length ? Math.max(...field.map((x) => piOf(x.id))) : null;
      if (closest !== null && me - closest < GAP) return [];
      const test = next.length
        ? `No test ahead: its ${next.length === 1 ? "next opponent is" : `next ${next.length} opponents are`} ${Math.round(me - closest!)}+ Power Index points weaker`
        : closest === null
          ? "No test ahead: no other REC team in its grade has played yet"
          : `No test ahead: no games scheduled yet, and the closest REC team in its grade is ${Math.round(me - closest)} Power Index points weaker`;
      const comp = teams.filter((x) => x.level === "COMP" && key(x) === key(t) && (pi.get(x.id)?.games ?? 0) > 0).map((x) => piOf(x.id));
      const middle = median(comp);
      const blowouts = m.filter((x) => x >= BLOWOUT).length;
      const nameOf = (id: string) => byId.get(id)?.name ?? "TBD";
      const record = (id: string) => `${pi.get(id)?.wins ?? 0}–${pi.get(id)?.losses ?? 0}`;
      const compTeams = teams
        .filter((x) => x.level === "COMP" && key(x) === key(t) && (pi.get(x.id)?.games ?? 0) > 0)
        .sort((a, b) => piOf(b.id) - piOf(a.id));
      const support: Support = {
        played: played
          .filter((g) => g.a === t.id || g.b === t.id)
          .map((g) => {
            const us = g.a === t.id ? "a" : "b";
            const other = us === "a" ? g.b : g.a;
            const [mine, theirs] = us === "a" ? [g.scoreA, g.scoreB] : [g.scoreB, g.scoreA];
            return {
              day: g.day ?? null,
              opponent: nameOf(other),
              pi: Math.round(piOf(other)),
              score: g.forfeit || mine === null || theirs === null ? null : `${mine}–${theirs}`,
              margin: g.forfeit || mine === null || theirs === null ? null : mine - theirs,
              forfeit: g.forfeit ? (g.forfeit === us ? ("us" as const) : ("them" as const)) : null,
            };
          })
          .sort((a, b) => (a.day ?? "").localeCompare(b.day ?? "")),
        coming: coming
          .filter((g) => g.a === t.id || g.b === t.id)
          .map((g) => {
            const other = g.a === t.id ? g.b : g.a;
            return { day: g.day ?? null, opponent: nameOf(other), pi: Math.round(piOf(other)), gap: Math.round(me - piOf(other)) };
          })
          .sort((a, b) => (a.day ?? "").localeCompare(b.day ?? "")),
        rivals: [...field]
          .sort((a, b) => piOf(b.id) - piOf(a.id))
          .slice(0, 3)
          .map((x) => ({ name: x.name, pi: Math.round(piOf(x.id)), record: record(x.id) })),
        comp: compTeams.map((x, i) => ({
          name: x.name,
          pi: Math.round(piOf(x.id)),
          record: record(x.id),
          middle: compTeams.length % 2 ? i === (compTeams.length - 1) / 2 : i === compTeams.length / 2 - 1 || i === compTeams.length / 2,
        })),
      };
      const notes = [
        middle !== null && me - levelPoints >= middle
          ? `Strong enough for COMP: even after COMP's ${levelPoints}-point edge, its Power Index is at or above the middle COMP team's (${Math.round(middle)})`
          : null,
        blowouts >= BLOWOUTS ? `${blowouts} wins by ${BLOWOUT} or more` : null,
        !teams.some((x) => x.level === "COMP" && key(x) === key(t)) ? `No COMP teams in ${gradeRange(t.grade, t.grade)} ${t.gender} this season` : null,
      ].filter((x): x is string => !!x);
      return [
        {
          id: t.id,
          name: t.name,
          club: t.club,
          group: `${gradeRange(t.grade, t.grade)} ${t.gender}`,
          wins: r.wins,
          losses: r.losses,
          pi: Math.round(me),
          margin: Math.round(margin),
          support,
          reasons: [`Dominant: unbeaten (${r.wins}–0 in ${games(r.games)}), winning by ${Math.round(margin)} a game on average`, test],
          notes,
        },
      ];
    })
    .sort((a, b) => b.pi - a.pi || a.name.localeCompare(b.name));
}

// The League's programs being played now, each with its flagged teams. Null: not theirs to see.
export async function recToCompReport(q: Q, viewer: SessionUser, now: Date): Promise<{ program: string; teams: RecFlag[] }[] | null> {
  if (!(await seesSchedule(q, viewer))) return null;
  const today = easternDate(now);
  const programs = (
    await q.query<{ id: string; name: string }>(
      "select id::text, name from scenic_programs where kind = 'League' and ends_on >= $1::date and starts_on <= $1::date order by starts_on, name",
      [today],
    )
  ).rows;
  return Promise.all(
    programs.map(async (p) => {
      const [pi, settings, teams, played, coming] = await Promise.all([
        programPi(q, p.id),
        piSettings(q, p.id),
        q.query<RecTeam>(
          `select t.id::text, t.name, t.gender, t.grade, t.level,
                  coalesce(case when pa.name = 'FastBreak' and pa.created_by = 'FastBreak' then null else pa.name end,
                           (select o.name from organizations o where o.slug = ot.org),
                           case when t.thunder_team_id is not null then (select o.name from organizations o where o.slug = 'thunder') end) as club
             from scenic_registrations r join scenic_teams t on t.id = r.team_id
             left join partners pa on pa.id = t.partner_id left join org_teams ot on ot.id = t.org_team_id
            where r.program_id = $1 and r.removed_by is null and t.name not like '%(DEV)'`,
          [p.id],
        ),
        q.query<ScoredGame>(
          `select team_a::text as a, team_b::text as b, score_a as "scoreA", score_b as "scoreB", forfeit, day::text
             from scenic_matchups where program_id = $1 and (score_a is not null or forfeit is not null)`,
          [p.id],
        ),
        q.query<ComingGame>(
          `select team_a::text as a, team_b::text as b, day::text from scenic_matchups
            where program_id = $1 and score_a is null and forfeit is null and day >= $2::date and team_a is not null and team_b is not null`,
          [p.id, today],
        ),
      ]);
      return { program: p.name, teams: recToComp(teams.rows, played.rows, coming.rows, pi, settings.levelPoints) };
    }),
  );
}
