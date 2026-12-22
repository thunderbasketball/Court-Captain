// Spring rosters, step 1 (Earl, Dec 22): each Season has its own players (Winter: registrations; Spring: tryout sign-ups),
// roster board and "one team" rule; Spring teams rate and mark ⭐ Interested on Spring tryout players only.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { addPlayers, allRosterBoards, listRoster, movePlayer, rosterBoard, rosterCandidates } from "./rosters";
import { listEvaluations, playerEvaluations, saveEvaluation } from "./evaluations";
import { createTestDb } from "./testing/db";

const person = (coachId: string, firstName: string, isDirector = false): SessionUser => ({
  coachId,
  firstName,
  lastName: "X",
  isDirector,
  isCoach: true,
  requestPending: false,
  hasThunderRole: true,
});
const director = person("9913694", "Earl", true);
const head = person("5550001", "Hank"); // Head Coach of Spring's 4G Spring

describe("Season rosters", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const deps = () => ({ pool: db.pool, now: () => new Date("2026-12-22T17:00:00Z") });
  let winter = "";
  let spring = "";
  let wTeam = "";
  let sTeam = "";
  let sTeam2 = "";
  let came = ""; // Ava's Spring tryout sign-up: came to a tryout
  let missed = ""; // Bea's: didn't come

  beforeEach(async () => {
    await db.reset();
    await db.pool.query(`insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Hank', 'X', '4235550001')`);
    const season = async (name: string, starts: string) =>
      (
        await db.pool.query<{ id: string }>(
          "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by, tryouts) values ('thunder', 'Season', $1, '2026-09-01', $2, 'x', true) returning id::text",
          [name, starts],
        )
      ).rows[0].id;
    winter = await season("Winter 26/27", "2026-12-01");
    spring = await season("Spring 2027", "2027-03-01");
    const team = async (name: string, program: string, level = "REC") =>
      (
        await db.pool.query<{ id: string }>(
          "insert into teams (name, gender, grades, grade_sort, level, created_by, program_id) values ($1, 'Girls', '{4}', 4, $3, 'x', $2) returning id::text",
          [name, program, level],
        )
      ).rows[0].id;
    wTeam = await team("4G Winter", winter);
    sTeam = await team("4G Spring", spring);
    sTeam2 = await team("4G Spring Two", spring, "COMP");
    await db.pool.query("insert into team_staff (team_id, coach_id, role, added_by) values ($1, '5550001', 'HeadCoach', 'x')", [sTeam]);
    // Winter: a TeamSnap registration (no Season: the current one, Winter).
    await db.pool.query(
      `insert into registrations (registrant_id, registration_id, first_name, last_name, gender, grade, grade_sort, program, raw, imported_at, imported_by, parent1_first, parent1_cell)
       values ('r1', 'r1', 'Ava', 'Zed', 'Girls', '4', 4, 'x', '{}', now(), 'x', 'Pat', '4235551111')`,
    );
    // Spring: two tryout sign-ups (Ava again, and Bea); Ava came to the tryout.
    const signup = async (first: string, last: string) =>
      (
        await db.pool.query<{ id: string }>(
          `insert into tryout_signups (program_id, first_name, last_name, gender, grade, birthdate, school, parent_name, parent_cell, parent_email)
           values ($1, $2, $3, 'Girls', '4', '2016-05-01', 'School', 'Pat Zed', '4235551111', 'pat@example.com') returning id::text`,
          [spring, first, last],
        )
      ).rows[0].id;
    came = `tryout-${await signup("Ava", "Zed")}`;
    missed = `tryout-${await signup("Bea", "Young")}`;
    const ev = (
      await db.pool.query<{ id: string }>(
        `insert into events (name, kind, starts_at, location, genders, grades, created_by, program_id)
         values ('Tryouts – Girls 4th', 'Tryouts', '2027-01-31T18:00:00Z', 'Action Church', '{Girls}', '{4}', 'x', $1) returning id::text`,
        [spring],
      )
    ).rows[0].id;
    await db.pool.query(
      `insert into event_attendees (event_id, registrant_id, first_name, last_name, gender, grade, grade_sort, status)
       values ($1, $2, 'Ava', 'Zed', 'Girls', '4', 4, 'here'), ($1, $3, 'Bea', 'Young', 'Girls', '4', 4, 'unknown')`,
      [ev, came, missed],
    );
  });

  it("each Season's board: its own teams and players; Spring's are its tryout sign-ups, with ✓ for those who came", async () => {
    const w = (await rosterBoard(deps(), director, "Girls", "4"))!; // the current Season: Winter
    expect(w.teams.map((t) => t.name)).toEqual(["4G Winter"]);
    expect(w.unrostered.map((p) => [p.registrantId, p.tried])).toEqual([["r1", null]]);
    const s = (await rosterBoard(deps(), director, "Girls", "4", spring))!;
    expect(s.teams.map((t) => t.name)).toEqual(["4G Spring Two", "4G Spring"]);
    expect(s.unrostered.map((p) => [p.registrantId, p.tried])).toEqual([
      [missed, false],
      [came, true],
    ]);
    expect(await rosterBoard(deps(), director, "Girls", "4", "x")).toBeNull();
    expect(await rosterBoard(deps(), head, "Girls", "4", spring)).toBeNull(); // Directors of Programs only
    const all = (await allRosterBoards(deps(), director, spring))!;
    expect(all.map((b) => [b.grade, b.unrostered.length, b.teams.length])).toEqual([["4", 2, 2]]);
  });

  it("a Spring team takes only Spring tryout players; a Winter team only Winter's; on a Winter team, still free in Spring", async () => {
    expect(await addPlayers(deps(), director, sTeam, ["r1"])).toMatchObject({ ok: false, message: expect.stringContaining("tryouts") });
    expect(await addPlayers(deps(), director, wTeam, [came])).toMatchObject({ ok: false });
    expect(await movePlayer(deps(), director, "r1", sTeam, null)).toMatchObject({ ok: false });
    expect(await addPlayers(deps(), director, wTeam, ["r1"])).toEqual({ ok: true, added: 1 });
    // Ava is on a Winter team, and still free for Spring (her Spring sign-up is her own).
    expect((await rosterBoard(deps(), director, "Girls", "4", spring))!.unrostered.map((p) => p.registrantId)).toContain(came);
    expect((await rosterCandidates(deps(), director, sTeam)).map((c) => c.registrantId).sort()).toEqual([came, missed].sort());
    expect(await movePlayer(deps(), director, came, sTeam, null)).toEqual({ ok: true });
    const roster = (await listRoster(deps(), director, sTeam))!;
    expect(roster).toMatchObject([{ registrantId: came, firstName: "Ava", registered: true, parents: [{ name: "Pat Zed", cell: "4235551111" }] }]);
    // A 2nd Spring team only with the Director's OK.
    expect(await addPlayers(deps(), director, sTeam2, [came])).toMatchObject({ ok: false, message: expect.stringContaining("Confirm") });
    expect(await addPlayers(deps(), director, sTeam2, [came], true)).toEqual({ ok: true, added: 1 });
    // Moving within Spring leaves only Spring teams; her Winter team stays.
    expect(await movePlayer(deps(), director, came, null)).toEqual({ ok: true });
    expect((await db.pool.query("select registrant_id from team_players order by 1")).rows).toEqual([{ registrant_id: "r1" }]);
  });

  it("Spring coaches rate and mark ⭐ Interested on Spring tryout players only; the board shows who's Interested", async () => {
    const cards = (await listEvaluations(deps(), head, sTeam))!;
    expect(cards.map((c) => [c.registrantId, c.tried]).sort()).toEqual([[came, true], [missed, false]].sort());
    expect(await saveEvaluation(deps(), head, sTeam, "r1", { interested: true })).toMatchObject({ ok: false });
    expect(await saveEvaluation(deps(), head, sTeam, missed, { interested: true, score: 4 })).toMatchObject({ ok: true });
    const s = (await rosterBoard(deps(), director, "Girls", "4", spring))!;
    expect(s.unrostered.find((p) => p.registrantId === missed)).toMatchObject({ interested: ["4G Spring"] });
    // The Director's card for a Spring player: Spring teams only.
    expect((await playerEvaluations(deps(), director, missed))!.map((t) => t.teamName).sort()).toEqual(["4G Spring", "4G Spring Two"]);
    expect((await playerEvaluations(deps(), director, "r1"))!.map((t) => t.teamName)).toEqual(["4G Winter"]);
    // Winter's team still rates Winter's registrations.
    expect((await listEvaluations(deps(), director, wTeam))!.map((c) => c.registrantId)).toEqual(["r1"]);
  });
});
