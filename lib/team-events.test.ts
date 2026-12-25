import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { createTestDb, grant } from "./testing/db";
import { familyEvents, removeEvent, selectEvent, setAvailability, setRegistered, setTeamCredits, springEvents, creditsFor } from "./team-events";
import { addTournament } from "./tournaments";

const person = (coachId: string, first: string): SessionUser => ({
  coachId,
  firstName: first,
  lastName: "X",
  isDirector: false,
  isCoach: false,
  requestPending: false,
  hasThunderRole: true,
});

describe("CourtCredit Spring Events", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  let sent: Mail[] = [];
  const deps = () => ({ pool: db.pool, now: () => new Date("2027-01-05T15:00:00Z"), send: async (m: Mail) => void sent.push(m), appUrl: "https://x.test" });
  const director = person("5550001", "Di");
  const head = person("5550002", "He");
  const asst = person("5550003", "As");
  const pat = person("5550004", "Pat");
  const other = person("5550005", "Ot");
  let team = "";
  let ava = "";
  const ev: Record<string, string> = {};

  const add = async (key: string, over: object) => {
    const r = await addTournament(deps(), director, "thunder", {
      name: key,
      startsOn: "2027-03-13",
      location: "Chattanooga, TN",
      level: "Local",
      boysGrades: [],
      girlsGrades: ["3", "4", "5"],
      fee: "500",
      confirmDifferent: true,
      ...over,
    });
    if (!r.ok) throw new Error(r.message);
    ev[key] = r.id!;
  };

  beforeEach(async () => {
    await db.reset();
    sent = [];
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550001','Di','X','4235550001'), ('5550002','He','X','4235550002'),
              ('5550003','As','X','4235550003'), ('5550004','Pat','X','4235551111'), ('5550005','Ot','X','4235550005')`,
    );
    await grant(db.pool, "5550001 thunder Director");
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550001', 'thunder', 'teams', 'x')");
    const spring = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by, team_levels) values ('thunder', 'Season', 'Spring 2027', '2026-12-31', '2027-03-01', 'x', '{Local,Regional,National}') returning id::text",
      )
    ).rows[0].id;
    const fee = (
      await db.pool.query<{ id: string }>(
        "insert into program_fee_levels (program_id, position, name, fee_cents, payments, set_by, credits) values ($1, 1, 'Regional', 55000, 4, 'x', 12) returning id::text",
        [spring],
      )
    ).rows[0].id;
    team = (
      await db.pool.query<{ id: string }>(
        "insert into teams (name, gender, grades, grade_sort, level, season_level, fee_level_id, created_by, program_id) values ('4G A', 'Girls', '{4}', 4, 'REC', 'Regional', $2, 'x', $1) returning id::text",
        [spring, fee],
      )
    ).rows[0].id;
    await db.pool.query("insert into team_staff (team_id, coach_id, role, added_by) values ($1, '5550002', 'HeadCoach', 'x'), ($1, '5550003', 'AsstCoach', 'x')", [team]);
    ava = `tryout-${
      (
        await db.pool.query<{ id: string }>(
          `insert into tryout_signups (program_id, first_name, last_name, gender, grade, birthdate, school, parent_name, parent_cell, parent_email)
           values ($1, 'Ava', 'Zed', 'Girls', '4', '2016-05-01', 'School', 'Pat Zed', '4235551111', 'pat@example.com') returning id::text`,
          [spring],
        )
      ).rows[0].id
    }`;
    await db.pool.query(
      "insert into team_players (team_id, registrant_id, first_name, last_name, gender, grade, grade_sort, rostered_by, rostered_at) values ($1, $2, 'Ava', 'Zed', 'Girls', '4', 4, 'x', now())",
      [team, ava],
    );
    await add("Local Fri", { startsOn: "2027-03-12", endsOn: "2027-03-12" });
    await add("Local Weekend", { startsOn: "2027-03-13", endsOn: "2027-03-14" });
    await add("Regional Big", { startsOn: "2027-03-13", endsOn: "2027-03-14", level: "Regional", fee: "800" });
    await add("National Elite", { startsOn: "2027-04-02", endsOn: "2027-04-04", level: "National", fee: "550" });
    await add("Boys Only", { startsOn: "2027-04-10", endsOn: "2027-04-11", boysGrades: ["4"], girlsGrades: [] });
    await add("Older Girls", { startsOn: "2027-04-17", endsOn: "2027-04-18", girlsGrades: ["8", "9"] });
  });

  const names = (v: Awaited<ReturnType<typeof springEvents>>) => v!.options.map((o) => [o.name, o.ok, o.why]);

  it("shows the Head Coach only events this team fits, with its credits, and who may do what", async () => {
    const v = await springEvents(deps(), head, team);
    expect(v).toMatchObject({ team: "4G A", level: "Regional", gender: "Girls", grade: "4", allowed: 12, used: 0, may: "head" });
    expect(names(v)).toEqual([
      ["Local Fri", true, null],
      ["Local Weekend", true, null],
      ["Regional Big", true, null],
    ]);
    expect((await springEvents(deps(), asst, team))!.may).toBe("coach");
    expect(await springEvents(deps(), other, team)).toBeNull();
    // A Director also sees one level up.
    expect((await springEvents(deps(), director, team))!.options.find((o) => o.name === "National Elite")).toMatchObject({ ok: true, note: "One level up (Directors)" });
  });

  it("keeps to the credits and one event a day; Friday then the weekend is fine; families are emailed", async () => {
    expect(await selectEvent(deps(), asst, team, ev["Local Fri"])).toMatchObject({ ok: false });
    expect(await selectEvent(deps(), head, team, ev["Local Fri"])).toEqual({ ok: true });
    expect(sent.map((m) => [m.to, m.subject])).toEqual([["pat@example.com", "4G A: Local Fri, Fri, Mar 12"]]);
    expect(sent[0].text).toContain("Can Ava go?");
    expect(await selectEvent(deps(), head, team, ev["Local Weekend"])).toEqual({ ok: true }); // Sat–Sun after a Friday
    const v = await springEvents(deps(), head, team);
    expect(v!.used).toBe(10);
    expect(v!.selected.map((e) => e.name)).toEqual(["Local Fri", "Local Weekend"]);
    expect(names(v)).toEqual([["Regional Big", false, "Same day as Local Weekend."]]);
  });

  it("refuses over the credits and the same day for the Head Coach, but a Director can go over", async () => {
    expect(await selectEvent(deps(), head, team, ev["Regional Big"])).toEqual({ ok: true }); // 8 of 12
    let v = await springEvents(deps(), head, team);
    expect(names(v)).toEqual([
      ["Local Fri", false, "Needs 5 credits; 4 left."],
      ["Local Weekend", false, "Same day as Regional Big."],
    ]);
    expect(await selectEvent(deps(), head, team, ev["Local Weekend"])).toEqual({ ok: false, message: "Same day as Regional Big." });
    await setTeamCredits(deps(), director, team, "10");
    v = await springEvents(deps(), head, team);
    expect(v).toMatchObject({ allowed: 10, ownCredits: true });
    expect(names(v)).toEqual([
      ["Local Fri", false, "Needs 5 credits; 2 left."],
      ["Local Weekend", false, "Same day as Regional Big."],
    ]);
    expect(await selectEvent(deps(), head, team, ev["Local Fri"])).toMatchObject({ ok: false });
    expect(await selectEvent(deps(), director, team, ev["Local Fri"])).toEqual({ ok: true }); // over, as a Director
    expect((await springEvents(deps(), director, team))!.used).toBe(13);
    expect(await setTeamCredits(deps(), head, team, "50")).toMatchObject({ ok: false });
    await setTeamCredits(deps(), director, team, "");
    expect((await springEvents(deps(), head, team))!.allowed).toBe(12);
  });

  it("the Head Coach can't take an event off once a Director marks it Registered", async () => {
    await selectEvent(deps(), head, team, ev["Local Fri"]);
    expect(await setRegistered(deps(), head, team, ev["Local Fri"], true)).toMatchObject({ ok: false });
    expect(await setRegistered(deps(), director, team, ev["Local Fri"], true)).toEqual({ ok: true });
    expect((await springEvents(deps(), head, team))!.selected[0].registered).toMatchObject({ by: "Di X" });
    expect(await removeEvent(deps(), head, team, ev["Local Fri"])).toEqual({
      ok: false,
      message: "The team is already registered for it. Ask a Director of Programs to take it off.",
    });
    expect(await removeEvent(deps(), director, team, ev["Local Fri"])).toEqual({ ok: true });
    await selectEvent(deps(), head, team, ev["Local Fri"]);
    expect(await removeEvent(deps(), head, team, ev["Local Fri"])).toEqual({ ok: true });
  });

  it("parents and coaches answer each player's availability; others can't", async () => {
    await selectEvent(deps(), head, team, ev["Local Fri"]);
    expect(await setAvailability(deps(), other, team, ev["Local Fri"], ava, true)).toMatchObject({ ok: false });
    expect(await setAvailability(deps(), pat, team, ev["Local Fri"], ava, false)).toEqual({ ok: true });
    expect((await springEvents(deps(), head, team))!.selected[0].players).toEqual([{ id: ava, name: "Ava Zed", canGo: false, by: "Pat X" }]);
    expect(await familyEvents(db.pool, team, [{ player: ava, firstName: "Ava" }])).toMatchObject([
      { name: "Local Fri", registered: false, kids: [{ id: ava, name: "Ava", canGo: false }] },
    ]);
    expect(await setAvailability(deps(), asst, team, ev["Local Fri"], ava, true)).toEqual({ ok: true });
    expect((await springEvents(deps(), head, team))!.selected[0].players[0]).toMatchObject({ canGo: true, by: "As X" });
    expect(await setAvailability(deps(), pat, team, ev["Local Fri"], ava, null)).toEqual({ ok: true });
    expect((await springEvents(deps(), head, team))!.selected[0].players[0].canGo).toBeNull();
  });
});

// Credits from registration dollars (Earl, Dec 25): paid dollars ÷ the level's rate ÷ 10; until then the level's default.
describe("creditsFor", () => {
  const base = { own: null, level_credits: "12", rate: "30", from_dollars: false, paid_cents: "0", level: "Local" };
  it("uses the level's default until the Season switches to registration dollars", () => {
    expect(creditsFor(base)).toEqual({ allowed: 12, basis: "Local default" });
  });
  it("divides the team's paid dollars by the rate and by 10", () => {
    expect(creditsFor({ ...base, from_dollars: true, paid_cents: "350000" })).toEqual({ allowed: 11.66, basis: "$3,500 paid ÷ $30 ÷ 10" });
    expect(creditsFor({ ...base, from_dollars: true, rate: "25", paid_cents: "550000" }).allowed).toBe(22);
  });
  it("keeps a Director's own number first", () => {
    expect(creditsFor({ ...base, own: "40", from_dollars: true, paid_cents: "350000" }).allowed).toBe(40);
  });
});
