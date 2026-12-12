import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { officialPayReport } from "./official-pay-report";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string): SessionUser =>
  ({ coachId, firstName: "P", lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;

describe("Officials' Pay by date", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("a host's staff see every gym's dates, a Center's staff only theirs, nobody else any", async () => {
    const one = async (sql: string, v: unknown[] = []) => (await db.pool.query<{ id: string }>(sql, v)).rows[0].id;
    for (const id of ["5550701", "5550702", "5550703", "5550704", "5550705", "5550706"])
      await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ($1, 'P', $2, $3)", [id, `L${id}`, `423${id}`]);
    const [dirr, gate, coach, ann, bo, cdir] = ["5550701", "5550702", "5550703", "5550704", "5550705", "5550706"];
    await db.pool.query("insert into organizations (slug, name, short_name, kind) values ('host', 'Host', 'Host', 'Organization'), ('other', 'Other', 'Other', 'Organization'), ('refs', 'Refs', 'Refs', 'Organization')");
    await db.pool.query("insert into org_role_types (org, role) values ('host', 'Director'), ('other', 'Director') on conflict do nothing");
    await db.pool.query("insert into org_features (org, feature, source, turned_on_by) values ('host', 'court-centers', 'comp', 't')");
    await grant(db.pool, `${dirr} host Director`);
    await db.pool.query(`insert into director_areas (coach_id, org, area, granted_by) values ('${dirr}', 'host', 'gate', 't')`);
    await db.pool.query(`insert into org_officials (org, coach_id, added_by, level) values ('refs', '${ann}', 't', 'Certified'), ('refs', '${bo}', 't', 'Student')`);
    const center = await one("insert into org_centers (org, name, created_by) values ('host', 'North', 't') returning id::text");
    await db.pool.query("insert into org_center_staff (center_id, coach_id, role, granted_by) values ($1, $2, 'gate', 't')", [center, gate]);
    await db.pool.query("insert into org_center_directors (center_id, coach_id, granted_by) values ($1, $2, 't')", [center, cdir]);
    const north = await one("insert into gyms (name, org, center_id) values ('North Gym', 'host', $1) returning id::text", [center]);
    const south = await one("insert into gyms (name, org) values ('South Gym', 'host') returning id::text");
    const far = await one("insert into gyms (name, org) values ('Far Gym', 'other') returning id::text");
    const prog = await one(
      `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
       values ('League', 'Winter', '2026-12-05', '2027-02-28', '2026-10-01', '2026-12-31', 't', 't') returning id::text`,
    );
    const div = await one(`insert into scenic_divisions (program_id, gender, grade_low, grade_high) values (${prog}, 'Boys', 4, 5) returning id::text`);
    await db.pool.query(
      `insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, created_by, updated_by)
       select '5B T' || n, 'Boys', 5, 5, 'COMP', '${coach}', 't', 't' from generate_series(1, 6) n`,
    );
    await db.pool.query(`insert into scenic_grade_groups (division_id, grade, level) values (${div}, 5, 'COMP')`);
    await db.pool.query("insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups");
    await db.pool.query(`insert into scenic_registrations (program_id, team_id, pool_id, registered_by) select ${prog}, t.id, (select id from scenic_pools), 't' from scenic_teams t`);
    const t = (await db.pool.query<{ id: string }>("select id::text from scenic_teams order by id")).rows.map((x) => x.id);
    for (const d of ["2026-12-05", "2026-12-06", "2026-12-12"])
      await db.pool.query("insert into scenic_published_schedules (program_id, day, level, published_by, published_at) values ($1, $2, 'COMP', 't', now())", [prog, d]);
    const game = (day: string, gym: string, a: number, b: number) =>
      one(
        `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side, court_key, starts)
         values ($1, $2, $3, $4, $5, 't', 'a', $6, '10:00') returning id::text`,
        [prog, div, day, t[a], t[b], `o${gym}-gym`],
      );
    const g1 = await game("2026-12-05", north, 0, 1);
    const g2 = await game("2026-12-06", south, 0, 2); // the next day: its own date
    await game("2026-12-05", south, 2, 3); // nobody down
    const g4 = await game("2026-12-05", far, 4, 5); // another organization's gym
    const g5 = await game("2026-12-12", north, 0, 4); // the next week, still to come
    const ref = (m: string, pos: number, who: string, response: string | null) =>
      db.pool.query("insert into game_officials (matchup_id, position, officials_org, coach_id, assigned_by, response) values ($1, $2, 'refs', $3, 't', $4)", [m, pos, who, response]);
    await ref(g1, 1, ann, "yes");
    await ref(g1, 2, bo, null); // no rate for Students
    await ref(g2, 1, ann, "yes");
    await ref(g2, 2, bo, "no"); // can't make it
    await ref(g4, 1, ann, "yes");
    await ref(g5, 1, ann, null);
    await db.pool.query("insert into league_official_pay (program_id, level, cents, set_by) values ($1, 'Certified', 3000, 't')", [prog]);

    const now = new Date("2026-12-10T17:00:00Z");
    const all = (await officialPayReport(db.pool, person(dirr), "host", now))!;
    expect(all.map((w) => [w.day, w.toCome, w.games, w.nobody, w.owed, w.unpriced])).toEqual([
      ["2026-12-12", true, 1, 0, 3000, 0],
      ["2026-12-06", false, 1, 0, 3000, 0],
      ["2026-12-05", false, 2, 1, 3000, 1],
    ]);
    expect(all[2].officials.map((o) => [o.id, o.games, o.owed, o.unpriced])).toEqual([[ann, 1, 3000, 0], [bo, 1, 0, 1]]);
    expect(all[2].officials[0].lines).toEqual([{ gym: "North Gym", games: 1, cents: 3000 }]);
    expect(all[2].officials[0]).toMatchObject({ cell: `423${ann}`, email: null }); // their contact, to open on the report
    expect(all[1].officials.map((o) => o.id)).toEqual([ann]); // Bo can't make Dec 6
    expect(all[2].gyms).toEqual([{ name: "North Gym", games: 1, owed: 3000 }, { name: "South Gym", games: 1, owed: 0 }]);

    // A Center's Gate Staff and Director: only the Center's gym.
    for (const id of [gate, cdir]) {
      const mine = (await officialPayReport(db.pool, person(id), "host", now))!;
      expect(mine.map((w) => [w.day, w.games, w.owed])).toEqual([["2026-12-12", 1, 3000], ["2026-12-05", 1, 3000]]);
      expect(mine[1].gyms.map((g) => g.name)).toEqual(["North Gym"]);
    }
    // A coach, an official, or another organization's: nothing.
    expect(await officialPayReport(db.pool, person(coach), "host", now)).toBeNull();
    expect(await officialPayReport(db.pool, person(ann), "host", now)).toBeNull();
    expect(await officialPayReport(db.pool, person(dirr), "other", now)).toBeNull();
    expect(await officialPayReport(db.pool, person(gate), "other", now)).toBeNull();
  }, 120_000);
});
