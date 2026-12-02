import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { adminCanSee, type SessionUser } from "./auth/service";
import {
  addCenter,
  addCenterDirector,
  addCenterStaff,
  centersView,
  guessCenter,
  placeTeamsByName,
  removeCenter,
  removeCenterDirector,
  removeCenterStaff,
  renameCenter,
  setCenterGym,
  setTeamCenter,
} from "./centers";
import { gamesAtGymsToday, gateGyms } from "./coach-checkin";
import { saveScore, scoreGames } from "./scores";
import { userContexts } from "./contexts";
import { createOrgTeam, deleteOrgTeam, importTeams, listOrgTeams, setOrgTeamAltName } from "./org-teams";
import { addOrgPlayer } from "./org-rosters";
import { createOrganization } from "./org-signup";
import { createTestDb } from "./testing/db";

const person = (coachId: string, firstName: string): SessionUser => ({
  coachId,
  firstName,
  lastName: "Test",
  isDirector: false,
  isCoach: false,
  requestPending: false,
  hasThunderRole: false,
});
const owner = person("5550001", "Olivia");
const dc = person("5550002", "Dana"); // Director of Centers
const dp = person("5550003", "Pat"); // Director of Programs only

describe("guessing a team's Center from its name", () => {
  const centers = [
    "Chris L. Ramsey Community Center",
    "East Chattanooga Community Center",
    "North Chattanooga Community Center",
    "East Lake Community Center",
    "Washington Hills Community Center",
    "Glenwood CC",
  ].map((name) => ({ name }));
  const g = (team: string) => guessCenter(team, centers)?.name ?? null;

  it("by the Center's whole name, or a last word no other Center shares", () => {
    expect(g("5B Ramsey CC Panthers 4th/5th Leftwich")).toBe("Chris L. Ramsey Community Center");
    expect(g("1B Chris L. Ramsey CC Panthers Pollard")).toBe("Chris L. Ramsey Community Center");
    expect(g("5B East Chattanooga CC Rockets Jones")).toBe("East Chattanooga Community Center");
    expect(g("3B North Chattanooga CC - Ballers Wade")).toBe("North Chattanooga Community Center");
    expect(g("7B East Lake CC - Ducks Hamilton")).toBe("East Lake Community Center");
    expect(g("1B W. Hills Intense TBD")).toBe("Washington Hills Community Center");
    expect(g("7B Glenwood LIons 6th & 7TH Jinks")).toBe("Glenwood CC");
  });

  it("never by a word several Centers share, and none when nothing matches", () => {
    expect(g("4B Chattanooga Elite 4th Whitman")).toBeNull();
    expect(g("3G Brainerd Dream Hammonds")).toBeNull();
    expect(g("6B Lakeside Hawks")).toBeNull(); // "lake" only as a whole word
  });
});

