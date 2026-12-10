import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { gameDayReport, gymFlags, gymIndicators, gymLine, reportTiles, type ReportGame } from "./gameday-report";
import { hostFacilityReview } from "./official-review";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, firstName: string): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;

const game = (over: Partial<ReportGame>): ReportGame => ({
  id: "1",
  starts: "10:00",
  gymKey: "o1",
  gym: "Gym",
  court: "Main",
  home: "A",
  away: "B",
  homeScore: 30,
  awayScore: 20,
  forfeit: null,
  scoredBy: "Hal X",
  lag: 60,
  checkedIn: { home: true, away: true },
  lateIn: 0,
  confirmed: { home: true, away: true },
  officials: 2,
  needed: 2,
  saidNo: 0,
  ratings: [4, 5],
  technicals: 0,
  ejections: 0,
  ...over,
});

describe("Game Day Report: the counts", () => {
  it("a gym where everything got done is all set (a K-1st game needs only 1 official)", () => {
    const g = gymLine("o1", "Gym", [game({}), game({ id: "2", lag: 120 }), game({ id: "4", lag: 90, officials: 1, needed: 1 })]);
    expect(g).toMatchObject({ games: 3, scored: 3, avgLag: 90, maxLag: 120, teams: 6, teamsIn: 6, short: 0, rated: 3, average: 4.5 });
    expect(g.scorers).toEqual([{ name: "Hal X", games: 3 }]);
    expect(gymFlags(g)).toEqual([]);
  });
  it("flags missing scores, coaches not checked in, short officials, late scores and late check-ins; a forfeit needs no officials", () => {
    const g = gymLine("o1", "Gym", [
      game({ homeScore: null, awayScore: null, lag: null, scoredBy: null, checkedIn: { home: false, away: true } }),
      game({ id: "2", lag: 200, officials: 1, lateIn: 1 }),
      game({ id: "3", homeScore: null, awayScore: null, lag: null, forfeit: "away", officials: 0, ratings: [] }),
    ]);
    expect(g).toMatchObject({ scored: 2, forfeits: 1, lateScores: 1, short: 1, teamsIn: 5, rated: 2 });
    expect(gymFlags(g)).toEqual([
      "1 score missing",
      "1 of 6 teams not checked in",
      "1 game short of officials",
      "1 score entered 3+ hours after tip-off",
      "1 check-in after tip-off",
    ]);
  });
});

