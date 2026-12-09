// Officials' pay (SPEC.md section 14): each League sets a rate per game for each official Level (Certified,
// Experienced, Student; Recruits don't officiate) on its gear → Officials (Directors of Events). The hosting site pays:
// each Game Day's Officials card on its Home (Game Days) lists the officials working its gyms that day, how to reach
// them, the games they'll work and what it owes each (games they said they can't make aren't counted).
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { isProgramsDirector } from "./scenic-programs";
import { withTx, type Queryable } from "./sql";

type Deps = { pool: Pool; now: () => Date };
type Q = Pick<Queryable, "query">;
import { PAID_LEVELS, type PaidLevel, type PayRates } from "./official-pay-levels";
export { PAID_LEVELS, type PaidLevel, type PayRates };
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const no = { ok: false as const, message: "Only a Scenic City Director of Events can do that." };

// "$25", "25.50", "25" -> 2550 cents; "" -> null; anything else -> undefined.
export function toCents(v: unknown): number | null | undefined {
  if (v === null || v === undefined) return null;
  const s = String(v).trim().replace(/^\$/, "");
  if (!s) return null;
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(s)) return undefined;
  const c = Math.round(Number(s) * 100);
  return c <= 100000 ? c : undefined;
}
// 2500 -> "$25", 2750 -> "$27.50"
export const money = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;

export async function officialPay(
  q: Q,
  viewer: SessionUser,
  programId: unknown,
): Promise<{ ok: true; rates: PayRates; setBy: string | null } | { ok: false; message: string }> {
  if (!isId(programId)) return { ok: false, message: "That League no longer exists." };
  if (!(await isProgramsDirector(q, viewer))) return no;
  const r = await q.query<{ level: PaidLevel; cents: number; set_by: string }>(
    "select level, cents, set_by from league_official_pay where program_id = $1 order by set_at desc",
    [programId],
  );
  const rates = Object.fromEntries(PAID_LEVELS.map((l) => [l, r.rows.find((x) => x.level === l)?.cents ?? null])) as PayRates;
  return { ok: true, rates, setBy: r.rows[0]?.set_by ?? null };
}

// Save the League's rates (a blank one clears it). Directors of Events, checked on the server.
export async function setOfficialPay(deps: Deps, viewer: SessionUser, programId: unknown, input: unknown): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!isId(programId)) return { ok: false, message: "That League no longer exists." };
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const rates = PAID_LEVELS.map((l) => [l, toCents(raw[l])] as const);
  if (rates.some(([, c]) => c === undefined)) return { ok: false, message: "Each rate is dollars per game, like 25 or 27.50 (up to $1,000)." };
  if (!(await isProgramsDirector(deps.pool, viewer))) return no;
  return withTx(deps.pool, async (q) => {
    const p = await q.query("select 1 from scenic_programs where id = $1 and kind = 'League' for update", [programId]);
    if (!p.rowCount) return { ok: false as const, message: "That League no longer exists." };
    const by = `${viewer.firstName} ${viewer.lastName}`;
    for (const [level, cents] of rates) {
      if (cents === null) await q.query("delete from league_official_pay where program_id = $1 and level = $2", [programId, level]);
      else
        await q.query(
          `insert into league_official_pay (program_id, level, cents, set_by, set_at) values ($1, $2, $3, $4, $5)
           on conflict (program_id, level) do update set cents = excluded.cents, set_by = excluded.set_by, set_at = excluded.set_at
           where league_official_pay.cents is distinct from excluded.cents`,
          [programId, level, cents, by, deps.now()],
        );
    }
    return { ok: true as const };
  });
}

// The officials on these League games (a hosting site's games that day), each with their contact, Level, games and pay.
export type OfficialGame = { matchupId: string; position: number; response: "yes" | "no" | null; cents: number | null };
export type HostOfficial = {
  id: string;
  name: string;
  cell: string;
  email: string | null;
  level: string | null;
  games: OfficialGame[]; // in the order of the games given
  owed: number; // cents: the games they'll work with a rate set (not the ones they can't make)
  unpriced: number; // games they'll work without a rate for their Level
};
export async function hostOfficials(q: Q, matchupIds: readonly string[]): Promise<HostOfficial[]> {
  if (!matchupIds.length) return [];
  const r = await q.query<{
    id: string;
    first: string;
    last: string;
    cell: string;
    email: string | null;
    level: string | null;
    matchup: string;
    position: number;
    response: "yes" | "no" | null;
    cents: number | null;
  }>(
    `select u.coach_id as id, u.first_name as first, u.last_name as last, u.cell, u.email, oo.level, go.matchup_id::text as matchup,
            go.position, go.response, pay.cents
       from game_officials go join scenic_matchups m on m.id = go.matchup_id
       join users u on u.coach_id = go.coach_id
       left join org_officials oo on oo.org = go.officials_org and oo.coach_id = go.coach_id
       left join league_official_pay pay on pay.program_id = m.program_id and pay.level = oo.level
      where go.matchup_id = any($1::bigint[])`,
    [matchupIds],
  );
  const order = new Map(matchupIds.map((id, i) => [id, i]));
  const people = new Map<string, HostOfficial & { first: string; last: string }>();
  for (const x of r.rows) {
    let p = people.get(x.id);
    if (!p) {
      p = { id: x.id, name: `${x.first} ${x.last}`, first: x.first, last: x.last, cell: x.cell, email: x.email, level: x.level, games: [], owed: 0, unpriced: 0 };
      people.set(x.id, p);
    }
    p.games.push({ matchupId: x.matchup, position: x.position, response: x.response, cents: x.cents });
    if (x.response === "no") continue;
    if (x.cents === null) p.unpriced++;
    else p.owed += x.cents;
  }
  return [...people.values()]
    .sort((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first))
    .map((p) => ({
      id: p.id,
      name: p.name,
      cell: p.cell,
      email: p.email,
      level: p.level,
      owed: p.owed,
      unpriced: p.unpriced,
      games: p.games.sort((a, b) => order.get(a.matchupId)! - order.get(b.matchupId)!),
    }));
}

// The same officials, on only some of those games (one gym's): their games there and what's owed for them.
export function officialsOn(officials: readonly HostOfficial[], matchupIds: readonly string[]): HostOfficial[] {
  const ids = new Set(matchupIds);
  return officials.flatMap((o) => {
    const games = o.games.filter((g) => ids.has(g.matchupId));
    if (!games.length) return [];
    const working = games.filter((g) => g.response !== "no");
    return [{ ...o, games, owed: working.reduce((n, g) => n + (g.cents ?? 0), 0), unpriced: working.filter((g) => g.cents === null).length }];
  });
}
