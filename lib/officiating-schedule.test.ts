import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, grant } from "./testing/db";
import { answerGame, askReplacement, assignOfficial, assignmentsToAccept, myOfficiating, officialsBoard, officiatingSummary, removeOfficialFrom } from "./officiating-schedule";
import type { OfficialsBoard } from "./officiating-schedule";
import { addConflict, conflictTeams, myConflicts, removeConflict } from "./official-conflicts";

// Open spots on games starting within 6 days (what flashes red), from the board.
const soonOf = (b: OfficialsBoard) =>
  b.days.flatMap((d) => d.gyms.flatMap((g) => g.games)).reduce((n, x) => n + (x.soon ? x.spots.filter((p) => !p.official).length : 0), 0);
import { addScrimmage, updateScrimmage, upcomingScrimmages } from "./scrimmages";
import { gymScoresheets } from "./scoresheets";
import { playedGames, setWorked } from "./officials-worked";
import { crewSizes, setCrewSize, setProgramCrewMinimum } from "./official-crew";
import { lookingForOfficials } from "./officials-looking";

const ORG = "sc-officials";

describe("scheduling officials on games", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const now = new Date("2026-11-12T15:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => now });
  const person = (coachId: string, extra: object = {}) =>
    ({ coachId, firstName: "P", lastName: coachId, isDirector: false, thunderAreas: [], ...extra }) as never;
  const director = person("5550001", { isDirector: true, thunderAreas: ["practices"] });
  const otto = person("5550008"); // the group's Director of Officials
  let program = "";
  let a = "";
  let g1 = ""; // 10 AM Nov 14, 90 minutes
  let g2 = ""; // 11 AM Nov 14 (overlaps g1)
  let g3 = ""; // 1 PM Nov 14
  // The scrimmages' own ids (g1… are their game keys, "s" + id, as the board names them).
  let n1 = "";
  let n3 = "";

  beforeEach(async () => {
    await db.reset();
    await db.pool.query(`delete from org_role_types where org = '${ORG}'; delete from organizations where slug = '${ORG}'`);
    await db.pool.query(`insert into organizations (slug, name, short_name, kind) values ('${ORG}', 'Scenic City Officials', 'SCO', 'Officials')`);
    await db.pool.query(`insert into org_role_types (org, role) select '${ORG}', r from unnest(array['Request', 'Coach', 'Director', 'Admin', 'Owner']) r`);
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Dee', 'Director', '4235550001'),
         ('5550008', 'Otto', 'X', '4235550008'), ('5550101', 'Rita', 'Ref', '4235550101'), ('5550102', 'Sam', 'Ump', '4235550102'),
         ('5550103', 'Rick', 'Rookie', '4235550103'), ('5550104', 'Nora', 'Nobody', '4235550104')`,
    );
    await grant(db.pool, `5550008 ${ORG} Director`);
    await db.pool.query(`insert into director_areas (coach_id, org, area, granted_by) values ('5550008', '${ORG}', 'officials', 't')`);
    await db.pool.query(
      `insert into org_features (org, feature, source, turned_on_by) values ('${ORG}', 'court-officials', 'setup', 't'), ('${ORG}', 'court-sync', 'setup', 't')`,
    );
    await db.pool.query(
      `insert into org_officials (org, coach_id, level, added_by) values ('${ORG}', '5550101', 'Certified', 'x'),
         ('${ORG}', '5550102', null, 'x'), ('${ORG}', '5550103', 'Recruit', 'x')`,
    );
    // Everyone starts Inactive (222): these are active for every season, so the season rule doesn't get in the way here.
    await db.pool.query(`update org_officials set inactive_by = null, inactive_at = null, seasons = '{Spring,Fall,Winter}' where org = '${ORG}'`);
    a = (
      await db.pool.query<{ id: string }>(
        "insert into teams (name, gender, grades, grade_sort, level, created_by) values ('4G A', 'Girls', '{4}', 4, 'REC', 'x') returning id::text",
      )
    ).rows[0].id;
    program = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, name, reg_opens, starts_on, ends_on, created_by) values ('thunder', 'Winter', '2026-10-01', '2026-11-01', '2027-02-28', 'x') returning id::text",
      )
    ).rows[0].id;
    const add = async (time: string, place: string) => {
      const r = await addScrimmage(deps(), director, "thunder", program, {
        home: a, away: "", awayName: "Signal 4G", date: "2026-11-14", time, minutes: 90, gymId: "", location: place, officials: ORG,
      });
      if (!r.ok) throw new Error(r.message);
      return r.id;
    };
    n1 = await add("10:00", "Signal Mountain MS");
    g2 = `s${await add("11:00", "Red Bank MS")}`;
    n3 = await add("13:00", "Signal Mountain MS");
    g1 = `s${n1}`;
    g3 = `s${n3}`;
  });

  it("the board: a card per day, a gym per place, 2 open spots a game; Recruits aren't offered; only the group's Assigners", async () => {
    expect(await officialsBoard(deps(), director, ORG)).toBeNull();
    const b = (await officialsBoard(deps(), otto, ORG))!;
    expect(b.officials.map((o) => o.last)).toEqual(["Ref", "Ump"]); // not Rick Rookie
    expect(b.days).toHaveLength(1);
    expect(b.days[0]).toMatchObject({ date: "2026-11-14", games: 3, open: 6 });
    expect(b.days[0].gyms.map((g) => [g.place, g.games.length])).toEqual([
      ["Signal Mountain MS", 2],
      ["Red Bank MS", 1],
    ]);
    expect(b.open).toBe(6);
  });

  it("Kindergarten and 1st Grade games take one official: one spot on the board, a second refused, counted once", async () => {
    const k = (await db.pool.query<{ id: string }>("insert into teams (name, gender, grades, grade_sort, level, created_by) values ('1B K', 'Boys', '{K,1}', 1, 'REC', 'x') returning id::text")).rows[0].id;
    const r = await addScrimmage(deps(), director, "thunder", program, {
      home: k, away: "", awayName: "Signal 1B", date: "2026-11-15", time: "10:00", minutes: 60, gymId: "", location: "Signal Mountain MS", officials: ORG,
    });
    if (!r.ok) throw new Error(r.message);
    const id = `s${r.id}`;
    const game = (await officialsBoard(deps(), otto, ORG))!.days.flatMap((d) => d.gyms.flatMap((g) => g.games)).find((x) => x.id === id)!;
    expect(game.spots.map((s) => s.position)).toEqual([1]);
    expect(await assignOfficial(deps(), otto, ORG, { gameId: id, position: 2, officialId: "5550101" })).toMatchObject({ ok: false, message: expect.stringContaining("one official") });
    expect(await assignOfficial(deps(), otto, ORG, { gameId: id, position: 1, officialId: "5550101" })).toEqual({ ok: true });
    const board = (await officialsBoard(deps(), otto, ORG))!;
    expect(await officiatingSummary(deps(), otto, ORG)).toEqual({ games: board.days.reduce((n, d) => n + d.games, 0), open: board.open, soon: soonOf(board) });
  });

  it("never back to back at different gyms: at least one game's length between; the same gym back to back is fine", async () => {
    const add = async (time: string, place: string) => {
      const r = await addScrimmage(deps(), director, "thunder", program, {
        home: a, away: "", awayName: "Signal 4G", date: "2026-11-14", time, minutes: 90, gymId: "", location: place, officials: ORG,
      });
      if (!r.ok) throw new Error(r.message);
      return `s${r.id}`;
    };
    const close = await add("14:45", "Red Bank MS"); // 15 minutes after the 1 PM game at Signal Mountain ends
    const later = await add("16:00", "Red Bank MS"); // a full game's length (90 minutes) after it
    const put = (gameId: string) => assignOfficial(deps(), otto, ORG, { gameId, position: 1, officialId: "5550101" });
    expect(await put(g3)).toEqual({ ok: true }); // 1 PM at Signal Mountain
    expect(await put(close)).toMatchObject({ ok: false, message: expect.stringContaining("back to back at different gyms") });
    expect(await put(later)).toEqual({ ok: true });
    expect(await put(g1)).toEqual({ ok: true }); // 10 AM at Signal Mountain: same gym as 1 PM, and 1.5 hours apart
  });

  it("assigns, moves and clears; never a Recruit, a stranger, one on two games at once, or after the start", async () => {
    const put = (gameId: string, position: number, officialId: string | null, from?: { gameId: string; position: number }) =>
      assignOfficial(deps(), otto, ORG, { gameId, position, officialId, from });
    expect(await assignOfficial(deps(), director, ORG, { gameId: g1, position: 1, officialId: "5550101" })).toMatchObject({ ok: false });
    expect(await put(g1, 1, "5550103")).toMatchObject({ ok: false, message: expect.stringContaining("Recruit") });
    expect(await put(g1, 1, "5550104")).toMatchObject({ ok: false }); // not one of the group's officials
    // Badges: Nov 14 is Winter. Not marked Winter, or Inactive: not on the board, and refused.
    await db.pool.query(`update org_officials set seasons = '{Spring}' where coach_id = '5550101'`);
    expect((await officialsBoard(deps(), otto, ORG))!.officials.map((o) => o.id)).not.toContain("5550101");
    expect(await put(g1, 1, "5550101")).toMatchObject({ ok: false, message: expect.stringContaining("isn't marked for Winter") });
    await db.pool.query(`update org_officials set seasons = '{Winter}', inactive_by = 'x', inactive_at = now() where coach_id = '5550101'`);
    expect(await put(g1, 1, "5550101")).toMatchObject({ ok: false, message: expect.stringContaining("Inactive") });
    await db.pool.query(`update org_officials set inactive_by = null, inactive_at = null where coach_id = '5550101'`);
    expect(await put(g1, 3, "5550101")).toMatchObject({ ok: false });
    expect(await put(g1, 1, "5550101")).toEqual({ ok: true });
    expect(await put(g1, 2, "5550101")).toMatchObject({ ok: false, message: expect.stringContaining("already on this game") });
    expect(await put(g2, 1, "5550101")).toMatchObject({ ok: false, message: expect.stringContaining("already on a game then") });
    expect(await put(g3, 1, "5550101")).toEqual({ ok: true }); // 1 PM: after the 10 AM game ends
    // Move Rita from game 1 spot 1 to its spot 2. Not to game 2 at Red Bank (ends 12:30): she's on the 1 PM game at Signal
    // Mountain, back to back at another gym.
    expect(await put(g1, 2, "5550101", { gameId: g1, position: 1 })).toEqual({ ok: true });
    expect(await put(g2, 2, "5550101", { gameId: g1, position: 2 })).toMatchObject({ ok: false, message: expect.stringContaining("back to back") });
    let b = (await officialsBoard(deps(), otto, ORG))!;
    const spots = (id: string) =>
      b.days[0].gyms.flatMap((g) => g.games).find((x) => x.id === id)!.spots.map((s) => s.official?.id ?? null);
    expect([spots(g1), spots(g2), spots(g3)]).toEqual([[null, "5550101"], [null, null], ["5550101", null]]);
    // A failed move leaves her where she was.
    expect(await put(g2, 1, "5550101", { gameId: g3, position: 1 })).toMatchObject({ ok: false }); // g2 overlaps g1
    b = (await officialsBoard(deps(), otto, ORG))!;
    expect(spots(g3)).toEqual(["5550101", null]);
    // Someone else in a taken spot takes their place; clearing a spot.
    expect(await put(g3, 1, "5550102")).toEqual({ ok: true });
    expect(await put(g1, 2, null)).toEqual({ ok: true });
    b = (await officialsBoard(deps(), otto, ORG))!;
    expect([spots(g1), spots(g3)]).toEqual([[null, null], ["5550102", null]]);
    expect(b.open).toBe(5);
    // After the start, it stays as it is.
    const later = { pool: db.pool, now: () => new Date("2026-11-14T18:05:00Z") };
    expect(await assignOfficial(later, otto, ORG, { gameId: g3, position: 2, officialId: "5550101" })).toMatchObject({
      ok: false,
      message: expect.stringContaining("started"),
    });
  });

  it("takes one official off several games at once (a run in one gym); started games stay; only the group's Assigners", async () => {
    await assignOfficial(deps(), otto, ORG, { gameId: g1, position: 1, officialId: "5550101" });
    await assignOfficial(deps(), otto, ORG, { gameId: g3, position: 1, officialId: "5550101" });
    await assignOfficial(deps(), otto, ORG, { gameId: g3, position: 2, officialId: "5550102" });
    expect(await removeOfficialFrom(deps(), director, ORG, "5550101", [g1, g3])).toMatchObject({ ok: false });
    expect(await removeOfficialFrom(deps(), otto, ORG, "5550101", ["x"])).toMatchObject({ ok: false });
    const later = { pool: db.pool, now: () => new Date("2026-11-14T15:30:00Z") }; // game 1 has started
    expect(await removeOfficialFrom(later, otto, ORG, "5550101", [g1, g3])).toEqual({ ok: true, removed: 1 });
    const left = await db.pool.query("select scrimmage_id::text as g, coach_id from game_officials order by scrimmage_id, position");
    expect(left.rows).toEqual([
      { g: n1, coach_id: "5550101" },
      { g: n3, coach_id: "5550102" },
    ]);
  });

  it("an official's own games (their dashboard): soonest first, with their partner; gone once a game ends", async () => {
    await assignOfficial(deps(), otto, ORG, { gameId: g3, position: 1, officialId: "5550101" });
    await assignOfficial(deps(), otto, ORG, { gameId: g1, position: 2, officialId: "5550101" });
    await assignOfficial(deps(), otto, ORG, { gameId: g1, position: 1, officialId: "5550102" });
    const mine = await myOfficiating(deps(), "5550101");
    expect(mine.map((g) => [g.id, g.position, g.partner, g.group, g.away, g.place])).toEqual([
      [g1, 2, "Sam Ump", "SCO", "Signal 4G", "Signal Mountain MS"],
      [g3, 1, null, "SCO", "Signal 4G", "Signal Mountain MS"],
    ]);
    expect(mine[0].end.getTime() - mine[0].start.getTime()).toBe(90 * 60_000);
    const later = { pool: db.pool, now: () => new Date("2026-11-14T17:00:00Z") }; // the 10 AM game is over
    expect((await myOfficiating(later, "5550101")).map((g) => g.id)).toEqual([g3]);
    expect(await myOfficiating(deps(), "5550104")).toEqual([]);
  });

  it("a scrimmage changed to another group, or to a time that double-books, drops those officials", async () => {
    await assignOfficial(deps(), otto, ORG, { gameId: g1, position: 1, officialId: "5550101" });
    await assignOfficial(deps(), otto, ORG, { gameId: g3, position: 1, officialId: "5550101" });
    await assignOfficial(deps(), otto, ORG, { gameId: g3, position: 2, officialId: "5550102" });
    const form = (await upcomingScrimmages(deps(), "thunder", program)).find((s) => s.id === n3)!.form;
    // Game 3 moved to 10:30: Rita is on game 1 then, so she comes off it; Sam stays.
    expect(await updateScrimmage(deps(), director, "thunder", n3, { ...form, away: "", gymId: "", time: "10:30" })).toMatchObject({ ok: true });
    const spots = async (id: string) =>
      (await officialsBoard(deps(), otto, ORG))!.days[0].gyms.flatMap((g) => g.games).find((x) => x.id === id)!.spots.map((s) => s.official?.id ?? null);
    expect(await spots(g3)).toEqual([null, "5550102"]);
    expect(await spots(g1)).toEqual(["5550101", null]);
    // No officials: all of game 1's come off.
    const f1 = (await upcomingScrimmages(deps(), "thunder", program)).find((s) => s.id === n1)!.form;
    expect(await updateScrimmage(deps(), director, "thunder", n1, { ...f1, away: "", gymId: "", officials: "" })).toMatchObject({ ok: true });
    expect((await db.pool.query("select count(*)::int as n from game_officials where scrimmage_id = $1", [n1])).rows[0].n).toBe(0);
  });

  it("officials answer ✓ / ✗ on their own games before the start; the board shows it; a new time asks again", async () => {
    await assignOfficial(deps(), otto, ORG, { gameId: g1, position: 1, officialId: "5550101" });
    await assignOfficial(deps(), otto, ORG, { gameId: g3, position: 1, officialId: "5550101" });
    const rita = person("5550101");
    const sam = person("5550102");
    // The pop-up: both new games to accept; nothing for someone on none; never while viewed as.
    expect((await assignmentsToAccept(deps(), rita)).map((g) => g.id)).toEqual([g1, g3]);
    expect(await assignmentsToAccept(deps(), sam)).toEqual([]);
    expect(await assignmentsToAccept(deps(), Object.assign({}, rita, { actingBy: "x" }))).toEqual([]);
    expect(await answerGame(deps(), sam, { gameId: g1, answer: "yes" })).toMatchObject({ ok: false }); // not on it
    expect(await answerGame(deps(), rita, { gameId: g1, answer: "maybe" })).toMatchObject({ ok: false });
    expect(await answerGame(deps(), rita, { gameId: g1, answer: "yes" })).toEqual({ ok: true });
    expect(await answerGame(deps(), rita, { gameId: g3, answer: "no" })).toEqual({ ok: true });
    expect((await myOfficiating(deps(), "5550101")).map((g) => g.answer)).toEqual(["yes", "no"]);
    expect(await assignmentsToAccept(deps(), rita)).toEqual([]); // answered: no pop-up
    const board = (await officialsBoard(deps(), otto, ORG))!;
    const spot = (id: string) => board.days[0].gyms.flatMap((g) => g.games).find((x) => x.id === id)!.spots[0];
    expect([spot(g1).answer, spot(g3).answer]).toEqual(["yes", "no"]);
    // Confirmed: no cancelling (Earl, Dec 31). Ask to be replaced instead; only a confirmed game; the board shows it.
    expect(await answerGame(deps(), rita, { gameId: g1, answer: "no" })).toMatchObject({ ok: false, message: expect.stringContaining("Ask to be replaced") });
    expect(await answerGame(deps(), rita, { gameId: g1, answer: null })).toMatchObject({ ok: false });
    expect(await askReplacement(deps(), rita, { gameId: g3, note: "" })).toMatchObject({ ok: false }); // not confirmed
    expect(await askReplacement(deps(), sam, { gameId: g1, note: "" })).toMatchObject({ ok: false }); // not on it
    expect(await askReplacement(deps(), rita, { gameId: g1, note: "  Family   trip " })).toEqual({ ok: true });
    expect((await myOfficiating(deps(), "5550101"))[0]).toMatchObject({ answer: "yes", replaceAsked: true });
    const asked = (await officialsBoard(deps(), otto, ORG))!.days[0].gyms.flatMap((g) => g.games).find((x) => x.id === g1)!.spots[0];
    expect(asked.replace).toMatchObject({ note: "Family trip" });
    // Moved to the other spot of the same game: the answer stays. A different official in that spot: asks again.
    expect(await assignOfficial(deps(), otto, ORG, { gameId: g1, position: 2, officialId: "5550101", from: { gameId: g1, position: 1 } })).toEqual({ ok: true });
    expect((await myOfficiating(deps(), "5550101"))[0]).toMatchObject({ position: 2, answer: "yes" });
    // Game 1 moved half an hour: Rita answers again. Game 3 (not changed) keeps hers.
    const f1 = (await upcomingScrimmages(deps(), "thunder", program)).find((s) => s.id === n1)!.form;
    expect(await updateScrimmage(deps(), director, "thunder", n1, { ...f1, away: "", gymId: "", time: "09:30" })).toMatchObject({ ok: true });
    expect((await myOfficiating(deps(), "5550101")).map((g) => g.answer)).toEqual([null, "no"]);
    expect((await assignmentsToAccept(deps(), rita)).map((g) => g.id)).toEqual([g1]); // asked again
    expect(await assignmentsToAccept({ pool: db.pool, now: () => new Date("2026-11-14T15:00:00Z") }, rita)).toEqual([]); // started
    // Once a game has started, no more answers.
    const later = { pool: db.pool, now: () => new Date("2026-11-14T15:00:00Z") };
    expect(await answerGame(later, rita, { gameId: g1, answer: "yes" })).toMatchObject({ ok: false, message: expect.stringContaining("started") });
  });

  it("the card's title count (without building the board) matches the board: games and open spots; Assigners only", async () => {
    await assignOfficial(deps(), otto, ORG, { gameId: g1, position: 1, officialId: "5550101" });
    await assignOfficial(deps(), otto, ORG, { gameId: g3, position: 2, officialId: "5550102" });
    const board = (await officialsBoard(deps(), otto, ORG))!;
    expect(await officiatingSummary(deps(), otto, ORG)).toEqual({ games: board.days.reduce((n, d) => n + d.games, 0), open: board.open, soon: soonOf(board) });
    expect(await officiatingSummary(deps(), otto, ORG)).toEqual({ games: 3, open: 4, soon: 4 }); // Saturday's games: within 6 days
    // Just under 6 days out: red now (Earl, Dec 31: 6 days, was 96 hours).
    expect((await officiatingSummary({ pool: db.pool, now: () => new Date("2026-11-08T16:00:00Z") }, otto, ORG))!.soon).toBeGreaterThan(0);
    // A week out: the same open spots, but none within 6 days, so nothing flashes red.
    const early = { pool: db.pool, now: () => new Date("2026-11-07T15:00:00Z") };
    expect(await officiatingSummary(early, otto, ORG)).toEqual({ games: 3, open: 4, soon: 0 });
    expect(soonOf((await officialsBoard(early, otto, ORG))!)).toBe(0);
    expect(await officiatingSummary(deps(), director, ORG)).toBeNull();
  });

  it("League games at a gym the group officiates: on its board, assigned like scrimmages, on the ref's dashboard and scoresheet", async () => {
    const prog = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter League', '2026-11-01', '2027-02-28', '2026-10-01', '2027-02-14', 't', 't') returning id::text`,
      )
    ).rows[0].id;
    await db.pool.query(
      `insert into partners (name, kind, hosts_games, registers_teams, approved, created_by) values ('Baylor School', 'School', true, false, true, 't');
       insert into partner_gyms (partner_id, name, address, created_by) select id, 'Main Gym', '171 Baylor School Rd', 't' from partners;
       insert into partner_courts (gym_id, name, created_by) select id, 'Court 1', 't' from partner_gyms;
       insert into scenic_divisions (program_id, gender, grade_low, grade_high) values (${prog}, 'Boys', 5, 5);
       insert into scenic_grade_groups (division_id, grade, level) select id, 5, 'COMP' from scenic_divisions;
       insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups;
       insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, coach_id, created_by, updated_by)
         values ('Hawks', 'Boys', 5, 5, 'COMP', '5550001', '5550001', 't', 't'), ('Magic', 'Boys', 5, 5, 'COMP', '5550001', '5550001', 't', 't');
       insert into scenic_registrations (program_id, team_id, pool_id, registered_by) select ${prog}, id, (select id from scenic_pools), 't' from scenic_teams;`,
    );
    const gym = (await db.pool.query<{ id: string }>("select id::text from partner_gyms")).rows[0].id;
    const court = (await db.pool.query<{ id: string }>("select id::text from partner_courts")).rows[0].id;
    const [a, b] = (await db.pool.query<{ id: string }>("select id::text from scenic_teams order by id")).rows.map((r) => r.id);
    // Nov 14, 11:30 AM: overlaps Rita's 10 AM scrimmage (90 minutes).
    const m = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side, court_key, starts)
         select $1, id, '2026-11-14', $2, $3, 't', 'a', $4, '11:00' from scenic_divisions returning id::text`,
        [prog, a, b, court],
      )
    ).rows[0].id;
    const key = `m${m}`;
    // Not on the board until the gym has this officials group.
    let board = (await officialsBoard(deps(), otto, ORG))!;
    expect(board.days.flatMap((d) => d.gyms.flatMap((g) => g.games)).some((x) => x.id === key)).toBe(false);
    await db.pool.query("insert into gym_officials (org, gym_key, officials_org, set_by) values ('scenic-city', $1, $2, 't')", [`p${gym}`, ORG]);
    board = (await officialsBoard(deps(), otto, ORG))!;
    const game = board.days.flatMap((d) => d.gyms.flatMap((g) => g.games)).find((x) => x.id === key)!;
    expect(game).toMatchObject({ kind: "League", home: "Hawks", away: "Magic", orgName: "Scenic City Basketball" });
    expect((await officiatingSummary(deps(), otto, ORG))!.games).toBe(4); // 3 scrimmages and the League game
    await assignOfficial(deps(), otto, ORG, { gameId: g1, position: 1, officialId: "5550101" });
    expect(await assignOfficial(deps(), otto, ORG, { gameId: key, position: 1, officialId: "5550101" })).toMatchObject({
      ok: false,
      message: expect.stringContaining("already on a game then"),
    });
    expect(await assignOfficial(deps(), otto, ORG, { gameId: key, position: 1, officialId: "5550102" })).toEqual({ ok: true });
    expect((await myOfficiating(deps(), "5550102")).map((x) => [x.id, x.kind, x.place])).toEqual([[key, "League", "Main Gym · Court 1"]]);
    expect(await answerGame(deps(), person("5550102"), { gameId: key, answer: "yes" })).toEqual({ ok: true });
    // The League's scoresheet for that gym prints the ref.
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550008', 'scenic-city', 'scheduling', 't')");
    await grant(db.pool, "5550008 scenic-city Director");
    expect((await gymScoresheets({ pool: db.pool }, otto, "2026-11-14", `p${gym}`))!.sheets[0].officials).toEqual(["Sam Ump"]);
    // Moved to another time on the Grid: its officials come off.
    await db.pool.query("update scenic_matchups set starts = '12:00' where id = $1", [m]);
    expect(await myOfficiating(deps(), "5550102")).toEqual([]);
  });
  it("officials per game: the group sets each grade's number (up to 3), never under the League's minimum", async () => {
    const prog = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter League', '2026-11-01', '2027-02-28', '2026-10-01', '2027-02-14', 't', 't') returning id::text`,
      )
    ).rows[0].id;
    await db.pool.query(
      `insert into partners (name, kind, hosts_games, registers_teams, approved, created_by) values ('Baylor School', 'School', true, false, true, 't');
       insert into partner_gyms (partner_id, name, address, created_by) select id, 'Main Gym', '171 Baylor School Rd', 't' from partners;
       insert into partner_courts (gym_id, name, created_by) select id, 'Court 1', 't' from partner_gyms;
       insert into scenic_divisions (program_id, gender, grade_low, grade_high) values (${prog}, 'Boys', 5, 5);
       insert into scenic_grade_groups (division_id, grade, level) select id, 5, 'COMP' from scenic_divisions;
       insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups;
       insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, coach_id, created_by, updated_by)
         values ('Hawks', 'Boys', 5, 5, 'COMP', '5550001', '5550001', 't', 't'), ('Magic', 'Boys', 5, 5, 'COMP', '5550001', '5550001', 't', 't');
       insert into scenic_registrations (program_id, team_id, pool_id, registered_by) select ${prog}, id, (select id from scenic_pools), 't' from scenic_teams;`,
    );
    const gym = (await db.pool.query<{ id: string }>("select id::text from partner_gyms")).rows[0].id;
    const court = (await db.pool.query<{ id: string }>("select id::text from partner_courts")).rows[0].id;
    const [a, b] = (await db.pool.query<{ id: string }>("select id::text from scenic_teams order by id")).rows.map((r) => r.id);
    const m = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side, court_key, starts)
         select $1, id, '2026-11-14', $2, $3, 't', 'a', $4, '15:00' from scenic_divisions returning id::text`,
        [prog, a, b, court],
      )
    ).rows[0].id;
    await db.pool.query("insert into gym_officials (org, gym_key, officials_org, set_by) values ('scenic-city', $1, $2, 't')", [`p${gym}`, ORG]);
    const spots = async () =>
      (await officialsBoard(deps(), otto, ORG))!.days.flatMap((d) => d.gyms.flatMap((g) => g.games)).find((x) => x.id === `m${m}`)!.spots.length;
    expect(await spots()).toBe(2); // the standard: 5th grade, 2
    // The group sets 3 for 5th grade: a third spot, which takes an official.
    expect(await setCrewSize(deps(), otto, ORG, 5, 3)).toEqual({ ok: true });
    expect(await spots()).toBe(3);
    expect(await assignOfficial(deps(), otto, ORG, { gameId: `m${m}`, position: 3, officialId: "5550102" })).toEqual({ ok: true });
    expect((await crewSizes(db.pool, ORG, now)).find((r) => r.grade === 5)).toMatchObject({ officials: 3, standard: 2, floor: 2 });
    // Under the League's minimum (the standard, 2): refused.
    expect(await setCrewSize(deps(), otto, ORG, 5, 1)).toMatchObject({ ok: false, message: "The League's minimum for 5th is 2 officials." });
    // The League lowers its minimum to 1: the group may set 1.
    await grant(db.pool, "5550001 scenic-city Director");
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550001', 'scenic-city', 'programs', 't') on conflict do nothing");
    const events = person("5550001");
    expect(await setProgramCrewMinimum(deps(), otto, prog, 5, 1)).toMatchObject({ ok: false });
    expect(await setProgramCrewMinimum(deps(), events, prog, 5, 1)).toEqual({ ok: true });
    expect(await setCrewSize(deps(), otto, ORG, 5, 1)).toEqual({ ok: true });
    expect(await spots()).toBe(1);
    // The League raises it to 3: its games take 3 whatever the group set.
    expect(await setProgramCrewMinimum(deps(), events, prog, 5, 3)).toEqual({ ok: true });
    expect(await spots()).toBe(3);
    // Only the group's Admins and Directors of Officials; never 4.
    expect(await setCrewSize(deps(), person("5550102"), ORG, 5, 3)).toMatchObject({ ok: false });
    expect(await setCrewSize(deps(), otto, ORG, 5, 4)).toMatchObject({ ok: false, message: "Pick 1 to 3 officials." });
  });
  it("team conflicts: an official marks a League team with the reason; the board shows it and they can't be put on its games", async () => {
    const prog = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter League', '2026-11-01', '2027-02-28', '2026-10-01', '2027-02-14', 't', 't') returning id::text`,
      )
    ).rows[0].id;
    await db.pool.query(
      `insert into partners (name, kind, hosts_games, registers_teams, approved, created_by) values ('Baylor School', 'School', true, false, true, 't');
       insert into partner_gyms (partner_id, name, address, created_by) select id, 'Main Gym', '171 Baylor School Rd', 't' from partners;
       insert into partner_courts (gym_id, name, created_by) select id, 'Court 1', 't' from partner_gyms;
       insert into scenic_divisions (program_id, gender, grade_low, grade_high) values (${prog}, 'Boys', 5, 5);
       insert into scenic_grade_groups (division_id, grade, level) select id, 5, 'COMP' from scenic_divisions;
       insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups;
       insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, coach_id, created_by, updated_by)
         values ('Hawks', 'Boys', 5, 5, 'COMP', '5550001', '5550001', 't', 't'), ('Magic', 'Boys', 5, 5, 'COMP', '5550001', '5550001', 't', 't');
       insert into scenic_registrations (program_id, team_id, pool_id, registered_by) select ${prog}, id, (select id from scenic_pools), 't' from scenic_teams;`,
    );
    const gym = (await db.pool.query<{ id: string }>("select id::text from partner_gyms")).rows[0].id;
    const court = (await db.pool.query<{ id: string }>("select id::text from partner_courts")).rows[0].id;
    const [a, b] = (await db.pool.query<{ id: string }>("select id::text from scenic_teams order by id")).rows.map((r) => r.id);
    const m = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side, court_key, starts)
         select $1, id, '2026-11-15', $2, $3, 't', 'a', $4, '11:00' from scenic_divisions returning id::text`,
        [prog, a, b, court],
      )
    ).rows[0].id;
    const key = `m${m}`;
    await db.pool.query("insert into gym_officials (org, gym_key, officials_org, set_by) values ('scenic-city', $1, $2, 't')", [`p${gym}`, ORG]);
    const rita = person("5550101");
    // The teams to pick from: only the Leagues the group officiates for (approved); a reason is required; only officials.
    expect(await conflictTeams(db.pool, "5550101", "2026-11-12")).toEqual([]);
    expect(await addConflict(deps(), rita, b, "My son plays on Magic")).toMatchObject({ ok: false, message: expect.stringContaining("officiates") });
    await db.pool.query("insert into officiating_partnerships (officials_org, for_org, status, requested_by) values ($1, 'scenic-city', 'approved', 't')", [ORG]);
    expect(await conflictTeams(db.pool, "5550101", "2026-11-12")).toEqual([
      { id: a, label: "Hawks", group: "Winter League · 5th Boys COMP" },
      { id: b, label: "Magic", group: "Winter League · 5th Boys COMP" },
    ]);
    expect(await conflictTeams(db.pool, "5550104", "2026-11-12")).toEqual([]); // not an official
    expect(await addConflict(deps(), rita, b, "  ")).toMatchObject({ ok: false });
    expect(await addConflict(deps(), person("5550104"), b, "my son")).toEqual({ ok: false, message: "Only officials mark team conflicts." });
    expect(await addConflict(deps(), rita, b, "My son plays on Magic")).toEqual({ ok: true });
    const mine = await myConflicts(db.pool, "5550101");
    expect(mine).toMatchObject([{ teamId: b, team: "Magic · 5th Boys COMP", reason: "My son plays on Magic" }]);
    // The board knows; assigning is refused; another official is fine.
    const board = (await officialsBoard(deps(), otto, ORG))!;
    expect(board.conflicts).toEqual({ "5550101": { [key]: "Magic: My son plays on Magic" } });
    expect(await assignOfficial(deps(), otto, ORG, { gameId: key, position: 1, officialId: "5550101" })).toEqual({
      ok: false,
      message: "Rita Ref has a conflict with this game (Magic: My son plays on Magic).",
    });
    expect(await assignOfficial(deps(), otto, ORG, { gameId: key, position: 1, officialId: "5550102" })).toEqual({ ok: true });
    // Only the official takes theirs off; then they can be assigned.
    expect(await removeConflict(deps(), otto, mine[0].id)).toMatchObject({ ok: false });
    expect(await removeConflict(deps(), rita, mine[0].id)).toEqual({ ok: true });
    expect(await assignOfficial(deps(), otto, ORG, { gameId: key, position: 2, officialId: "5550101" })).toEqual({ ok: true });
  });

  it("📣 Looking for officials: free officials for a Game Day, most games worked first; not Recruits, not ones on it or unavailable", async () => {
    expect(await assignOfficial(deps(), otto, ORG, { gameId: g1, position: 1, officialId: "5550101" })).toEqual({ ok: true });
    // Saturday itself: Rita's on a game, Rick's a Recruit, so only Sam.
    expect((await lookingForOfficials(deps(), otto, ORG, "2026-11-14"))!.map((o) => [o.name, o.games, o.level])).toEqual([["Sam Ump", 0, null]]);
    // The week after (Rita has worked one by then): Rita first, then Sam.
    const later = { pool: db.pool, now: () => new Date("2026-11-16T15:00:00Z") };
    expect((await lookingForOfficials(later, otto, ORG, "2026-11-21"))!.map((o) => [o.name, o.games, o.cell])).toEqual([
      ["Rita Ref", 1, "4235550101"], // Certified
      ["Sam Ump", 0, "4235550102"],
    ]);
    // Sam said he can't work the 21st: left off.
    const day = (await db.pool.query<{ id: string }>("insert into game_days (day, created_by) values ('2026-11-21', 't') returning id::text")).rows[0].id;
    await db.pool.query(`insert into official_availability (org, coach_id, game_day_id, all_day, hours, set_at) values ('${ORG}', '5550102', $1, false, '{}', now())`, [day]);
    expect((await lookingForOfficials(later, otto, ORG, "2026-11-21"))!.map((o) => o.name)).toEqual(["Rita Ref"]);
    // Only the group's Assigners.
    expect(await lookingForOfficials(deps(), person("5550101"), ORG, "2026-11-14")).toBeNull();
  });

  it("after a game: its Assigners put down who actually officiated (last 14 days); ratings and the mark follow", async () => {
    const prog = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter League', '2026-11-01', '2027-02-28', '2026-10-01', '2027-02-14', 't', 't') returning id::text`,
      )
    ).rows[0].id;
    await db.pool.query(
      `insert into partners (name, kind, hosts_games, registers_teams, approved, created_by) values ('Baylor School', 'School', true, false, true, 't');
       insert into partner_gyms (partner_id, name, address, created_by) select id, 'Main Gym', '171 Baylor School Rd', 't' from partners;
       insert into partner_courts (gym_id, name, created_by) select id, 'Court 1', 't' from partner_gyms;
       insert into scenic_divisions (program_id, gender, grade_low, grade_high) values (${prog}, 'Boys', 5, 5);
       insert into scenic_grade_groups (division_id, grade, level) select id, 5, 'COMP' from scenic_divisions;
       insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups;
       insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, coach_id, created_by, updated_by)
         values ('Hawks', 'Boys', 5, 5, 'COMP', '5550001', '5550001', 't', 't'), ('Magic', 'Boys', 5, 5, 'COMP', '5550001', '5550001', 't', 't');
       insert into scenic_registrations (program_id, team_id, pool_id, registered_by) select ${prog}, id, (select id from scenic_pools), 't' from scenic_teams;`,
    );
    const gym = (await db.pool.query<{ id: string }>("select id::text from partner_gyms")).rows[0].id;
    const court = (await db.pool.query<{ id: string }>("select id::text from partner_courts")).rows[0].id;
    const [a, b] = (await db.pool.query<{ id: string }>("select id::text from scenic_teams order by id")).rows.map((r) => r.id);
    const m = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side, court_key, starts)
         select $1, id, '2026-11-14', $2, $3, 't', 'a', $4, '11:00' from scenic_divisions returning id::text`,
        [prog, a, b, court],
      )
    ).rows[0].id;
    const key = `m${m}`;
    await db.pool.query("insert into gym_officials (org, gym_key, officials_org, set_by) values ('scenic-city', $1, $2, 't')", [`p${gym}`, ORG]);
    await db.pool.query("insert into official_ratings (matchup_id, coach_id, rating) values ($1, '5550001', 4)", [m]);
    const after = { pool: db.pool, now: () => new Date("2026-11-14T20:00:00Z") }; // 3 PM, the game played
    // Before it starts: the board, not here.
    expect(await setWorked(deps(), otto, ORG, { gameId: key, position: 1, officialId: "5550101" })).toMatchObject({ ok: false, message: expect.stringContaining("hasn't started") });
    expect(await playedGames(after, person("5550102"), ORG)).toBeNull();
    expect(await setWorked(after, person("5550102"), ORG, { gameId: key, position: 1, officialId: "5550101" })).toMatchObject({ ok: false });
    const list = (await playedGames(after, otto, ORG))!;
    expect(list.games.find((g) => g.id === key)).toMatchObject({ home: "Hawks", spots: [{ official: null }, { official: null }] });
    expect(list.officials.map((o) => o.id)).toEqual(["5550101", "5550102"]); // no Recruit
    expect(await setWorked(after, otto, ORG, { gameId: key, position: 1, officialId: "5550103" })).toMatchObject({ ok: false, message: expect.stringContaining("Recruit") });
    expect(await setWorked(after, otto, ORG, { gameId: key, position: 1, officialId: "5550101" })).toEqual({ ok: true });
    expect(await setWorked(after, otto, ORG, { gameId: key, position: 2, officialId: "5550101" })).toMatchObject({ ok: false, message: expect.stringContaining("other spot") });
    expect(await setWorked(after, otto, ORG, { gameId: key, position: 2, officialId: "5550102" })).toEqual({ ok: true });
    const game = (await playedGames(after, otto, ORG))!.games.find((g) => g.id === key)!;
    expect(game.spots.map((s) => [s.official?.id, s.fixedBy])).toEqual([
      ["5550101", "P 5550008"],
      ["5550102", "P 5550008"],
    ]);
    expect((await db.pool.query("select officials from official_ratings where matchup_id = $1", [m])).rows[0].officials).toEqual(["5550101", "5550102"]);
    // Nobody in spot 2 after all.
    expect(await setWorked(after, otto, ORG, { gameId: key, position: 2, officialId: null })).toEqual({ ok: true });
    expect((await db.pool.query("select officials from official_ratings where matchup_id = $1", [m])).rows[0].officials).toEqual(["5550101"]);
    // More than 14 days later: no longer.
    const late = { pool: db.pool, now: () => new Date("2026-12-01T20:00:00Z") };
    expect(await setWorked(late, otto, ORG, { gameId: key, position: 2, officialId: "5550102" })).toMatchObject({ ok: false, message: expect.stringContaining("14 days") });
    expect((await playedGames(late, otto, ORG))!.games.some((g) => g.id === key)).toBe(false);
  });
});
