import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { addDivision, getProgram, saveProgram } from "./scenic-programs";
import { listScenicTeams } from "./scenic-teams";
import { createTeam } from "./teams";
import { createTestDb, grant } from "./testing/db";
import { addThunderToCart, registerAllThunderTeams, thunderPrograms } from "./thunder-leagues";
import { cartedTeams, getCart } from "./cart";

const earl: SessionUser = {
  coachId: "9913694",
  firstName: "Earl",
  lastName: "Epps",
  isDirector: true,
  isCoach: false,
  requestPending: false,
  hasThunderRole: true,
  thunderAreas: ["teams"],
};

describe("Thunder's teams in Scenic City programs", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  let now = new Date("2026-11-02T15:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => now });
  beforeEach(async () => {
    now = new Date("2026-11-02T15:00:00Z");
    await db.reset();
    await db.pool.query(
      "insert into users (coach_id, first_name, last_name, cell) values ('9913694', 'Earl', 'Epps', '4239913694')",
    );
    await grant(db.pool, "9913694 scenic-city Director", "9913694 scenic-city Admin", "9913694 thunder Director");
  });

  it("registers all unregistered Thunder teams (as TB …), read-only in Scenic City", async () => {
    const pid = (
      (await saveProgram(deps(), earl, null, {
        kind: "League",
        name: "Winter",
        startsOn: "2027-01-09",
        endsOn: "2027-03-06",
        regOpens: "2026-11-01",
        regCloses: "2026-12-15",
        fee: "150",
      })) as { id: string }
    ).id;
    await addDivision(deps(), earl, pid, { gender: "Girls", from: 3, to: 4, levels: ["COMP"] });
    await createTeam(deps(), earl, { gender: "Girls", grades: ["4"], level: "COMP", headCoach: "user:9913694" });
    await createTeam(deps(), earl, { gender: "Boys", grades: ["6"], level: "REC", headCoach: "none" });

    expect((await thunderPrograms(deps(), earl))!.programs).toMatchObject([{ name: "Winter", registered: 0, unregistered: 2 }]);
    expect(await registerAllThunderTeams(deps(), { ...earl, thunderAreas: ["facilities"] }, pid)).toMatchObject({ ok: false });
    expect(await registerAllThunderTeams(deps(), earl, pid)).toMatchObject({
      ok: true,
      registered: ["4G Epps: Girls 3rd–4th · 4th COMP · Pool A"],
      skipped: ["6B TBD: This program has no Boys 6th REC."],
    });
    const scenic = (await listScenicTeams(deps(), earl, "Director"))!.teams;
    expect(scenic.map((t) => `${t.name} ${t.partnerName} ${t.canEdit}`)).toContain("4G Thunder Epps Thunder Basketball false");
    expect(JSON.stringify(await getProgram(deps(), earl, pid))).toContain("4G Thunder Epps");
    expect((await thunderPrograms(deps(), earl))!.programs).toMatchObject([{ registered: 1, unregistered: 1 }]);
  });

  it("lists and registers only teams whose Season is on at the event (Winter teams not for a Spring Shootout)", async () => {
    const season = async (name: string, starts: string | null, ends: string | null) =>
      (await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, ends_on, created_by) values ('thunder', 'Season', $1, '2026-09-01', $2, $3, 'x') returning id::text",
        [name, starts, ends],
      )).rows[0].id;
    const winter = await season("Winter", null, null);
    const spring = await season("Spring", "2027-03-01", "2027-07-25");
    const pid = (
      (await saveProgram(deps(), earl, null, {
        kind: "Tournament",
        name: "March Shootout",
        startsOn: "2027-03-13",
        endsOn: "2027-03-14",
        regOpens: "2026-11-01",
        regCloses: "2027-03-08",
        fee: "125",
      })) as { id: string }
    ).id;
    await addDivision(deps(), earl, pid, { gender: "Girls", from: 3, to: 4, levels: ["COMP"] });
    // Winter's 4G Epps (in the Winter League already) and Spring's, with the same name.
    const wl = (
      (await saveProgram(deps(), earl, null, {
        kind: "League", name: "Winter League", startsOn: "2027-01-09", endsOn: "2027-02-27", regOpens: "2026-11-01", regCloses: "2026-12-15", fee: "150",
      })) as { id: string }
    ).id;
    await addDivision(deps(), earl, wl, { gender: "Girls", from: 3, to: 4, levels: ["COMP"] });
    const mk = async (season: string) => {
      await createTeam(deps(), earl, { gender: "Girls", grades: ["4"], level: "COMP", headCoach: "user:9913694" });
      const id = (await db.pool.query<{ id: string }>("select id::text from teams order by id desc limit 1")).rows[0].id;
      await db.pool.query("update teams set program_id = $2 where id = $1", [id, season]);
    };
    await mk(winter);
    await mk(spring);
    await db.pool.query("update teams set name = '4G Epps'"); // each Season names its own teams: the same name in both
    // A Spring team: REC with a Season level, plays as COMP in League events (the Shootout is COMP only).
    await db.pool.query("update teams set level = 'REC', season_level = 'Regional' where program_id = $1", [spring]);
    expect(await registerAllThunderTeams(deps(), earl, wl)).toMatchObject({ ok: true, registered: [expect.stringContaining("4G Epps")] });
    expect((await thunderPrograms(deps(), earl))!.programs).toMatchObject([
      { name: "Winter League", registered: 1, unregistered: 0 },
      { name: "March Shootout", registered: 0, unregistered: 1 },
    ]);
    const r = await registerAllThunderTeams(deps(), earl, pid);
    expect(r).toMatchObject({ ok: true, registered: [expect.stringContaining("4G Epps")] });
    const names = (await db.pool.query<{ name: string }>("select name from scenic_teams order by id")).rows.map((x) => x.name);
    expect(names).toEqual(["4G Thunder Epps", "4G Thunder Epps (Spring)"]);
    expect((await db.pool.query("select level from scenic_teams order by id")).rows.map((x) => x.level)).toEqual(["COMP", "COMP"]);
  });

  it("puts Thunder's teams in the cart for a Tournament (its League copy made first), only for a Director of Programs", async () => {
    const spring = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, ends_on, created_by) values ('thunder', 'Season', 'Spring', '2026-09-01', '2027-03-01', '2027-07-25', 'x') returning id::text",
      )
    ).rows[0].id;
    const pid = (
      (await saveProgram(deps(), earl, null, {
        kind: "Tournament", name: "March Shootout", startsOn: "2027-03-13", endsOn: "2027-03-14", regOpens: "2026-11-01", regCloses: "2027-03-08", fee: "125",
      })) as { id: string }
    ).id;
    await addDivision(deps(), earl, pid, { gender: "Girls", from: 3, to: 4, levels: ["COMP"] });
    await createTeam(deps(), earl, { gender: "Girls", grades: ["4"], level: "COMP", headCoach: "user:9913694" });
    const id = (await db.pool.query<{ id: string }>("select id::text from teams order by id desc limit 1")).rows[0].id;
    await db.pool.query("update teams set program_id = $2 where id = $1", [id, spring]);

    expect(await addThunderToCart(deps(), { ...earl, thunderAreas: ["facilities"] }, pid, [{ id, choice: null }])).toMatchObject({ ok: false });
    expect(await addThunderToCart(deps(), earl, pid, [{ id, choice: null }])).toEqual({ ok: true, added: 1, refused: [] });
    // Already in the cart: not added again, and Pick teams leaves it off its list.
    expect(await addThunderToCart(deps(), earl, pid, [{ id, choice: null }])).toEqual({ ok: false, message: expect.stringContaining("is already in your cart.") });
    expect(await cartedTeams(db.pool, earl, pid, "thunder")).toEqual([id]);
    const cart = await getCart({ ...deps(), stripe: null }, earl);
    expect(cart.count).toBe(1);
    expect(cart.groups).toMatchObject([{ org: "thunder", program: "March Shootout" }]);
    // Nothing registered until it's paid.
    expect((await db.pool.query("select count(*)::int as n from scenic_registrations where program_id = $1", [pid])).rows[0].n).toBe(0);
  });
});
