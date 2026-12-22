// A Season's team levels (Earl, Dec 21; player_programs.team_levels, 278): Winter's REC and COMP, Spring's Local,
// Regional and National. A team picks one of its Season's levels, and its fee is the Season's fee of the same name.
// Scenic City's League knows only REC and COMP: teams.level keeps that (REC for any other level; Spring events are
// open to any level) and teams.season_level any other level.
import type { Queryable } from "./sql";

type Q = Pick<Queryable, "query">;

export const DEFAULT_LEVELS = ["REC", "COMP"] as const;
const LEAGUE = new Set<string>(DEFAULT_LEVELS);

// The team's level as people see it (SQL, on a `teams` row named t).
export const TEAM_LEVEL_SQL = "coalesce(t.season_level, t.level)";

// A Season's levels, in its order (REC and COMP when it has no Season, or isn't one).
export async function seasonLevels(q: Q, season: string | null): Promise<string[]> {
  if (!season) return [...DEFAULT_LEVELS];
  const r = await q.query<{ l: string[] }>("select team_levels as l from player_programs where id::text = $1", [season]);
  return r.rows[0]?.l?.length ? r.rows[0].l : [...DEFAULT_LEVELS];
}

// The level picked, as one of the Season's (matched without case): what's stored. Null when it isn't one of them.
export function pickLevel(levels: string[], v: unknown): { shown: string; level: "REC" | "COMP"; seasonLevel: string | null } | null {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  const shown = levels.find((l) => l.toLowerCase() === s);
  if (!shown) return null;
  const up = shown.toUpperCase();
  return LEAGUE.has(up) ? { shown: up, level: up as "REC" | "COMP", seasonLevel: null } : { shown, level: "REC", seasonLevel: shown };
}

// The Season's fee for a level: the fee of the same name (none: null, e.g. Winter's one fee for every team).
export async function feeForLevel(q: Q, season: string | null, level: string): Promise<string | null> {
  if (!season) return null;
  const r = await q.query<{ id: string }>(
    "select id::text from program_fee_levels where program_id::text = $1 and lower(name) = lower($2) order by position limit 1",
    [season, level],
  );
  return r.rows[0]?.id ?? null;
}

// After a Season's fees are saved again (they're replaced): its teams' fees follow their levels by name.
export async function relinkTeamFees(q: Q, season: string): Promise<void> {
  await q.query(
    `update teams t set fee_level_id = (select l.id from program_fee_levels l where l.program_id = t.program_id
                                           and lower(l.name) = lower(${TEAM_LEVEL_SQL}) order by l.position limit 1)
      where t.program_id::text = $1`,
    [season],
  );
}

// The levels typed on a Season's form ("Local, Regional, National"): 1 to 6, each up to 20 letters, numbers and
// spaces, none twice; REC and COMP in capitals. A message when something's wrong.
export function cleanSeasonLevels(v: unknown): string[] | string {
  const list = (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [])
    .map((x) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim() : ""))
    .filter(Boolean)
    .map((x) => (LEAGUE.has(x.toUpperCase()) ? x.toUpperCase() : x));
  if (!list.length || list.length > 6) return "Give the Season 1 to 6 levels, like REC, COMP.";
  const bad = list.find((x) => x.length > 20 || !/^[A-Za-z0-9][A-Za-z0-9 ]*$/.test(x));
  if (bad) return `Level "${bad}": up to 20 letters, numbers and spaces.`;
  const seen = new Set<string>();
  for (const x of list) {
    if (seen.has(x.toLowerCase())) return `${x} is listed twice.`;
    seen.add(x.toLowerCase());
  }
  return list;
}
