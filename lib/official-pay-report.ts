// 💵 Officials' Pay, week by week (SPEC.md section 14; Earl, Dec 10): what a hosting site owes the officials who work
// League games at its gyms, each week (Monday to Sunday), this week first, up to 12 weeks back. The same pay rules as the
// Game Day Officials card (lib/official-pay.ts): the League's rate for their Level per game, not the ones they can't make.
// Who sees it: the organization's staff (Owners, Admins, Directors), every gym of its; a Center's Director, Scorer or
// Gate Staff, only their Centers' gyms. Read-only.
import type { SessionUser } from "./auth/service";
import { centerGymsFor } from "./centers";
import { hostOfficials, officialsOn } from "./official-pay";
import { isOrgStaff } from "./org-admin";
import { isOrgSlug } from "./orgs";
import type { Queryable } from "./sql";
import { easternDate, weekOf } from "./time";

type Q = Pick<Queryable, "query">;
export const PAY_WEEKS = 12; // this week and the 11 before it

// One official's games at one gym on one day.
export type PayLine = { day: string; gym: string; games: number; cents: number };
export type PayOfficial = { id: string; name: string; level: string | null; games: number; owed: number; unpriced: number; lines: PayLine[] };
export type PayGym = { name: string; games: number; owed: number };
export type PayWeek = {
  monday: string;
  sunday: string;
  current: boolean; // this week: its games still to come are counted too
  games: number; // games at the gyms
  nobody: number; // of those, games with no official down
  owed: number; // cents
  unpriced: number; // officials' games without a rate
  officials: PayOfficial[]; // by last name
  gyms: PayGym[]; // by name
};

const plusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// The gyms they see it for: "all" (the organization's staff), a Center's gyms, or null (neither).
async function gymsFor(q: Q, viewer: SessionUser, org: string): Promise<"all" | string[] | null> {
  if (!isOrgSlug(org)) return null;
  if (await isOrgStaff(q, viewer.coachId, org)) return "all";
  const [scorer, gate] = await Promise.all([centerGymsFor(q, viewer.coachId, org, "scores"), centerGymsFor(q, viewer.coachId, org, "gate")]);
  const ids = [...new Set([...scorer, ...gate])];
  return ids.length ? ids : null;
}

// Null: not theirs to see, or no games at those gyms in these weeks.
export async function officialPayReport(q: Q, viewer: SessionUser, org: string, now: Date): Promise<PayWeek[] | null> {
  const gyms = await gymsFor(q, viewer, org);
  if (!gyms) return null;
  const thisMonday = easternDate(weekOf(now).start);
  const r = await q.query<{ id: string; day: string; monday: string; gym: string; gym_id: string }>(
    `select m.id::text, m.day::text, date_trunc('week', m.day::timestamp)::date::text as monday, g.name as gym, g.id::text as gym_id
       from gyms g join scenic_matchups m on m.court_key like 'o%' and split_part(substr(m.court_key, 2), '-', 1) = g.id::text
       join scenic_programs p on p.id = m.program_id and p.kind = 'League'
       join scenic_teams ta on ta.id = m.team_a join scenic_teams tb on tb.id = m.team_b
      where g.org = $1 and ($2::bigint[] is null or g.id = any($2::bigint[])) and m.day between $3::date and $4::date and m.starts is not null
        and ta.name not like '%(DEV)' and tb.name not like '%(DEV)' and scenic_game_published(m.program_id, m.day, m.team_a)
      order by m.day, m.starts, m.id`,
    [org, gyms === "all" ? null : gyms, plusDays(thisMonday, -7 * (PAY_WEEKS - 1)), plusDays(thisMonday, 6)],
  );
  if (!r.rows.length) return null;
  const all = await hostOfficials(q, r.rows.map((x) => x.id));
  const gameOf = new Map(r.rows.map((x) => [x.id, x]));
  return [...new Set(r.rows.map((x) => x.monday))]
    .sort((a, b) => b.localeCompare(a))
    .map((monday) => {
      const games = r.rows.filter((x) => x.monday === monday);
      const gymTotals = new Map<string, PayGym>();
      for (const g of games) {
        const t = gymTotals.get(g.gym_id) ?? { name: g.gym, games: 0, owed: 0 };
        t.games++;
        gymTotals.set(g.gym_id, t);
      }
      const staffed = new Set<string>();
      const officials = officialsOn(all, games.map((x) => x.id)).flatMap((o): PayOfficial[] => {
        const working = o.games.filter((x) => x.response !== "no");
        if (!working.length) return [];
        const lines = new Map<string, PayLine>();
        for (const x of working) {
          const g = gameOf.get(x.matchupId)!;
          staffed.add(g.id);
          gymTotals.get(g.gym_id)!.owed += x.cents ?? 0;
          const key = `${g.day}:${g.gym_id}`;
          const line = lines.get(key) ?? { day: g.day, gym: g.gym, games: 0, cents: 0 };
          line.games++;
          line.cents += x.cents ?? 0;
          lines.set(key, line);
        }
        return [{ id: o.id, name: o.name, level: o.level, games: working.length, owed: o.owed, unpriced: o.unpriced, lines: [...lines.values()] }];
      });
      return {
        monday,
        sunday: plusDays(monday, 6),
        current: monday === thisMonday,
        games: games.length,
        nobody: games.filter((x) => !staffed.has(x.id)).length,
        owed: officials.reduce((n, o) => n + o.owed, 0),
        unpriced: officials.reduce((n, o) => n + o.unpriced, 0),
        officials,
        gyms: [...gymTotals.values()].sort((a, b) => a.name.localeCompare(b.name)),
      };
    });
}
