// Tracked team registration links (Earl, Dec 27; migration 303): /r/<event>/<source>, e.g.
// /r/2027-SC-March-Shootout/website. Each open is counted per day; the source is remembered on that phone for 30 days,
// and a new team registered after it is tagged with it (scenic_registrations.source). Teams already in the app that
// register count only as opens.
import type { Queryable } from "./sql";
import { findEvent } from "./event-link";
import { easternDate } from "./time";
import { cleanSource } from "./tryout-signup";
export { cleanSource } from "./tryout-signup";

// The words shown ready to copy on each event; any other short word works too (/r/<event>/church-flyer).
export const REG_SOURCES = ["website", "facebook", "instagram", "x", "email", "text", "flyer"] as const;
export const regSourceCookie = (programId: string) => `cc_reg_from_${programId}`;

export type RegEvent = { id: string; name: string; startsOn: string | null };

// The event named in a link (its name, or its number), or null.
export async function findRegEvent(q: Pick<Queryable, "query">, param: string): Promise<RegEvent | null> {
  if (typeof param !== "string" || param.length > 120) return null;
  const list = (await q.query<RegEvent>("select id::text, name, starts_on::text as \"startsOn\" from scenic_programs order by starts_on desc nulls last, id desc")).rows;
  return findEvent(list, param) ?? null;
}

// A tracked link opened: counted for its event (a word that isn't a source just opens the page).
export async function countRegClick(q: Pick<Queryable, "query">, programId: string, source: unknown, now: Date): Promise<string | null> {
  const s = cleanSource(source);
  if (!s || !/^\d{1,18}$/.test(programId)) return null;
  await q.query(
    `insert into registration_link_clicks (program_id, source, day, n) values ($1, $2, $3::date, 1)
     on conflict (program_id, source, day) do update set n = registration_link_clicks.n + 1`,
    [programId, s, easternDate(now)],
  );
  return s;
}

export type RegSourceCount = { source: string; opens: number; teams: number };
// Opens and new teams per source for one event (its staff only: the caller checks), most teams first.
export async function regSourceCounts(q: Pick<Queryable, "query">, programId: string): Promise<RegSourceCount[]> {
  const r = await q.query<RegSourceCount>(
    `select source, coalesce(sum(opens), 0)::int as opens, coalesce(sum(teams), 0)::int as teams from (
       select source, n as opens, 0 as teams from registration_link_clicks where program_id = $1
       union all
       select source, 0, 1 from scenic_registrations where program_id = $1 and source is not null
     ) x group by source order by teams desc, opens desc, source`,
    [programId],
  );
  return r.rows;
}

// Every event's counts at once (for the Programs card).
export async function regSourceCountsAll(q: Pick<Queryable, "query">, programIds: string[]): Promise<Map<string, RegSourceCount[]>> {
  const out = new Map<string, RegSourceCount[]>();
  if (!programIds.length) return out;
  const r = await q.query<RegSourceCount & { program: string }>(
    `select program::text, source, coalesce(sum(opens), 0)::int as opens, coalesce(sum(teams), 0)::int as teams from (
       select program_id as program, source, n as opens, 0 as teams from registration_link_clicks where program_id = any($1::bigint[])
       union all
       select program_id, source, 0, 1 from scenic_registrations where program_id = any($1::bigint[]) and source is not null
     ) x group by program, source order by program, teams desc, opens desc, source`,
    [programIds],
  );
  for (const row of r.rows) {
    const { program, ...c } = row;
    out.set(program, [...(out.get(program) ?? []), c]);
  }
  return out;
}

// Tags newly registered teams with the link they came through.
export async function tagRegSource(q: Pick<Queryable, "query">, programId: string, teamIds: string[], source: unknown) {
  const s = cleanSource(source);
  if (!s || !teamIds.length) return;
  await q.query("update scenic_registrations set source = $3 where program_id = $1 and team_id = any($2::bigint[]) and source is null", [programId, teamIds, s]);
}
