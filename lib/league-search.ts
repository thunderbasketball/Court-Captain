// League page search (Dec 7, preview A): teams by name, and players by their public name only ("Ava L.": first name and
// last initial, as public rosters show them). A full last name is never searched or sent, so the search shows nothing a
// public roster doesn't. Matching runs on the server and returns a few hits, so the page never carries every player.
import type { Queryable } from "./sql";

export type RosterName = { team: string; name: string; jersey: string | null };

const publicName = (first: string, last: string) => `${first.trim()} ${last.trim().charAt(0).toUpperCase()}.`.trim();

// Every player of the League's teams, as public names: a team's League roster once it's locked (its 1st game), else its
// roster now (Thunder's players, an organization's team's, or a League team's own).
export async function leagueRosterNames(q: Pick<Queryable, "query">, programId: string): Promise<RosterName[]> {
  type Row = { team: string; first: string; last: string; jersey: string | null };
  const live = await q.query<Row>(
    `with t as (
       select st.id, st.thunder_team_id, st.org_team_id
         from scenic_registrations r join scenic_teams st on st.id = r.team_id
        where r.program_id = $1 and r.removed_by is null
     )
     select t.id::text as team, p.first_name as first, p.last_name as last, u.number as jersey
       from t join team_players p on p.team_id = t.thunder_team_id
       left join team_uniforms u on u.team_id = p.team_id and u.registrant_id = p.registrant_id
     union all
     select t.id::text, p.first_name, p.last_name, p.jersey from t join org_team_players p on p.team_id = t.org_team_id
     union all
     select t.id::text, p.first_name, p.last_name, p.jersey from t join scenic_team_players p on p.team_id = t.id
      where t.org_team_id is null and t.thunder_team_id is null`,
    [programId],
  );
  const locked = await q.query<Row>(
    `select x.team_id::text as team, x.first_name as first, x.last_name as last, x.jersey
       from scenic_roster_snapshots s
       join scenic_snapshot_players x on x.program_id = s.program_id and x.team_id = s.team_id and x.removed_by is null
      where s.program_id = $1`,
    [programId],
  );
  const lockedTeams = new Set(locked.rows.map((r) => r.team));
  return [...live.rows.filter((r) => !lockedTeams.has(r.team)), ...locked.rows].map((r) => ({ team: r.team, name: publicName(r.first, r.last), jersey: r.jersey }));
}

// The words typed, each found in the text (any order, any case): "ava l" matches "Ava L.".
export function matches(text: string, words: string[]): boolean {
  const t = text.toLowerCase().replace(/\./g, "");
  return words.every((w) => t.includes(w));
}

export function searchWords(input: unknown): string[] | null {
  if (typeof input !== "string") return null;
  const s = input.trim().toLowerCase().replace(/\./g, "");
  if (s.length < 2 || s.length > 40) return null;
  return s.split(/\s+/).filter(Boolean).slice(0, 4);
}
