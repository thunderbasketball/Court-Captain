import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { createTestDb, grant } from "./testing/db";
import { HEADER, row } from "./testing/winter-registrations/fixtures";
import { importRegistrations } from "./testing/winter-registrations/import";
import { parseRegistrations } from "./testing/winter-registrations/parse";
import { createTeam, deleteTeam, personOptions, listTeams, teamName } from "./teams";
import { currentSeason, teamSeasons } from "./team-seasons";
import { advanceTeam, updateTeam } from "./teams";

const director: SessionUser = {
  coachId: "9913694",
  firstName: "Earl",
  lastName: "Epps",
  isDirector: true,
  isCoach: false,
  requestPending: false,
  hasThunderRole: true,
};
const coach: SessionUser = {
  ...director,
  coachId: "5550001",
  firstName: "Cal",
  lastName: "Coach",
  isDirector: false,
  isCoach: true,
};

describe("teamName", () => {
  it("uses the top grade, gender letter and head coach's last name", () => {
    expect(teamName("Girls", ["4"], "Epps")).toBe("4G Epps");
    expect(teamName("Girls", ["7", "8"], "Black")).toBe("8G Black");
    expect(teamName("Boys", ["K"], " Harper ")).toBe("KB Harper");
    expect(teamName("Boys", ["K", "10", "9"], "Lee")).toBe("10B Lee");
  });
});

