// Followers on each team (Earl, Dec 20): every device that is the team's staff, a family on it, or following it (☆)
// counts once. Each device keeps a random id (app/FollowReport.tsx reports its teams at most once a day, or when they
// change); only a hash of that id is stored, never a name, cell or email. Who is staff or family comes from the
// session on the server (lib/my-league-teams.ts), never from the device. A device not seen for 60 days stops counting.
import { createHash } from "node:crypto";
import type { Queryable } from "./sql";
import { myTeamsAnywhere } from "./my-league-teams";

export const FOLLOW_DAYS = 60;
const MAX_TEAMS = 30;

export type FollowReport = { device: string; teams: string[] };
export type FollowerCount = { total: number; staff: number; family: number; follow: number };

// What a device sends: its id and the teams it follows. Anything else is refused.
export function parseFollowReport(body: unknown): FollowReport | null {
  if (!body || typeof body !== "object") return null;
  const { device, teams } = body as { device?: unknown; teams?: unknown };
  if (typeof device !== "string" || !/^[A-Za-z0-9-]{16,64}$/.test(device)) return null;
  if (!Array.isArray(teams) || teams.length > MAX_TEAMS) return null;
  if (!teams.every((t) => typeof t === "string" && /^\d{1,18}$/.test(t))) return null;
  return { device, teams: [...new Set(teams as string[])] };
}

const hashOf = (device: string) => createHash("sha256").update(`team-followers:${device}`).digest("hex");

// Record a device's teams: the ones it follows, plus (logged in) the teams its person is on as staff or family. Teams
// it no longer has are dropped. Only real, non-DEV League teams are kept. One statement, so two reports at once can't
// leave a mix.
export async function recordFollows(q: Pick<Queryable, "query">, r: FollowReport & { coachId: string | null }, now: Date): Promise<void> {
  const kinds = new Map<string, "staff" | "family" | "follow">(r.teams.map((t) => [t, "follow"]));
  if (r.coachId) {
    for (const m of await myTeamsAnywhere(q, r.coachId, now)) {
      const k = m.kind === "coach" ? "staff" : "family";
      if (k === "staff" || kinds.get(m.id) !== "staff") kinds.set(m.id, k);
    }
  }
  const ids = [...kinds.keys()].slice(0, MAX_TEAMS * 2);
  await q.query(
    `with wanted as (
       select t.id, k.kind from unnest($2::bigint[], $3::text[]) as k(id, kind) join scenic_teams t on t.id = k.id
        where t.name not like '%(DEV)'
     ),
     gone as (delete from team_followers f where f.device = $1 and f.team_id <> all (select id from wanted))
     insert into team_followers (device, team_id, kind, seen_at)
     select $1, id, kind, $4 from wanted
     on conflict (device, team_id) do update set kind = excluded.kind, seen_at = excluded.seen_at`,
    [hashOf(r.device), ids, ids.map((i) => kinds.get(i)!), now],
  );
}

// Each team's followers (devices seen in the last 60 days), split by why they count.
export async function followerCounts(q: Pick<Queryable, "query">, teamIds: string[], now: Date): Promise<Record<string, FollowerCount>> {
  const ids = [...new Set(teamIds.filter((t) => /^\d{1,18}$/.test(t)))];
  if (!ids.length) return {};
  const r = await q.query<{ team: string; kind: string; n: number }>(
    `select team_id::text as team, kind, count(*)::int as n from team_followers
      where team_id = any($1::bigint[]) and seen_at >= $2::timestamptz - make_interval(days => $3)
      group by team_id, kind`,
    [ids, now, FOLLOW_DAYS],
  );
  const out: Record<string, FollowerCount> = {};
  for (const x of r.rows) {
    const c = (out[x.team] ??= { total: 0, staff: 0, family: 0, follow: 0 });
    c[x.kind as "staff" | "family" | "follow"] += x.n;
    c.total += x.n;
  }
  return out;
}

// One team's followers when it plays in more than one League (each its own League team): each device once, counted
// as staff before family before follower. For the team's own page.
export async function teamFollowers(q: Pick<Queryable, "query">, teamIds: string[], now: Date): Promise<FollowerCount> {
  const out: FollowerCount = { total: 0, staff: 0, family: 0, follow: 0 };
  const ids = [...new Set(teamIds.filter((t) => /^\d{1,18}$/.test(t)))];
  if (!ids.length) return out;
  const r = await q.query<{ kind: string; n: number }>(
    `select kind, count(*)::int as n from (
       select distinct on (device) device, kind from team_followers
        where team_id = any($1::bigint[]) and seen_at >= $2::timestamptz - make_interval(days => $3)
        order by device, case kind when 'staff' then 0 when 'family' then 1 else 2 end
     ) x group by kind`,
    [ids, now, FOLLOW_DAYS],
  );
  for (const x of r.rows) {
    out[x.kind as "staff" | "family" | "follow"] += x.n;
    out.total += x.n;
  }
  return out;
}
