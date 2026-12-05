// Home's Scoresheets card (SPEC.md section 13): from the Friday before a Game Day until the first game at a hosting site
// starts, a card where Scores goes, with 🖨 a gym's scoresheets for each of its gyms with games that day. Once the first
// game starts the Scores card takes its place, with the same links on it until every game that day is entered.
// An organization's own gyms; a League (it runs programs): every organization gym its games are at.
import type { Queryable } from "./sql";
import { easternDate, zonedTime } from "./time";

export type SheetGym = { key: string; name: string; games: number };
export type ScoresheetDay = { day: string; gyms: SheetGym[]; firstStart: Date | null };

const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
// The Friday before a Game Day (a Saturday's is the day before): scoresheets are printed from then until the day.
export const fridayBefore = (d: string) => {
  let f = plus(d, -1);
  while (new Date(`${f}T12:00:00Z`).getUTCDay() !== 5) f = plus(f, -1);
  return f;
};

// The next Game Day (today or later) with games placed at its gyms, when today is from its Friday to the day itself.
export async function scoresheetDay(q: Pick<Queryable, "query">, org: string, now: Date): Promise<ScoresheetDay | null> {
  const today = easternDate(now);
  const r = await q.query<{ day: string; key: string; name: string; games: number; first: string | null }>(
    `with league as (select exists (select 1 from scenic_programs where org = $1 and kind = 'League' and ends_on >= $2::date) as is_league),
          g as (select m.day, 'o' || gy.id as key, gy.name, count(*)::int as games, to_char(min(m.starts), 'HH24:MI') as first
                  from scenic_matchups m join scenic_programs p on p.id = m.program_id and p.kind = 'League'
                  join gyms gy on m.court_key like 'o%' and gy.id::text = split_part(substr(m.court_key, 2), '-', 1)
                 where m.day between $2::date and $2::date + 8 and m.starts is not null
                   and (gy.org = $1 or (p.org = $1 and (select is_league from league)))
                 group by m.day, gy.id, gy.name)
     select day::text, key, name, games, first from g where day = (select min(day) from g) order by lower(name)`,
    [org, today],
  );
  if (!r.rows.length) return null;
  const day = r.rows[0].day;
  if (today < fridayBefore(day)) return null;
  const first = r.rows.map((x) => x.first).filter((x): x is string => !!x).sort()[0] ?? null;
  const [y, mo, d] = day.split("-").map(Number);
  const firstStart = first ? zonedTime(y, mo, d, Number(first.slice(0, 2)), Number(first.slice(3, 5))) : null;
  return { day, gyms: r.rows.map((x) => ({ key: x.key, name: x.name, games: x.games })), firstStart };
}