describe("Centers", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let org = "";
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const deps = () => ({ pool: db.pool, now: () => new Date("2026-12-01T15:00:00Z") });

  beforeEach(async () => {
    await db.reset();
    await db.pool.query("delete from org_role_types where org not in ('thunder', 'scenic-city')");
    await db.pool.query("delete from organizations where slug not in ('thunder', 'scenic-city')");
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values
         ('5550001', 'Olivia', 'Test', '4235550001'), ('5550002', 'Dana', 'Test', '4235550002'), ('5550003', 'Pat', 'Test', '4235550003')`,
    );
    await createOrganization(deps(), owner, { name: "City Parks", short: "City Parks", kind: "Organization", color: "#0f766e", features: ["court-club"] }, null);
    org = (await db.pool.query<{ slug: string }>("select slug from organizations where slug not in ('thunder', 'scenic-city')")).rows[0].slug;
    await db.pool.query(
      "select set_role('5550002', $1, 'Director', true, 'test'), set_role('5550003', $1, 'Director', true, 'test')",
      [org],
    );
    await db.pool.query(
      "insert into director_areas (coach_id, org, area, granted_by) values ('5550002', $1, 'centers', 'test'), ('5550003', $1, 'teams', 'test')",
      [org],
    );
    await db.pool.query(
      `insert into org_teams (org, name, gender, grade_low, grade, level, created_by) values
         ($1, '5B Ramsey CC Panthers Leftwich', 'Boys', 5, 5, 'REC', 'test'),
         ($1, '3G Tyner CC Showtime', 'Girls', 3, 3, 'REC', 'test'),
         ($1, '4B Chattanooga Elite', 'Boys', 4, 4, 'REC', 'test')`,
      [org],
    );
  });
  const team = async (name: string) => (await db.pool.query<{ id: string }>("select id::text from org_teams where name = $1", [name])).rows[0].id;
  const turnOn = () => db.pool.query("insert into org_features (org, feature, source, turned_on_by) values ($1, 'court-centers', 'comp', 'test')", [org]);

  it("needs CourtCenters, and the Director of Centers (or an Owner); never View As", async () => {
    expect(await centersView(db.pool, dc, org)).toBeNull();
    expect((await addCenter(deps(), dc, org, "Tyner Community Center")).ok).toBe(false);
    await turnOn();
    // A Director of Programs (runs all teams) sees every Center to read, and changes none.
    const read = (await centersView(db.pool, dp, org))!;
    expect([read.manage, read.staffing, read.gymChoices]).toEqual([false, false, []]);
    expect(await addCenter(deps(), dp, org, "Tyner Community Center")).toEqual({ ok: false, message: "Only the Director of Centers can change Centers." });
    expect((await addCenter(deps(), { ...dc, actingBy: { coachId: "5550001", name: "Olivia Test" } }, org, "Tyner Community Center")).ok).toBe(false);
    expect(await centersView(db.pool, owner, org)).not.toBeNull();
    expect((await addCenter(deps(), dc, org, "Tyner Community Center")).ok).toBe(true);
  });

  it("adding a Center places the teams in no Center whose names point to it; moving, renaming and removing", async () => {
    await turnOn();
    expect(await addCenter(deps(), dc, org, "Chris L. Ramsey Community Center")).toEqual({ ok: true, placed: 1 });
    expect(await addCenter(deps(), dc, org, "chris l. ramsey community center")).toEqual({ ok: false, message: "There's already a Center named chris l. ramsey community center." });
    expect((await addCenter(deps(), dc, org, "=cmd")).ok).toBe(false);
    let v = (await centersView(db.pool, dc, org))!;
    expect(v.centers.map((c) => [c.name, c.teams.map((t) => t.name)])).toEqual([["Chris L. Ramsey Community Center", ["5B Ramsey CC Panthers Leftwich"]]]);
    expect(v.centers[0].teams[0].by).toBe("Dana Test (by name)");
    expect(v.unplaced.map((t) => t.name)).toEqual(["3G Tyner CC Showtime", "4B Chattanooga Elite"]);

    // A Center added with no team pointing to it places none; Place by name fills only teams in no Center.
    const db2 = await db.pool.query<{ id: string }>("insert into org_centers (org, name, created_by) values ($1, 'Tyner Community Center', 'test') returning id::text", [org]);
    expect(await placeTeamsByName(deps(), dc, org)).toEqual({ ok: true, placed: 1 });
    const ramsey = v.centers[0].id;

    // Moved by hand: Chattanooga Elite to Ramsey, then the Ramsey team to No Center.
    expect(await setTeamCenter(deps(), dc, org, await team("4B Chattanooga Elite"), ramsey)).toEqual({ ok: true });
    expect(await setTeamCenter(deps(), dc, org, await team("5B Ramsey CC Panthers Leftwich"), "")).toEqual({ ok: true });
    expect((await setTeamCenter(deps(), dc, org, await team("5B Ramsey CC Panthers Leftwich"), "999999")).ok).toBe(false);
    v = (await centersView(db.pool, dc, org))!;
    expect(v.centers.map((c) => [c.name, c.teams.map((t) => t.name)])).toEqual([
      ["Chris L. Ramsey Community Center", ["4B Chattanooga Elite"]],
      ["Tyner Community Center", ["3G Tyner CC Showtime"]],
    ]);
    expect(v.unplaced.map((t) => [t.name, t.by])).toEqual([["5B Ramsey CC Panthers Leftwich", "Dana Test"]]);

    expect(await renameCenter(deps(), dc, org, db2.rows[0].id, "Chris L. Ramsey Community Center")).toEqual({
      ok: false,
      message: "There's already a Center named Chris L. Ramsey Community Center.",
    });
    expect(await renameCenter(deps(), dc, org, db2.rows[0].id, "Tyner Rec Center")).toEqual({ ok: true });

    // Removing a Center sends its teams to No Center.
    expect(await removeCenter(deps(), dc, org, ramsey)).toEqual({ ok: true });
    v = (await centersView(db.pool, dc, org))!;
    expect(v.centers.map((c) => c.name)).toEqual(["Tyner Rec Center"]);
    expect(v.unplaced.map((t) => t.name).sort()).toEqual(["4B Chattanooga Elite", "5B Ramsey CC Panthers Leftwich"]);
  });

  it("a Center Director runs only their Center's teams: sees, adds, changes and rosters them; nothing city-wide", async () => {
    await turnOn();
    await addCenter(deps(), dc, org, "Chris L. Ramsey Community Center");
    await addCenter(deps(), dc, org, "Tyner Community Center");
    const v = (await centersView(db.pool, dc, org))!;
    const [ramsey, tyner] = v.centers.map((c) => c.id);
    const ramseyTeam = await team("5B Ramsey CC Panthers Leftwich");
    const tynerTeam = await team("3G Tyner CC Showtime");

    // Chosen on the Centers card: a new person by cell (their login is made), or someone already here.
    expect(await addCenterDirector(deps(), dp, org, ramsey, "user:5550003")).toEqual({ ok: false, message: "Only the Director of Centers can change Centers." });
    expect(await addCenterDirector(deps(), dc, org, ramsey, { first: "Rae", last: "Ramsey", cell: "(423) 555-0009" })).toEqual({ ok: true, name: "Rae Ramsey" });
    const rae = (await db.pool.query<{ coach_id: string }>("select coach_id from users where cell = '4235550009'")).rows[0].coach_id;
    expect(await addCenterDirector(deps(), dc, org, ramsey, `user:${rae}`)).toEqual({ ok: false, message: "Rae Ramsey is already a Director of Chris L. Ramsey Community Center." });
    expect((await centersView(db.pool, dc, org))!.centers[0].directors.map((d) => d.name)).toEqual(["Rae Ramsey"]);
    const cd = person(rae, "Rae");

    // Their teams: Ramsey's only. They add a team (it goes into Ramsey) and change and roster their own.
    const list = (await listOrgTeams(deps(), cd, org))!;
    expect([list.teams.map((t) => t.name), list.canManage, list.cityWide]).toEqual([["5B Ramsey CC Panthers Leftwich"], true, false]);
    const made = await createOrgTeam(deps(), cd, org, { gender: "Girls", grades: ["4"], level: "COMP", altName: "Lady Panthers" });
    expect(made.ok).toBe(true);
    const center = await db.pool.query<{ center: string }>("select center_id::text as center from org_teams where id = $1", [(made as { id: string }).id]);
    expect(center.rows[0].center).toBe(ramsey);
    expect((await setOrgTeamAltName(deps(), cd, org, ramseyTeam, "Panthers")).ok).toBe(true);
    expect((await addOrgPlayer(deps(), cd, org, ramseyTeam, { first: "Ava", last: "Lee", grade: "5" })).ok).toBe(true);

    // A Center's own +: into that Center; never another's. City-wide staff add to any Center; the Director of Centers
    // alone (no Rosters) can't add teams.
    const into = async (who: SessionUser, c: string) => {
      const r = await createOrgTeam(deps(), who, org, { gender: "Boys", grades: ["6"], level: "COMP", center: c });
      return r.ok ? (await db.pool.query<{ c: string }>("select center_id::text as c from org_teams where id = $1", [(r as { id: string }).id])).rows[0].c : r.message;
    };
    expect(await into(cd, ramsey)).toBe(ramsey);
    expect(await into(cd, tyner)).toBe("Only that Center's Director (or an Admin or Director of Programs) can add its teams.");
    expect(await into(owner, tyner)).toBe(tyner);
    expect(await into(dp, tyner)).toBe(tyner);
    expect(typeof (await into(dc, tyner))).toBe("string");
    expect(await into(dc, tyner)).not.toBe(tyner);
    expect(await into(owner, "999999")).toBe("That Center is gone. Reload the page.");

    // Not another Center's team, not city-wide tools.
    expect((await setOrgTeamAltName(deps(), cd, org, tynerTeam, "Showtime")).ok).toBe(false);
    expect((await deleteOrgTeam(deps(), cd, org, tynerTeam)).ok).toBe(false);
    expect((await addOrgPlayer(deps(), cd, org, tynerTeam, { first: "Bo", last: "Kim", grade: "3" })).ok).toBe(false);
    expect((await importTeams(deps(), cd, org, "Gender,Grade,Level\nBoys,6,COMP")).ok).toBe(false);
    // Their Centers card: only Ramsey, nothing to rename, move or link.
    const mine = (await centersView(db.pool, cd, org))!;
    expect([mine.manage, mine.centers.map((c) => c.name), mine.unplaced, mine.gymChoices]).toEqual([false, ["Chris L. Ramsey Community Center"], [], []]);

    // Their chip in the organization opens its Home.
    const chips = await userContexts(db.pool, { ...cd, isDirector: false });
    expect(chips.filter((c) => c.org === org).map((c) => [c.key, c.label])).toEqual([[`org:${org}`, "Center Director"]]);

    // Moved to Tyner, the team leaves them; removed, they run nothing.
    await setTeamCenter(deps(), dc, org, ramseyTeam, tyner);
    expect((await setOrgTeamAltName(deps(), cd, org, ramseyTeam, "Cats")).ok).toBe(false);
    expect(await removeCenterDirector(deps(), dc, org, ramsey, rae)).toEqual({ ok: true });
    expect(await listOrgTeams(deps(), cd, org)).toBeNull();
    expect((await userContexts(db.pool, { ...cd, isDirector: false })).filter((c) => c.org === org)).toEqual([]);
  });

  it("a Center's gym, Scorer and Gate Staff: Game Day at that gym only", async () => {
    await turnOn();
    await addCenter(deps(), dc, org, "Chris L. Ramsey Community Center");
    await addCenter(deps(), dc, org, "Tyner Community Center");
    const [ramsey, tyner] = (await centersView(db.pool, dc, org))!.centers.map((c) => c.id);
    const gym = async (name: string) => (await db.pool.query<{ id: string }>("insert into gyms (name, org) values ($1, $2) returning id::text", [name, org])).rows[0].id;
    const ramseyGym = await gym("Ramsey Gym");
    const tynerGym = await gym("Tyner Gym");
    await addCenterDirector(deps(), dc, org, ramsey, { first: "Rae", last: "Ramsey", cell: "4235550009" });
    const rae = person((await db.pool.query<{ coach_id: string }>("select coach_id from users where cell = '4235550009'")).rows[0].coach_id, "Rae");

    // Gyms: the Director of Centers links them; a Center Director can't.
    expect(await setCenterGym(deps(), rae, org, ramsey, ramseyGym, true)).toEqual({ ok: false, message: "Only the Director of Centers can change Centers." });
    expect(await setCenterGym(deps(), dc, org, ramsey, ramseyGym, true)).toEqual({ ok: true });
    expect(await setCenterGym(deps(), dc, org, tyner, tynerGym, true)).toEqual({ ok: true });
    expect((await centersView(db.pool, dc, org))!.centers.map((c) => c.gyms.map((g) => g.name))).toEqual([["Ramsey Gym"], ["Tyner Gym"]]);

    // Staff: the Center's Director (their Center only) or the Director of Centers; not a Director of Programs.
    expect(await addCenterStaff(deps(), rae, org, ramsey, "scores", { first: "Sky", last: "Score", cell: "4235550010" })).toEqual({ ok: true, name: "Sky Score" });
    const sky = person((await db.pool.query<{ coach_id: string }>("select coach_id from users where cell = '4235550010'")).rows[0].coach_id, "Sky");
    expect(await addCenterStaff(deps(), rae, org, ramsey, "scores", `user:${sky.coachId}`)).toEqual({ ok: false, message: "Sky Score is already Chris L. Ramsey Community Center's Scorer." });
    expect(await addCenterStaff(deps(), dc, org, ramsey, "gate", `user:${sky.coachId}`)).toEqual({ ok: true, name: "Sky Score" });
    expect((await addCenterStaff(deps(), rae, org, tyner, "gate", `user:${sky.coachId}`)).ok).toBe(false);
    expect((await addCenterStaff(deps(), dp, org, ramsey, "gate", `user:${sky.coachId}`)).ok).toBe(false);
    expect((await addCenterStaff(deps(), { ...dc, actingBy: { coachId: "5550001", name: "Olivia Test" } }, org, ramsey, "gate", `user:${sky.coachId}`)).ok).toBe(false);
    expect((await addCenterStaff(deps(), dc, org, ramsey, "coach", `user:${sky.coachId}`)).ok).toBe(false);
    // Each Center's pickers: only people connected to it (its teams' staff, its Directors, Scorer and Gate Staff).
    await db.pool.query("update org_teams set center_id = $1 where name = '5B Ramsey CC Panthers Leftwich'", [ramsey]);
    await db.pool.query(
      "insert into org_team_coaches (team_id, coach_id, role, added_by, added_at) select id, '5550003', 'HeadCoach', 't', now() from org_teams where name = '5B Ramsey CC Panthers Leftwich'",
    );
    const picks = (await centersView(db.pool, dc, org))!.centers.map((c) => [c.name, c.people.map((x) => x.name)]);
    expect(picks).toEqual([
      ["Chris L. Ramsey Community Center", ["Rae Ramsey", "Sky Score", "Pat Test"]],
      ["Tyner Community Center", []],
    ]);
    expect((await centersView(db.pool, rae, org))!.centers[0].staff.map((s) => [s.name, s.role])).toEqual([
      ["Sky Score", "scores"],
      ["Sky Score", "gate"],
    ]);

    // A game at each gym today (Dec 5) and one League program.
    const prog = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter', '2026-12-05', '2027-02-28', '2026-10-01', '2026-12-31', 't', 't') returning id::text`,
      )
    ).rows[0].id;
    const div = (await db.pool.query<{ id: string }>(`insert into scenic_divisions (program_id, gender, grade_low, grade_high) values (${prog}, 'Boys', 4, 5) returning id::text`)).rows[0].id;
    await db.pool.query(`insert into scenic_grade_groups (division_id, grade, level) values (${div}, 5, 'COMP')`);
    await db.pool.query("insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups");
    await db.pool.query(
      `insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, created_by, updated_by) values
         ('5B Aces', 'Boys', 5, 5, 'COMP', '5550003', 't', 't'), ('5B Bolts', 'Boys', 5, 5, 'COMP', '5550003', 't', 't'),
         ('5B Cats', 'Boys', 5, 5, 'COMP', '5550003', 't', 't'), ('5B Dogs', 'Boys', 5, 5, 'COMP', '5550003', 't', 't')`,
    );
    await db.pool.query(`insert into scenic_registrations (program_id, team_id, pool_id, registered_by) select ${prog}, t.id, (select id from scenic_pools), 't' from scenic_teams t`);
    const [aces, bolts, cats, dogs] = (await db.pool.query<{ id: string }>("select id::text from scenic_teams order by id")).rows.map((x) => x.id);
    const game = async (g: string, a = aces, b = bolts) =>
      (
        await db.pool.query<{ id: string }>(
          `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side, court_key, starts)
           values ($1, $2, '2026-12-05', $3, $4, 't', 'a', $5, '10:00') returning id::text`,
          [prog, div, a, b, `o${g}-0`],
        )
      ).rows[0].id;
    const atRamsey = await game(ramseyGym);
    const atTyner = await game(tynerGym, cats, dogs);
    const now = new Date("2026-12-05T20:00:00Z");
    const later = { pool: db.pool, now: () => now };

    // Scores: Ramsey's Scorer and Director see and save Ramsey's game only; the City's Owner every game at its gyms.
    expect((await scoreGames(db.pool, sky, org, now))!.map((g) => g.gym)).toEqual(["Ramsey Gym"]);
    expect((await scoreGames(db.pool, rae, org, now))!.map((g) => g.gym)).toEqual(["Ramsey Gym"]);
    expect((await scoreGames(db.pool, owner, org, now))!.map((g) => g.gym).sort()).toEqual(["Ramsey Gym", "Tyner Gym"]);
    expect(await scoreGames(db.pool, dp, org, now)).toBeNull();
    expect(await saveScore(later, sky, atRamsey, { home: "30", away: "20" })).toEqual({ ok: true });
    expect((await saveScore(later, sky, atTyner, { home: "30", away: "20" })).ok).toBe(false);

    // The gate: their Center's gyms; the City's Owner every gym.
    expect(await gateGyms(db.pool, sky, org as never)).toEqual([ramseyGym]);
    expect(await gateGyms(db.pool, rae, org as never)).toEqual([ramseyGym]);
    expect(await gateGyms(db.pool, owner, org as never)).toBe("all");
    expect(await gateGyms(db.pool, dp, org as never)).toBeNull();
    expect(await gamesAtGymsToday(db.pool, org, now, [ramseyGym])).toBe(0); // not published yet: none counted

    // The City's Owner may View As its Center people; nobody from another organization may.
    expect(await adminCanSee(db.pool, owner.coachId, sky.coachId)).toBe(true);
    expect(await adminCanSee(db.pool, owner.coachId, rae.coachId)).toBe(true);
    expect(await adminCanSee(db.pool, "9913694", sky.coachId)).toBe(false);

    // Their chip; removed, they lose it and the games.
    expect((await userContexts(db.pool, sky)).filter((c) => c.org === org).map((c) => c.label)).toEqual(["Scorer"]);
    expect(await removeCenterStaff(deps(), rae, org, ramsey, "scores", sky.coachId)).toEqual({ ok: true });
    expect(await scoreGames(db.pool, sky, org, now)).toBeNull();
    expect((await userContexts(db.pool, sky)).filter((c) => c.org === org).map((c) => c.label)).toEqual(["Gate Staff"]);

    // Unlinked, the gym leaves the Center: its staff cover nothing there.
    expect(await setCenterGym(deps(), dc, org, ramsey, ramseyGym, false)).toEqual({ ok: true });
    expect(await gateGyms(db.pool, sky, org as never)).toBeNull();
  });
});
