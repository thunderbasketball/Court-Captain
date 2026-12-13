// The rules of the Leagues a team plays in (SPEC.md section 13), for its team page, My teams, the public League page and
// the Season Guide: each current League it's registered in (not taken out) that has rules, with where they open
// (lib/rules-link.ts). Rules are public (anyone may read them), so no login is checked here.
import { rulesHref } from "./rules-link";
import type { Queryable } from "./sql";
import { easternDate } from "./time";

export type LeagueRules = { id: string; name: string; href: string };
// A League the team plays in now: its id, name, whose it is, and where its rules open (null: none added).
export type TeamLeague = { id: string; name: string; org: string; href: string | null; teamId?: string }; // teamId: its team in that League (its standings)
type Kind = "thunder" | "org" | "league"; // Thunder's team, another organization's team, or the League team itself
const COL: Record<Kind, string> = { thunder: "t.thunder_team_id", org: "t.org_team_id", league: "t.id" };

// Each current League the team is registered in (not taken out), by name: for its team page's League links.
export async function teamLeagues(q: Pick<Queryable, "query">, kind: Kind, teamIds: string[], now: Date): Promise<Record<string, TeamLeague[]>> {
  const ids = teamIds.filter((x) => /^\d{1,18}$/.test(x));
  if (!ids.length) return {};
  const r = await q.query<{ team: string; lt: string; id: string; name: string; org: string; page: boolean; url: string | null; pdf: boolean }>(
    `select distinct ${COL[kind]}::text as team, t.id::text as lt, p.id::text, p.name, p.org, p.rules_md is not null as page, p.rules_url as url, p.rules is not null as pdf
       from scenic_teams t join scenic_registrations g on g.team_id = t.id and g.removed_by is null
       join scenic_programs p on p.id = g.program_id and p.kind = 'League' and p.ends_on >= $2::date
      where ${COL[kind]} = any($1::bigint[])
      order by p.name`,
    [ids, easternDate(now)],
  );
  const out: Record<string, TeamLeague[]> = {};
  for (const x of r.rows) (out[x.team] ??= []).push({ id: x.id, name: x.name, org: x.org, href: rulesHref(x), teamId: x.lt });
  return out;
}

// Only those with rules, as links (📖 League rules).
export async function teamRules(q: Pick<Queryable, "query">, kind: Kind, teamIds: string[], now: Date): Promise<Record<string, LeagueRules[]>> {
  const all = await teamLeagues(q, kind, teamIds, now);
  return Object.fromEntries(
    Object.entries(all)
      .map(([team, list]) => [team, list.flatMap((l) => (l.href ? [{ id: l.id, name: l.name, href: l.href }] : []))] as const)
      .filter(([, list]) => list.length),
  );
}

// Where each of these programs' rules open (only those with rules), for the public views built from programs.
export async function programRules(q: Pick<Queryable, "query">, ids: string[]): Promise<Map<string, string>> {
  const list = [...new Set(ids.filter((x) => /^\d{1,18}$/.test(x)))];
  if (!list.length) return new Map();
  const r = await q.query<{ id: string; page: boolean; url: string | null; pdf: boolean }>(
    `select id::text, rules_md is not null as page, rules_url as url, rules is not null as pdf from scenic_programs
      where id = any($1::bigint[]) and (rules_md is not null or rules_url is not null or rules is not null)`,
    [list],
  );
  return new Map(r.rows.map((x) => [x.id, rulesHref(x)!]));
}