describe("Game Day Report: who sees what", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("the League's Admins see every gym, a host's staff only theirs, nobody else; from the first tip-off", async () => {
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550601', 'Olive', 'X', '4235550601'), ('5550602', 'Sam', 'X', '4235550602'),
         ('5550603', 'Dee', 'X', '4235550603'), ('5550604', 'Hank', 'X', '4235550604'), ('5550605', 'Ada', 'X', '4235550605'), ('5550606', 'Dot', 'X', '4235550606')`,
    );
    await db.pool.query("insert into organizations (slug, name, short_name, kind) values ('host', 'Host Rec', 'Host', 'Organization'), ('other', 'Other Rec', 'Other', 'Organization')");
    await db.pool.query("insert into org_role_types (org, role) values ('host', 'Owner'), ('host', 'Admin'), ('host', 'Director') on conflict do nothing");
    await grant(db.pool, "5550601 host Owner", "5550605 host Admin", "5550606 host Director", "5550603 scenic-city Admin");
    const gym = async (name: string, org: string) => (await db.pool.query<{ id: string }>("insert into gyms (name, org) values ($1, $2) returning id::text", [name, org])).rows[0].id;
    const hostGym = await gym("Host Gym", "host");
    const otherGym = await gym("Other Gym", "other");
    const prog = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter', '2026-12-05', '2027-02-28', '2026-10-01', '2026-12-31', 't', 't') returning id::text`,
      )
    ).rows[0].id;
    const div = (await db.pool.query<{ id: string }>(`insert into scenic_divisions (program_id, gender, grade_low, grade_high) values (${prog}, 'Boys', 4, 5) returning id::text`))
      .rows[0].id;
    await db.pool.query(
      `insert into scenic_teams (name, gender, grade_low, grade, level, coach_id, owner_coach_id, created_by, updated_by) values
         ('5B Aces', 'Boys', 5, 5, 'COMP', '5550604', '5550604', 't', 't'), ('5B Bolts', 'Boys', 5, 5, 'COMP', null, '5550602', 't', 't'),
         ('5B Cubs', 'Boys', 5, 5, 'COMP', null, '5550602', 't', 't')`,
    );
    await db.pool.query(`insert into scenic_grade_groups (division_id, grade, level) values (${div}, 5, 'COMP')`);
    await db.pool.query("insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups");
    await db.pool.query(`insert into scenic_registrations (program_id, team_id, pool_id, registered_by) select ${prog}, t.id, (select id from scenic_pools), 't' from scenic_teams t`);
    const [aces, bolts, cubs] = (await db.pool.query<{ id: string }>("select id::text from scenic_teams order by id")).rows.map((x) => x.id);
    const add = async (gymId: string, starts: string, extra = "", swap = false) =>
      (
        await db.pool.query<{ id: string }>(
          `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side, court_key, starts${extra ? ", score_a, score_b, scored_by, scored_at" : ""})
           values ($1, $2, '2026-12-05', $3, $4, 't', 'a', $5, $6${extra}) returning id::text`,
          [prog, div, aces, swap ? cubs : bolts, `o${gymId}-gym`, starts],
        )
      ).rows[0].id;
    // 10:00 AM at Host Gym, scored at 12:30 PM (150 minutes) with the Aces' coach checked in; 11:00 AM at Other Gym, no score.
    const g1 = await add(hostGym, "10:00", ", 40, 30, 'Hal X', '2026-12-05T17:30:00Z'");
    await add(otherGym, "11:00", "", true);
    await db.pool.query(
      `insert into coach_checkins (matchup_id, team_id, coach_id, role, checked_in_at, checked_in_by, checked_by_id) values ($1, $2, '5550604', 'HeadCoach', '2026-12-05T14:50:00Z', 'G', '5550601')`,
      [g1, aces],
    );
    const evening = new Date("2026-12-05T23:00:00Z");

    expect(await gameDayReport(db.pool, person("5550602", "Sam"), "scenic-city", evening)).toBeNull();
    expect(await gameDayReport(db.pool, person("5550602", "Sam"), "host", evening)).toBeNull();
    // Before the first tip-off (9:00 AM Eastern): nothing yet.
    expect(await gameDayReport(db.pool, person("5550603", "Dee"), "scenic-city", new Date("2026-12-05T14:00:00Z"))).toBeNull();

    const league = (await gameDayReport(db.pool, person("5550603", "Dee"), "scenic-city", evening))!;
    expect(league.day).toBe("2026-12-05");
    expect(league.gyms.map((g) => [g.name, g.games, g.scored, g.teamsIn])).toEqual([
      ["Host Gym", 1, 1, 1],
      ["Other Gym", 1, 0, 0],
    ]);
    expect(league.games[0]).toMatchObject({ home: "5B Aces", homeScore: 40, lag: 150, checkedIn: { home: true, away: false } });

    const host = (await gameDayReport(db.pool, person("5550601", "Olive"), "host", evening))!;
    expect(host.scope).toBe("host");
    expect(host.gyms.map((g) => g.name)).toEqual(["Host Gym"]);
    // Its Admins and Directors too, for both reports (Earl, Dec 10), only for their own organization.
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550606', 'host', 'gate', 't')");
    await db.pool.query("insert into official_ratings (matchup_id, coach_id, rating) values ($1, '5550604', 4)", [g1]);
    for (const id of ["5550601", "5550605", "5550606"]) {
      expect((await gameDayReport(db.pool, person(id, "Staff"), "host", evening))!.gyms.map((g) => g.name)).toEqual(["Host Gym"]);
      expect((await hostFacilityReview(db.pool, person(id, "Staff"), "host"))!.facilities.map((f) => f.name)).toEqual(["Host Gym"]);
      expect(await gameDayReport(db.pool, person(id, "Staff"), "other", evening)).toBeNull();
      expect(await hostFacilityReview(db.pool, person(id, "Staff"), "other")).toBeNull();
    }
    // A coach there isn't staff.
    expect(await gameDayReport(db.pool, person("5550604", "Hank"), "host", evening)).toBeNull();
    expect(await hostFacilityReview(db.pool, person("5550604", "Hank"), "host")).toBeNull();
    // Viewing as someone: never.
    expect(await gameDayReport(db.pool, { ...person("5550601", "Olive"), actingBy: { coachId: "1", name: "x" } }, "host", evening)).toBeNull();
    // A week later it's gone.
    expect(await gameDayReport(db.pool, person("5550603", "Dee"), "scenic-city", new Date("2026-12-13T17:00:00Z"))).toBeNull();
  }, 120_000);
});

describe("Game Day Report picture", () => {
  it("grades the League's tiles: 90%+ green, 75%+ amber, else red; officiating by its average; forfeits by how many", () => {
    const games = [
      game({ id: "1" }),
      game({ id: "2", lag: 240 }), // a late score
      game({ id: "3", checkedIn: { home: false, away: true }, confirmed: { home: false, away: false } }),
      game({ id: "4", forfeit: "away", homeScore: null, awayScore: null, lag: null, officials: 0, ratings: [] }),
    ];
    const tiles = reportTiles({ total: gymLine("all", "All gyms", games), games });
    const by = Object.fromEntries(tiles.map((t) => [t.label, [t.value, t.grade]]));
    expect(by["Scores in"]).toEqual(["100%", "good"]);
    expect(by["Scores on time"]).toEqual(["67%", "poor"]); // 2 of 3
    expect(by["Teams checked in"]).toEqual(["88%", "fair"]); // 7 of 8
    expect(by["Week confirmed"]).toEqual(["75%", "fair"]); // 6 of 8
    expect(by["Officials on every game"]).toEqual(["100%", "good"]); // the forfeit doesn't count
    expect(by["Officiating"]).toEqual(["4.50", "good"]);
    expect(by["Forfeits"]).toEqual(["1", "poor"]); // 25% of games
  });

  it("each gym's key indicators, graded the same way (Forfeits only when there were any)", () => {
    const g = gymLine("o1", "Gym", [game({ id: "1" }), game({ id: "2", lag: 240, checkedIn: { home: false, away: true } })]);
    expect(gymIndicators(g)).toEqual([
      { label: "Scores in", value: "2/2", grade: "good" },
      { label: "On time", value: "1/2", grade: "poor" },
      { label: "Checked in", value: "3/4", grade: "fair" },
      { label: "Confirmed", value: "4/4", grade: "good" },
      { label: "Officials", value: "2/2", grade: "good" },
      { label: "🦓", value: "4.50", grade: "good" },
    ]);
  });
});
