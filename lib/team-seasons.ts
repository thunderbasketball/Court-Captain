// Thunder's teams by season (Earl, Dec 21; teams.program_id, 275). A team made with + or imported goes to the current
// Season: the latest of Thunder's Seasons already started (or with no start date), by start (else registration) date.
import type { Queryable } from "./sql";

type Q = Pick<Queryable, "query">;

export const CURRENT_SEASON_SQL = `(select p.id from player_programs p where p.org = 'thunder' and p.kind = 'Season'
   and (p.starts_on is null or p.starts_on <= current_date) order by coalesce(p.starts_on, p.reg_opens) desc, p.id desc limit 1)`;

export async function currentSeason(q: Q): Promise<string | null> {
  return (await q.query<{ id: string | null }>(`select ${CURRENT_SEASON_SQL}::text as id`)).rows[0]?.id ?? null;
}

// A team's season (null: none).
export async function seasonOf(q: Q, teamId: string): Promise<string | null> {
  return (await q.query<{ p: string | null }>("select program_id::text as p from teams where id = $1", [teamId])).rows[0]?.p ?? null;
}

export type TeamSeason = { id: string; name: string; startsOn: string | null; endsOn: string | null; teams: number };
// Thunder's Seasons to show on the Teams card: those with teams, and any not over yet; newest first.
export async function teamSeasons(q: Q, today: string): Promise<TeamSeason[]> {
  const r = await q.query<TeamSeason>(
    `select p.id::text, p.name, p.starts_on::text as "startsOn", p.ends_on::text as "endsOn",
            (select count(*)::int from teams t where t.program_id = p.id) as teams
       from player_programs p
      where p.org = 'thunder' and p.kind = 'Season'
        and (exists (select 1 from teams t where t.program_id = p.id) or p.ends_on is null or p.ends_on >= $1::date)
      order by coalesce(p.starts_on, p.reg_opens) desc, p.id desc`,
    [today],
  );
  return r.rows;
}
