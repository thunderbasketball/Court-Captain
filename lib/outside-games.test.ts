import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, grant } from "./testing/db";
import { addOutsideGame, addOutsideGames, askGroup, outsideCard, removeOutsideGame } from "./outside-games";
import { decideOfficiating, gamesAsks } from "./officiating";
import { assignOfficial, myOfficiating, officialsBoard } from "./officiating-schedule";

const ORG = "ft-o";
const REFS = "sco-test";

describe("CourtGames: other league games for an officials group", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const now = new Date("2026-12-07T15:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => now });
  const person = (coachId: string) => ({ coachId, firstName: "P", lastName: coachId, isDirector: false, thunderAreas: [] }) as never;
  const fran = person("5550201"); // Fort Oglethorpe's Admin
  const otto = person("5550208"); // the officials group's Director of Officials
  let courtKey = "";
  const game = (over: object = {}) => ({ officialsOrg: REFS, courtKey, date: "2026-12-12", time: "10:00", officials: "2", level: "COMP", ...over });

  it("asks the group, which accepts; then games go on its board with the League's, never on top of a League game", async () => {
    await db.reset();
    await db.pool.query(
      `insert into organizations (slug, name, short_name, kind) values ('${ORG}', 'Fort Oglethorpe Rec', 'FO', 'Organization'), ('${REFS}', 'Test Officials', 'TO', 'Officials');
       insert into org_role_types (org, role) select o, r from unnest(array['${ORG}', '${REFS}']) o, unnest(array['Request', 'Coach', 'Director', 'Admin', 'Owner']) r;
       insert into users (coach_id, first_name, last_name, cell) values ('5550201', 'Fran', 'Admin', '4235550201'), ('5550208', 'Otto', 'X', '4235550208'),
         ('5550301', 'Rita', 'Ref', '4235550301');
       insert into org_features (org, feature, source, turned_on_by) values ('${REFS}', 'court-officials', 'setup', 't'), ('${REFS}', 'court-sync', 'setup', 't');
       insert into org_officials (org, coach_id, level, added_by) values ('${REFS}', '5550301', 'Certified', 'x');
       update org_officials set inactive_by = null, inactive_at = null, seasons = '{Spring,Fall,Winter}';`,
    );
    await grant(db.pool, `5550201 ${ORG} Admin`);
    await grant(db.pool, `5550208 ${REFS} Director`);
    await db.pool.query(`insert into director_areas (coach_id, org, area, granted_by) values ('5550208', '${REFS}', 'officials', 't')`);
    const gym = (await db.pool.query<{ id: string }>(`insert into gyms (name, org, address) values ('FO Gym', '${ORG}', '1 Main St') returning id::text`)).rows[0].id;
    const court = (await db.pool.query<{ id: string }>("insert into courts (gym_id, name) values ($1, 'Main') returning id::text", [gym])).rows[0].id;
    courtKey = `${gym}-${court}`;

    // Without CourtGames: no card, no games.
    expect(await outsideCard(deps(), fran, ORG)).toBeNull();
    expect(await addOutsideGame(deps(), fran, ORG, game())).toMatchObject({ ok: false });
    await db.pool.query(`insert into org_features (org, feature, source, turned_on_by) values ('${ORG}', 'court-games', 'setup', 't')`);
    expect(await outsideCard(deps(), fran, ORG)).toBeNull(); // CourtGames needs CourtSync
    await db.pool.query(`insert into org_features (org, feature, source, turned_on_by) values ('${ORG}', 'court-sync', 'setup', 't')`);
    // Not accepted yet: the group is listed to ask, games refused.
    let card = (await outsideCard(deps(), fran, ORG))!;
    expect(card.groups).toEqual([]);
    expect(card.asks).toMatchObject([{ org: REFS, status: "none" }]);
    expect(await addOutsideGame(deps(), fran, ORG, game())).toMatchObject({ ok: false, message: expect.stringContaining("accepted") });
    expect(await askGroup(deps(), otto, ORG, REFS)).toMatchObject({ ok: false }); // not theirs to ask
    expect(await askGroup(deps(), fran, ORG, REFS)).toEqual({ ok: true });
    // The group decides (not the organization).
    const asks = (await gamesAsks({ pool: db.pool }, otto, REFS))!;
    expect(asks).toMatchObject([{ name: "Fort Oglethorpe Rec", status: "pending" }]);
    expect(await decideOfficiating(deps(), fran, asks[0].id, true)).toMatchObject({ ok: false });
    expect(await decideOfficiating(deps(), otto, asks[0].id, true)).toEqual({ ok: true });
    card = (await outsideCard(deps(), fran, ORG))!;
    expect(card.groups).toEqual([{ slug: REFS, name: "Test Officials" }]);

    // A League game on that court 10:00–10:55: a game on top of it is refused; at 11:00 it's fine.
    const prog = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by, game_minutes)
         values ('League', 'Winter', '2026-12-05', '2027-02-28', '2026-10-01', '2027-02-14', 't', 't', 55) returning id::text`,
      )
    ).rows[0].id;
    await db.pool.query(
      `insert into scenic_divisions (program_id, gender, grade_low, grade_high) values (${prog}, 'Boys', 5, 5);
       insert into scenic_grade_groups (division_id, grade, level) select id, 5, 'COMP' from scenic_divisions;
       insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups;
       insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, coach_id, created_by, updated_by)
         values ('Hawks', 'Boys', 5, 5, 'COMP', '5550201', '5550201', 't', 't'), ('Magic', 'Boys', 5, 5, 'COMP', '5550201', '5550201', 't', 't');
       insert into scenic_registrations (program_id, team_id, pool_id, registered_by) select ${prog}, id, (select id from scenic_pools), 't' from scenic_teams;
       insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side, court_key, starts)
         select ${prog}, (select id from scenic_divisions), '2026-12-12', min(id), max(id), 't', 'a', 'o${gym}-${court}', '10:00' from scenic_teams;`,
    );
    expect(await addOutsideGame(deps(), fran, ORG, game({ time: "10:30" }))).toMatchObject({
      ok: false,
      message: expect.stringContaining("Hawks vs Magic (Scenic City League)"),
    });
    expect(await addOutsideGame(deps(), fran, ORG, game({ courtKey: `${gym}-gym`, time: "11:00" }))).toMatchObject({ ok: false }); // it has courts: pick one
    expect(await addOutsideGame(deps(), fran, ORG, game({ officials: "4", time: "11:00" }))).toMatchObject({ ok: false, message: "Pick 1 to 3 officials." });
    expect(await addOutsideGame(deps(), fran, ORG, game({ level: "AAU", time: "11:00" }))).toMatchObject({ ok: false, message: "Pick REC or COMP." });
    const added = await addOutsideGame(deps(), fran, ORG, game({ time: "11:00" }));
    expect(added).toMatchObject({ ok: true });
    expect(await addOutsideGame(deps(), fran, ORG, game({ time: "11:30" }))).toMatchObject({ ok: false, message: expect.stringContaining("another game you entered") });
    const k1 = await addOutsideGame(deps(), fran, ORG, game({ time: "12:00", officials: "1", level: "REC" }));
    expect(k1).toMatchObject({ ok: true });

    // On the group's board, tagged with the league, at the gym's card; assigned and accepted like any game.
    const key = `x${(added as { id: string }).id}`;
    const board = (await officialsBoard(deps(), otto, REFS))!;
    const x = board.days.flatMap((d) => d.gyms.flatMap((g) => g.games)).find((g) => g.id === key)!;
    expect(x).toMatchObject({ kind: "Other league", league: "FO", home: "COMP game", away: "", gym: `L:o${gym}`, court: "Main" });
    expect(x.spots).toHaveLength(2);
    const one = board.days.flatMap((d) => d.gyms.flatMap((g) => g.games)).find((g) => g.id === `x${(k1 as { id: string }).id}`)!;
    expect(one).toMatchObject({ home: "REC game" });
    expect(one.spots).toHaveLength(1); // 1 official picked
    expect(await assignOfficial(deps(), otto, REFS, { gameId: key, position: 1, officialId: "5550301" })).toEqual({ ok: true });
    expect((await myOfficiating(deps(), "5550301")).map((g) => [g.id, g.league, g.home])).toEqual([[key, "FO", "COMP game"]]);
    expect((await outsideCard(deps(), fran, ORG))!.games).toMatchObject([
      { name: "COMP game", place: "FO Gym · Main", refs: 2, officials: [{ position: 1, name: "Rita Ref", answer: null }] },
      { name: "REC game", refs: 1, officials: [] },
    ]);

    // Taken off before it starts: its officials come off with it.
    expect(await removeOutsideGame(deps(), otto, (added as { id: string }).id)).toMatchObject({ ok: false });
    expect(await removeOutsideGame(deps(), fran, (added as { id: string }).id)).toEqual({ ok: true });
    expect(await myOfficiating(deps(), "5550301")).toEqual([]);

    // Add many (one court and date): all or none, saying which game can't go in; never two at once in the list.
    const many = (games: object[]) => addOutsideGames(deps(), fran, ORG, { officialsOrg: REFS, courtKey, date: "2026-12-12", games });
    const row = (time: string, officials = "2", minutes = "60") => ({ time, officials, minutes });
    const count = async () => (await outsideCard(deps(), fran, ORG))!.games.length;
    const before = await count();
    expect(await many([])).toMatchObject({ ok: false, message: "Add at least one game." });
    expect(await many(Array.from({ length: 31 }, (_, i) => row(`${String(13 + Math.floor(i / 6)).padStart(2, "0")}:${String((i % 6) * 10).padStart(2, "0")}`)))).toMatchObject({ ok: false, message: "Up to 30 games at a time." });
    expect(await many([row("14:00"), row("15:00", "")])).toMatchObject({ ok: false, message: "The 3:00 PM game: Pick 1 to 3 officials." });
    expect(await many([row("14:00"), row("15:00", "2", "200")])).toMatchObject({ ok: false, message: "The 3:00 PM game: Pick a game length of 30 to 120 minutes." });
    expect(await many([row("14:00"), row("14:45")])).toMatchObject({ ok: false, message: expect.stringMatching(/^The 2:45 PM game: That court is taken then: .*another game you entered.*Nothing was saved\.$/) }); // 60 minutes from 2
    expect(await many([row("14:00"), row("12:30")])).toMatchObject({ ok: false, message: expect.stringContaining("The 12:30 PM game:") }); // the REC game at 12
    expect(await count()).toBe(before); // nothing saved
    const ok = await many([row("14:00", "1"), row("15:00", "2", "45"), row("15:45", "2", "45")]); // back to back
    expect(ok).toMatchObject({ ok: true, ids: [expect.any(String), expect.any(String), expect.any(String)] });
    expect((await outsideCard(deps(), fran, ORG))!.games.slice(-3).map((g) => [g.name, g.refs, g.minutes])).toEqual([["Game", 1, 60], ["Game", 2, 45], ["Game", 2, 45]]);
    // On the board as long as entered.
    const b2 = (await officialsBoard(deps(), otto, REFS))!.days.flatMap((d) => d.gyms.flatMap((g) => g.games)).find((g) => g.id === `x${(ok as { ids: string[] }).ids[1]}`)!;
    expect([b2.home, new Date(b2.end).getTime() - new Date(b2.start).getTime()]).toEqual(["Game", 45 * 60_000]);
  });
});
