// Officials per game (Earl, Dec 9): each officials group sets how many officials (1 to 3) a game of each grade takes, for
// the League games and scrimmages it covers (migration 261: official_crew_sizes, read by the officiated_games view through
// crew_size). A grade it hasn't set keeps the rule from before: K and 1st (and Pre-K) 1, every other grade 2. CourtGames
// keep the number the organization picks for each game.
import type { SessionUser } from "./auth/service";
import { isOrgSlug } from "./orgs";
import { orgHasArea } from "./org-admin";
import { hasFeature } from "./features";
import { schedulesGames } from "./officiating";
import type { Queryable } from "./sql";
import { isProgramsDirector } from "./scenic-programs";
import { easternDate } from "./time";
import {
  CREW_GRADES,
  crewInput,
  defaultCrew,
  gradeName,
  type CrewRow,
} from "./official-crew-shared";

export {
  CREW_GRADES,
  MAX_CREW,
  crewInput,
  defaultCrew,
  gradeName,
  type CrewRow,
} from "./official-crew-shared";

// Saved numbers (a group's or a League's) as a row per grade: its own, else the standard, with who set it.
function rows(
  set: { grade: number; officials: number; set_by: string }[],
  floor: (grade: number) => number,
): CrewRow[] {
  const by = new Map(set.map((x) => [Number(x.grade), x]));
  return CREW_GRADES.map((grade) => {
    const x = by.get(grade);
    return {
      grade,
      officials: x ? Number(x.officials) : defaultCrew(grade),
      standard: defaultCrew(grade),
      setBy: x?.set_by ?? null,
      floor: floor(grade),
    };
  });
}

// The group's number for every grade (its own, else the standard), with who set it and the fewest it may pick.
export async function crewSizes(
  q: Pick<Queryable, "query">,
  officialsOrg: string,
  now: Date,
): Promise<CrewRow[]> {
  const [r, floor] = await Promise.all([
    q.query<{ grade: number; officials: number; set_by: string }>(
      "select grade, officials, set_by from official_crew_sizes where officials_org = $1",
      [officialsOrg],
    ),
    crewFloor(q, officialsOrg, now),
  ]);
  return rows(r.rows, (g) => floor.get(g) ?? 1);
}

// The fewest officials a group may set for each grade: the highest minimum of the Leagues (not ended) whose gyms it
// officiates (each League's own, else the standard). None: 1.
export async function crewFloor(
  q: Pick<Queryable, "query">,
  officialsOrg: string,
  now: Date,
): Promise<Map<number, number>> {
  const r = await q.query<{ id: string }>(
    `select p.id::text from scenic_programs p
      where p.kind = 'League' and p.ends_on >= $2::date
        and exists (select 1 from gym_officials g where g.org = p.org and g.officials_org = $1)`,
    [officialsOrg, easternDate(now)],
  );
  const floor = new Map<number, number>();
  if (!r.rows.length) return floor;
  const mins = await programMinimums(
    q,
    r.rows.map((x) => x.id),
  );
  for (const grade of CREW_GRADES)
    floor.set(
      grade,
      Math.max(
        ...r.rows.map((p) => mins.get(p.id)?.get(grade) ?? defaultCrew(grade)),
      ),
    );
  return floor;
}

async function programMinimums(
  q: Pick<Queryable, "query">,
  ids: string[],
): Promise<Map<string, Map<number, number>>> {
  const r = await q.query<{ id: string; grade: number; officials: number }>(
    "select program_id::text as id, grade, officials from program_crew_minimums where program_id = any($1::bigint[])",
    [ids],
  );
  const out = new Map<string, Map<number, number>>();
  for (const x of r.rows) {
    if (!out.has(x.id)) out.set(x.id, new Map());
    out.get(x.id)!.set(Number(x.grade), Number(x.officials));
  }
  return out;
}

// A League's minimum for every grade (its own, else the standard), with who set it.
export async function programCrewMinimums(
  q: Pick<Queryable, "query">,
  programId: string,
): Promise<CrewRow[]> {
  const r = await q.query<{ grade: number; officials: number; set_by: string }>(
    "select grade, officials, set_by from program_crew_minimums where program_id = $1",
    [programId],
  );
  return rows(r.rows, () => 1);
}