describe("teams", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });

  const now = new Date("2026-10-28T12:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => now });

  beforeEach(async () => {
    await db.reset();
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values
         ('9913694', 'Earl', 'Epps', '4239913694'),
         ('5550001', 'Cal', 'Coach', '4235550001')`,
    );
    await grant(db.pool, "9913694 thunder Director");
    // Volunteer parents: Pat Test (Head Coach, cell 4235550000) and one with a bad cell.
    const csv = parseRegistrations(
      [
        HEADER,
        row({ rid: "1", coach: "Head Coach" }),
        row({ rid: "2", first: "Zed", coach: "Assistant Coach", cell: "423555" }),
        row({ rid: "3" }),
      ].join("\n"),
      { schoolYear: 2026 },
    );
    await importRegistrations(db.pool, csv, "Earl Epps", now);
  });

  it("teams belong to a season: + makes them in the current one, and names are unique within a season", async () => {
    const season = async (name: string, starts: string | null, opens: string) =>
      (
        await db.pool.query<{ id: string }>(
          "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by) values ('thunder', 'Season', $1, $2, $3, 'x') returning id::text",
          [name, opens, starts],
        )
      ).rows[0].id;
    const winter = await season("Winter 26/27", null, "2026-10-06");
    const spring = await season("Spring 2099", "2099-03-01", "2098-12-31"); // not started: not current
    expect(await currentSeason(db.pool)).toBe(winter);
    const a = await createTeam(deps(), director, { gender: "Girls", grades: ["4"], level: "REC", headCoach: "user:9913694" });
    expect(a).toMatchObject({ ok: true, name: "4G Epps" });
    // Spring's own 4G Epps: allowed beside Winter's (275), and Winter's next 4G Epps is numbered without touching it.
    await db.pool.query("insert into teams (name, gender, grades, grade_sort, level, created_by, program_id) values ('4G Epps', 'Girls', '{4}', 4, 'REC', 'x', $1)", [spring]);
    const b = await createTeam(deps(), director, { gender: "Girls", grades: ["4"], level: "COMP", headCoach: "user:9913694" });
    expect(b.ok).toBe(true);
    const names = await db.pool.query<{ name: string; s: string }>("select name, program_id::text as s from teams order by program_id, name");
    expect(names.rows.filter((r) => r.s === spring).map((r) => r.name)).toEqual(["4G Epps"]);
    const w = names.rows.filter((r) => r.s === winter).map((r) => r.name);
    expect(w).toHaveLength(2);
    expect(new Set(w).size).toBe(2);
    expect((await listTeams(deps(), director, spring)).map((t) => t.name)).toEqual(["4G Epps"]);
    expect(await listTeams(deps(), director, winter)).toHaveLength(2);
    expect((await teamSeasons(db.pool, "2026-12-21")).map((x) => [x.name, x.teams])).toEqual([
      ["Spring 2099", 1],
      ["Winter 26/27", 2],
    ]);
  });

  it("a coming Season: + New team starts at PI 500 at one of the Season's levels, its fee by name; ⤴ Advance brings name, staff, gyms and PI, never players", async () => {
    const season = async (name: string, starts: string | null, opens: string) =>
      (
        await db.pool.query<{ id: string }>(
          "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by) values ('thunder', 'Season', $1, $2, $3, 'x') returning id::text",
          [name, opens, starts],
        )
      ).rows[0].id;
    const winter = await season("Winter 26/27", null, "2026-10-06");
    const spring = await season("Spring 2099", "2099-03-01", "2098-12-31");
    await db.pool.query("update player_programs set team_levels = '{Local,Regional,National}' where id = $1", [spring]);
    const feeOf = async (name: string) =>
      (
        await db.pool.query<{ id: string }>(
          "insert into program_fee_levels (program_id, position, name, set_by) values ($1, (select count(*) + 1 from program_fee_levels where program_id = $1), $2, 'x') returning id::text",
          [spring, name],
        )
      ).rows[0].id;
    const local = await feeOf("Local");
    const fee = await feeOf("Regional");
    const base = { gender: "Girls", grades: ["4"], level: "REC", headCoach: "user:9913694" };
    expect(await createTeam(deps(), director, { ...base, season: winter })).toEqual({ ok: false, message: "Pick a coming Season." });
    // Spring's levels only (REC isn't one); matched without case; its fee is the fee of the same name.
    expect(await createTeam(deps(), director, { ...base, season: spring })).toEqual({ ok: false, message: "Pick its level: Local, Regional, National." });
    const n = await createTeam(deps(), director, { ...base, gender: "Boys", season: spring, level: "regional" });
    expect(n).toMatchObject({ ok: true, name: "4B Epps" });
    const row = async (id: string) =>
      (
        await db.pool.query(
          "select name, program_id::text as s, start_pi, fee_level_id::text as fee, advanced_from::text as from, practice_locations as gyms, level, season_level from teams where id = $1",
          [id],
        )
      ).rows[0];
    expect(await row((n as { id: string }).id)).toMatchObject({ s: spring, start_pi: 500, fee, level: "REC", season_level: "Regional" });
    expect((await listTeams(deps(), director, spring)).map((t) => t.level)).toEqual(["Regional"]);
    // National has no fee of its name: none.
    const nat = (await createTeam(deps(), director, { ...base, grades: ["7"], season: spring, level: "National" })) as { id: string };
    expect(await row(nat.id)).toMatchObject({ fee: null, season_level: "National" });
    // Edit: another of its Season's levels (the fee follows); Winter's REC/COMP refused.
    expect(await updateTeam(deps(), director, nat.id, { ...base, grades: ["7"], level: "COMP", practiceLocations: "" })).toEqual({
      ok: false,
      message: "Pick its level: Local, Regional, National.",
    });
    expect(await updateTeam(deps(), director, nat.id, { ...base, grades: ["7"], level: "Local", practiceLocations: "" })).toMatchObject({ ok: true });
    expect(await row(nat.id)).toMatchObject({ fee: local, season_level: "Local", level: "REC" });

    // A Winter team with a coach, a gym, a player and a League PI.
    const w = (await createTeam(deps(), director, base)) as { id: string; name: string };
    await db.pool.query("update teams set practice_locations = '{Action Church}' where id = $1", [w.id]);
    await db.pool.query("insert into team_staff (team_id, coach_id, role, added_by) values ($1, '5550001', 'AsstCoach', 'x')", [w.id]);
    await db.pool.query(
      "insert into team_players (team_id, registrant_id, first_name, last_name, gender, grade, grade_sort, rostered_by, rostered_at) values ($1, 'r1', 'Ava', 'Z', 'Girls', '4', 4, 'x', now())",
      [w.id],
    );
    const prog = (
      await db.pool.query<{ id: string }>(
        "insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by) values ('League', 'W', '2026-12-05', '2027-02-28', '2026-10-01', '2027-01-31', 't', 't') returning id::text",
      )
    ).rows[0].id;
    const copy = (
      await db.pool.query<{ id: string }>(
        "insert into scenic_teams (name, gender, grade_low, grade, level, thunder_team_id, owner_coach_id, created_by, updated_by) values ('4G Epps', 'Girls', 4, 4, 'REC', $1, '9913694', 't', 't') returning id::text",
        [w.id],
      )
    ).rows[0].id;
    await db.pool.query("insert into scenic_pi (program_id, team_id, pi, wins, losses, games, updated_at) values ($1, $2, 612, 3, 0, 3, now())", [prog, copy]);

    // A Winter team stays REC or COMP.
    expect(await updateTeam(deps(), director, w.id, { ...base, level: "COMP", practiceLocations: "Action Church" })).toMatchObject({ ok: true });
    expect(await row(w.id)).toMatchObject({ level: "COMP", season_level: null, fee: null });
    expect(await updateTeam(deps(), director, w.id, { ...base, level: "Local", practiceLocations: "Action Church" })).toEqual({
      ok: false,
      message: "Pick its level: REC, COMP.",
    });

    await db.pool.query("insert into team_logos (team_key, logo, logo_type, updated_by) values ($1, '\\x89504e47', 'image/png', 'Coach')", [`t:${w.id}`]);
    const go = { from: w.id, season: spring, gender: "Girls", grades: ["4"], level: "Regional" };
    expect(await advanceTeam(deps(), { ...director, thunderAreas: [] }, go)).toMatchObject({ ok: false });
    expect(await advanceTeam(deps(), director, { ...go, level: "COMP" })).toEqual({ ok: false, message: "Pick its level: Local, Regional, National." });
    const adv = await advanceTeam(deps(), director, go);
    expect(adv).toMatchObject({ ok: true, name: w.name });
    const id = (adv as { id: string }).id;
    expect(await row(id)).toMatchObject({ name: w.name, s: spring, start_pi: 612, fee, from: w.id, gyms: ["Action Church"], season_level: "Regional" });
    const staff = await db.pool.query("select coach_id, role from team_staff where team_id = $1 order by role", [id]);
    expect(staff.rows).toEqual([
      { coach_id: "5550001", role: "AsstCoach" },
      { coach_id: "9913694", role: "HeadCoach" },
    ]);
    expect((await db.pool.query("select count(*)::int as n from team_players where team_id = $1", [id])).rows[0].n).toBe(0);
    // Its logo came with it.
    expect((await db.pool.query("select logo_type, updated_by from team_logos where team_key = $1", [`t:${id}`])).rows).toEqual([{ logo_type: "image/png", updated_by: "Coach" }]);
    expect(await advanceTeam(deps(), director, go)).toEqual({ ok: false, message: `It's already advanced, as ${w.name}.` });
    // Without a League PI: 500; a new grade renames it.
    const w2 = (await createTeam(deps(), director, { ...base, grades: ["5"] })) as { id: string };
    const adv2 = await advanceTeam(deps(), director, { ...go, from: w2.id, grades: ["6"] });
    expect(adv2).toMatchObject({ ok: true, name: expect.stringMatching(/^6G/) });
    expect(await row((adv2 as { id: string }).id)).toMatchObject({ start_pi: 500 });
  });

  it("creates a team with an existing user as head coach, and records who made it", async () => {
    const r = await createTeam(deps(), director, { gender: "Girls", grades: ["4"], level: "REC", headCoach: "user:9913694" });
    expect(r).toMatchObject({ ok: true, name: "4G Epps" });
    const teams = await listTeams(deps(), director);
    expect(teams).toEqual([
      expect.objectContaining({
        name: "4G Epps",
        gender: "Girls",
        grades: ["4"],
        level: "REC",
        createdBy: "Earl Epps",
        headCoach: { first: "Earl", last: "Epps", cell: "4239913694" },
        staff: [{ coachId: "9913694", role: "HeadCoach", first: "Earl", last: "Epps", cell: "4239913694", email: null, verified: false }],
      }),
    ]);
  });

  it("picking a volunteer creates their login with the Coach role and starter PIN", async () => {
    const opts = await personOptions(deps(), director);
    expect(opts.volunteers.map((v) => v.value)).toEqual(["volunteer:1"]); // bad cell left out
    const r = await createTeam(deps(), director, { gender: "Boys", grades: ["1", "2"], level: "COMP", headCoach: "volunteer:1" });
    expect(r).toMatchObject({ ok: true, name: "2B Test" });
    const u = await db.pool.query(
      "select coach_id, first_name, cell, email, pin_hash, has_role(coach_id, 'thunder', 'Coach') as thunder_coach from users where cell = '4235550000'",
    );
    expect(u.rows).toEqual([
      {
        coach_id: "5550000",
        first_name: "Pat",
        cell: "4235550000",
        email: "pat@example.com",
        pin_hash: null,
        thunder_coach: true,
      },
    ]);
    // Now a user, so no longer offered as a volunteer.
    expect((await personOptions(deps(), director)).volunteers).toEqual([]);
    // Users: only Thunder's active people (a Thunder role or a team spot); a login from another organization isn't offered.
    await db.pool.query(
      "insert into users (coach_id, first_name, last_name, cell) values ('5559999', 'Out', 'Side', '4235559999')",
    );
    await db.pool.query("select set_role('5559999', 'scenic-city', 'Coach', true, 'test')");
    const users = (await personOptions(deps(), director)).users.map((u) => u.value);
    expect(users).toContain("user:5550000");
    expect(users).not.toContain("user:5559999");
  });

  it("gives an existing user the Coach role when they become a head coach", async () => {
    await grant(db.pool, "5550001 thunder Request");
    await createTeam(deps(), director, { gender: "Boys", grades: ["3"], level: "REC", headCoach: "user:5550001" });
    const u = await db.pool
      .query(`select has_role(coach_id, 'thunder', 'Coach') as thunder_coach, has_role(coach_id, 'thunder', 'Request') as thunder_request
       from users where coach_id = '5550001'`);
    expect(u.rows[0]).toEqual({ thunder_coach: true, thunder_request: false });
  });

  it("the same name numbers both teams (and a lone one drops its number when the other goes)", async () => {
    await createTeam(deps(), director, { gender: "Girls", grades: ["4"], level: "COMP", headCoach: "user:9913694" });
    const r = await createTeam(deps(), director, { gender: "Girls", grades: ["4"], level: "REC", headCoach: "user:9913694" });
    expect(r).toMatchObject({ ok: true, name: "4G Epps 2" });
    expect((await listTeams(deps(), director))!.map((t) => t.name).sort()).toEqual(["4G Epps 1", "4G Epps 2"]);
    // TBD teams the same way.
    await createTeam(deps(), director, { gender: "Boys", grades: ["3"], level: "REC", headCoach: "none" });
    expect(await createTeam(deps(), director, { gender: "Boys", grades: ["3"], level: "COMP", headCoach: "none" })).toMatchObject(
      { name: "3B TBD 2" },
    );
    expect(await deleteTeam(deps(), director, (r as { id: string }).id)).toEqual({ ok: true });
    expect((await listTeams(deps(), director))!.map((t) => t.name).sort()).toEqual(["3B TBD 1", "3B TBD 2", "4G Epps"]);
  });

  it("refuses a volunteer whose cell matches another user's last 7 digits", async () => {
    await db.pool.query(
      "insert into users (coach_id, first_name, last_name, cell) values ('5550000', 'Other', 'Person', '6155550000')",
    );
    const r = await createTeam(deps(), director, { gender: "Boys", grades: ["1"], level: "REC", headCoach: "volunteer:1" });
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/same 7 digits as Other Person/) });
    expect(await listTeams(deps(), director)).toEqual([]);
  });

  it("refuses a volunteer without a 10-digit cell", async () => {
    const r = await createTeam(deps(), director, { gender: "Boys", grades: ["1"], level: "REC", headCoach: "volunteer:2" });
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/10-digit cell/) });
  });

  it("validates every field on the server", async () => {
    const base = { gender: "Girls", grades: ["4"], level: "REC", headCoach: "user:9913694" };
    expect(await createTeam(deps(), director, { ...base, gender: "Coed" })).toMatchObject({
      ok: false,
      message: "Pick Boys or Girls.",
    });
    expect(await createTeam(deps(), director, { ...base, grades: [] })).toMatchObject({
      ok: false,
      message: "Pick at least one grade.",
    });
    expect(await createTeam(deps(), director, { ...base, grades: ["13"] })).toMatchObject({ ok: false });
    expect(await createTeam(deps(), director, { ...base, level: "PRO" })).toMatchObject({
      ok: false,
      message: "Pick its level: REC, COMP.",
    });
    expect(await createTeam(deps(), director, { ...base, headCoach: "user:1; drop table teams" })).toMatchObject({
      ok: false,
      message: "Pick a person.",
    });
    expect(await createTeam(deps(), director, { ...base, headCoach: "user:1234567" })).toMatchObject({
      ok: false,
      message: "That person isn't an active user.",
    });
  });

  it("only the Director can create or list teams", async () => {
    const r = await createTeam(deps(), coach, { gender: "Girls", grades: ["4"], level: "REC", headCoach: "user:9913694" });
    expect(r).toEqual({ ok: false, message: "Only a Director of Programs can create teams." });
    await expect(listTeams(deps(), coach)).rejects.toThrow("Director only");
    await expect(personOptions(deps(), coach)).rejects.toThrow("Director only");
  });

  it("lists Comp before Rec, then Boys before Girls, youngest grade first", async () => {
    const mk = (gender: string, grades: string[], level: string) =>
      createTeam(deps(), director, { gender, grades, level, headCoach: "user:9913694" });
    await mk("Girls", ["5"], "REC");
    await mk("Boys", ["10"], "COMP");
    await mk("Boys", ["2"], "COMP");
    await mk("Girls", ["K"], "COMP");
    await mk("Boys", ["4"], "REC");
    expect((await listTeams(deps(), director)).map((t) => t.name)).toEqual([
      "2B Epps",
      "10B Epps",
      "KG Epps",
      "4B Epps",
      "5G Epps",
    ]);
  });

  it("a Director of Programs deletes a team: its staff go and its booked practice times open up; others can't", async () => {
    const r = (await createTeam(deps(), director, {
      gender: "Girls",
      grades: ["4"],
      level: "REC",
      headCoach: "user:9913694",
    })) as { id: string };
    const g = await db.pool.query<{ id: string }>("insert into gyms (name) values ('Gym') returning id::text");
    const c = await db.pool.query<{ id: string }>("insert into courts (gym_id, name) values ($1, 'Main') returning id::text", [
      g.rows[0].id,
    ]);
    await db.pool.query(
      "insert into slots (court_id, starts_at, team_id, booked_by, booked_at, created_by) values ($1, '2026-11-10T23:00:00Z', $2, 'Earl Epps', now(), 'x')",
      [c.rows[0].id, r.id],
    );
    expect(await deleteTeam(deps(), coach, r.id)).toEqual({ ok: false, message: "Only a Director of Programs can delete a team." });
    expect(await deleteTeam(deps(), { ...director, thunderAreas: ["facilities"] }, r.id)).toMatchObject({ ok: false });

    expect(await deleteTeam(deps(), director, r.id)).toEqual({ ok: true });
    expect((await db.pool.query("select count(*)::int n from team_staff")).rows[0].n).toBe(0);
    expect((await db.pool.query("select team_id, booked_by, booked_at from slots")).rows).toEqual([
      { team_id: null, booked_by: null, booked_at: null },
    ]);
    expect(await deleteTeam(deps(), director, r.id)).toEqual({ ok: false, message: "That team no longer exists." });
  });
});