// A League's minimums, for its Directors of Events only (null for anyone else).
export async function leagueCrewMinimums(
  q: Pick<Queryable, "query">,
  viewer: SessionUser,
  programId: unknown,
): Promise<CrewRow[] | null> {
  if (typeof programId !== "string" || !/^\d{1,18}$/.test(programId))
    return null;
  if (!(await isProgramsDirector(q as Queryable, viewer))) return null;
  return programCrewMinimums(q, programId);
}

// Sets a League's minimum for one grade (its Directors of Events); the standard number clears it.
export async function setProgramCrewMinimum(
  deps: { pool: Pick<Queryable, "query"> },
  viewer: SessionUser,
  programId: unknown,
  grade: unknown,
  officials: unknown,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (typeof programId !== "string" || !/^\d{1,18}$/.test(programId))
    return { ok: false, message: "That program no longer exists." };
  if (viewer.actingBy) return { ok: false, message: "View only." };
  if (!(await isProgramsDirector(deps.pool as Queryable, viewer)))
    return {
      ok: false,
      message: "Only a Scenic City Director of Events can do that.",
    };
  const v = crewInput(grade, officials);
  if (typeof v === "string") return { ok: false, message: v };
  const league = await deps.pool.query(
    "select 1 from scenic_programs where id = $1 and kind = 'League'",
    [programId],
  );
  if (!league.rowCount)
    return { ok: false, message: "That League no longer exists." };
  if (v.officials === defaultCrew(v.grade)) {
    await deps.pool.query(
      "delete from program_crew_minimums where program_id = $1 and grade = $2",
      [programId, v.grade],
    );
  } else {
    await deps.pool.query(
      `insert into program_crew_minimums (program_id, grade, officials, set_by, set_at) values ($1, $2, $3, $4, now())
       on conflict (program_id, grade) do update set officials = excluded.officials, set_by = excluded.set_by, set_at = now()`,
      [
        programId,
        v.grade,
        v.officials,
        `${viewer.firstName} ${viewer.lastName}`,
      ],
    );
  }
  return { ok: true };
}

// Who may tune them: the group's Admins and Directors of Officials (CourtCaptain staff count as Admins), on an
// organization that schedules officials on games.
export async function tunesCrew(
  q: Pick<Queryable, "query">,
  viewer: SessionUser,
  org: unknown,
): Promise<boolean> {
  if (!isOrgSlug(org) || !(await hasFeature(q, org, "officials"))) return false;
  return (
    (await orgHasArea(q, viewer.coachId, org, "officials")) &&
    (await schedulesGames(q, org))
  );
}

// Sets one grade's number; the standard number clears it (so a later change to the standard reaches it).
export async function setCrewSize(
  deps: { pool: Pick<Queryable, "query">; now: () => Date },
  viewer: SessionUser,
  officialsOrg: unknown,
  grade: unknown,
  officials: unknown,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (viewer.actingBy) return { ok: false, message: "View only." };
  if (!(await tunesCrew(deps.pool, viewer, officialsOrg)))
    return {
      ok: false,
      message:
        "Only the officials group's Admins or Director of Officials can do that.",
    };
  const v = crewInput(grade, officials);
  if (typeof v === "string") return { ok: false, message: v };
  // Never under a League's minimum (Earl, Dec 9).
  const floor =
    (await crewFloor(deps.pool, officialsOrg as string, deps.now())).get(
      v.grade,
    ) ?? 1;
  if (v.officials < floor)
    return {
      ok: false,
      message: `The League's minimum for ${gradeName(v.grade)} is ${floor} official${floor === 1 ? "" : "s"}.`,
    };
  if (v.officials === defaultCrew(v.grade)) {
    await deps.pool.query(
      "delete from official_crew_sizes where officials_org = $1 and grade = $2",
      [officialsOrg, v.grade],
    );
  } else {
    await deps.pool.query(
      `insert into official_crew_sizes (officials_org, grade, officials, set_by, set_at) values ($1, $2, $3, $4, now())
       on conflict (officials_org, grade) do update set officials = excluded.officials, set_by = excluded.set_by, set_at = now()`,
      [
        officialsOrg,
        v.grade,
        v.officials,
        `${viewer.firstName} ${viewer.lastName}`,
      ],
    );
  }
  return { ok: true };
}
