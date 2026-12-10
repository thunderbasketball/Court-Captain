import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { addSnapshotPlayer, leagueRosters, setSnapshotPlayer } from "./roster-snapshot";
import { acceptRosterDiff, orgRosterDiffs, rosterRows, teamRosterDiffs, type RosterLine } from "./roster-variance";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, firstName: string): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;
const dee = person("9913694", "Dee"); // Scenic City Director of Programs
const kim = person("5550101", "Kim"); // a coach

describe("roster differences, line for line", () => {
  it("lines up the same player; a corrected name shares a line; twins don't; a blank number isn't a change", () => {
    const p = (first: string, last: string, number: string | null, birthdate: string | null): RosterLine => ({ first, last, number, birthdate, differs: false });
    const rows = rosterRows(
      [p("Jon", "Cox", "4", "2016-01-01"), p("Al", "Bay", "1", "2016-02-02"), p("Ed", "Twin", null, "2016-03-03"), p("Gus", "Gone", "7", null)],
      [p("John", "Cox", "4", "2016-01-01"), p("AL", "Bay ", null, "2016-02-02"), p("Max", "Twin", "8", "2016-03-03"), p("Moe", "Twin", "9", "2016-03-03")],
    );
    expect(rows.map((r) => [r.locked?.first ?? null, r.team?.first ?? null, r.change])).toEqual([
      ["Al", "AL", null],
      ["Jon", "John", "name"],
      ["Gus", null, "off"],
      ["Ed", null, "off"],
      [null, "Max", "add"],
      [null, "Moe", "add"],
    ]);
  });
});

describe("League rosters: the snapshot at a team's 1st game", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("saved before the first change after the 1st game (a forfeit counts); later changes don't touch it; a Director fixes it", async () => {
    // The database's own clock decides for roster changes: games are set around the real now.
    const deps = { pool: db.pool, now: () => new Date() };
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const q = async <T extends object = { id: string }>(sql: string, p: unknown[] = []) => (await db.pool.query<T>(sql, p)).rows;
    await q("insert into users (coach_id, first_name, last_name, cell) values ('9913694', 'Dee', 'X', '4239913694'), ('5550101', 'Kim', 'X', '7065062534')");
    await grant(db.pool, "9913694 scenic-city Director", "5550101 scenic-city Solo");
    await q("insert into director_areas (coach_id, org, area, granted_by) values ('9913694', 'scenic-city', 'teams', 't')");
    const prog = (
      await q(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter', $1, $2, $1, $2, 't', 't') returning id::text`,
        [day(-30), day(60)],
      )
    )[0].id;
    const div = (await q("insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Boys', 4, 5) returning id::text", [prog]))[0].id;
    await q("insert into scenic_grade_groups (division_id, grade, level) values ($1, 5, 'COMP')", [div]);
    await q("insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups");
    const team = async (name: string) =>
      (
        await q(
          `insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, created_by, updated_by)
           values ($1, 'Boys', 5, 5, 'COMP', '5550101', 't', 't') returning id::text`,
          [name],
        )
      )[0].id;
    const [a, b, c, d] = [await team("A"), await team("B"), await team("C"), await team("D")];
    await q("insert into scenic_registrations (program_id, team_id, pool_id, registered_by) select $1, t.id, (select id from scenic_pools), 't' from scenic_teams t", [prog]);
    // An organization's team (its roster is kept there) and a Thunder team play too.
    await q("insert into organizations (slug, name, short_name, kind) values ('chatt', 'Chatt', 'Chatt', 'Organization')");
    const ot = (
      await q("insert into org_teams (org, name, gender, grade_low, grade, level, created_by) values ('chatt', 'O', 'Boys', 5, 5, 'COMP', 't') returning id::text")
    )[0].id;
    await q("insert into partners (name, kind, hosts_games, registers_teams, approved, created_by, org_slug) values ('Chatt', 'Organization', false, true, true, 't', 'chatt')");
    const o = (
      await q(
        `insert into scenic_teams (name, gender, grade_low, grade, level, org_team_id, partner_id, created_by, updated_by)
         select 'O', 'Boys', 5, 5, 'COMP', $1, id, 't', 't' from partners where org_slug = 'chatt' returning id::text`,
        [ot],
      )
    )[0].id;
    await q("insert into scenic_registrations (program_id, team_id, pool_id, registered_by) select $1, $2, id, 't' from scenic_pools", [prog, o]);
    const add = (t: string, first: string, jersey: string) =>
      q("insert into scenic_team_players (team_id, first_name, last_name, grade, jersey, birthdate, added_by) values ($1, $2, 'P', 5, $3, '2016-05-03', 't')", [t, first, jersey]);
    const addOrg = (first: string) => q("insert into org_team_players (team_id, first_name, last_name, grade, jersey, added_by) values ($1, $2, 'P', 5, '9', 't')", [ot, first]);
    for (const t of [a, b, c, d]) await add(t, "Ava", "12");
    await addOrg("Ona");
    const game = (x: string, y: string, on: string, extra = "") =>
      q(
        `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, court_key, starts ${extra ? ", forfeit, scored_by, scored_at" : ""})
         values ($1, $2, $3, least($4::bigint, $5::bigint), greatest($4::bigint, $5::bigint), 't', $6, '10:00' ${extra})`,
        [prog, div, on, x, y, `${x}${y}`],
      );
    await game(a, b, day(-2)); // played
    await game(c, d, day(2)); // not yet
    const names = async (t: string) => (await leagueRosters(deps, dee, t)).map((r) => r.players.map((p) => p.first));

    // Not posted: nothing is played yet. Posted: A and B have played their 1st game, C and D haven't.
    await add(a, "Eve", "4");
    expect(await names(a)).toEqual([]);
    await q("insert into scenic_published_days (program_id, day, published_by, published_at) select distinct program_id, day, 't', now() from scenic_matchups");
    // The first change after the 1st game saves the roster as it was first (Zed isn't on it), then changes freely.
    await add(a, "Zed", "1");
    await q("delete from scenic_team_players where team_id = $1 and first_name = 'Ava'", [a]);
    expect(await names(a)).toEqual([["Eve", "Ava"]]); // by number
    expect(await names(b)).toEqual([["Ava"]]); // saved when first looked at
    expect(await names(c)).toEqual([]); // its 1st game is ahead
    expect((await leagueRosters(deps, dee, a))[0].players[1]).toMatchObject({ jersey: "12", birthdate: "2016-05-03", addedBy: null });
    // A forfeited game counts as the 1st game (an organization's team).
    await game(c, o, day(-1), ", 'a', 't', now()");
    await addOrg("Late");
    expect(await names(o)).toEqual([["Ona"]]);
    expect(await names(c)).toEqual([["Ava"]]);

    // Fixing it: the League's Directors only; recorded; taken out stays, crossed out; back on again.
    const [roster] = await leagueRosters(deps, kim, a);
    expect(roster.mayFix).toBe(false);
    const eve = roster.players[0].id;
    expect(await addSnapshotPlayer(deps, kim, prog, a, { first: "Zed", last: "P" })).toMatchObject({ ok: false });
    expect(await setSnapshotPlayer(deps, kim, eve, true)).toMatchObject({ ok: false });
    expect(await addSnapshotPlayer(deps, dee, prog, a, { first: "=cmd", last: "P" })).toMatchObject({ ok: false });
    expect(await addSnapshotPlayer(deps, dee, prog, a, { first: "Eve", last: "P" })).toMatchObject({ ok: false }); // already on it
    expect(await addSnapshotPlayer(deps, dee, prog, a, { first: "Zed", last: "P", grade: "5", jersey: "1", birthdate: "5/3/2016" })).toEqual({ ok: true });
    expect(await setSnapshotPlayer(deps, dee, eve, true)).toEqual({ ok: true });
    expect((await leagueRosters(deps, dee, a))[0].players.map((p) => [p.first, p.addedBy, p.removedBy])).toEqual([
      ["Zed", "Dee X", null],
      ["Ava", null, null],
      ["Eve", null, "Dee X"],
    ]);
    expect(await setSnapshotPlayer(deps, dee, eve, false)).toEqual({ ok: true });

    // Roster differences: A's League roster (Zed, Ava, Eve) against its team now (Eve, Zed: Ava was taken off); O's has Late.
    await q("insert into scenic_team_players (team_id, first_name, last_name, grade, added_by) values ($1, ' new ', 'p', 5, 't')", [a]);
    expect(await teamRosterDiffs(db.pool, dee, a, new Date())).toMatchObject([{ team: "A", program: "Winter", notOnTeam: ["Ava P"], notOnLeague: [" new  p"], mayAccept: true }]);
    expect(await teamRosterDiffs(db.pool, dee, c, new Date())).toEqual([]); // the same
    expect((await orgRosterDiffs(db.pool, dee, "scenic-city", new Date())).map((d) => [d.team, d.notOnTeam, d.notOnLeague])).toEqual([
      ["A", ["Ava P"], [" new  p"]],
      ["O", [], ["Late P"]],
    ]);
    expect((await orgRosterDiffs(db.pool, dee, "chatt", new Date())).map((d) => [d.team, d.href])).toEqual([["O", `/org/chatt/teams/${ot}`]]);
    // Accept changes: the League's staff only; Ava taken off (kept, crossed out), " new p" added with who; then they match.
    expect((await teamRosterDiffs(db.pool, kim, a, new Date()))[0].mayAccept).toBe(false);
    expect(await acceptRosterDiff(deps, kim, prog, a)).toMatchObject({ ok: false });
    // Both whole rosters, with what differs; one player's change accepted at a time, by the League's staff only.
    const both = (await teamRosterDiffs(db.pool, dee, a, new Date()))[0];
    expect(both.locked.map((p) => [p.first, p.differs]).sort()).toEqual([["Ava", true], ["Eve", false], ["Zed", false]]);
    expect(both.current.map((p) => [p.first, p.differs, p.takenOff]).sort()).toEqual([[" new ", true, false], ["Eve", false, false], ["Zed", false, false]]);
    expect(await acceptRosterDiff(deps, kim, prog, a, [{ first: " new ", last: "p" }])).toMatchObject({ ok: false });
    expect(await acceptRosterDiff(deps, dee, prog, a, [{ first: "No", last: "One" }])).toMatchObject({ ok: false });
    expect(await acceptRosterDiff(deps, dee, prog, a, "x")).toMatchObject({ ok: false });
    expect(await acceptRosterDiff(deps, dee, prog, a, [{ first: " new ", last: "p" }])).toEqual({ ok: true, added: 1, removed: 0, changed: 0 });
    expect((await teamRosterDiffs(db.pool, dee, a, new Date()))[0]).toMatchObject({ notOnTeam: ["Ava P"], notOnLeague: [] });
    // Taken off by the League: on the team only again, and it says so.
    const added = (await leagueRosters(deps, dee, a))[0].players.find((p) => p.first === " new ")!;
    expect(await setSnapshotPlayer(deps, dee, added.id, true)).toEqual({ ok: true });
    expect((await teamRosterDiffs(db.pool, dee, a, new Date()))[0].current.filter((p) => p.differs)).toMatchObject([{ first: " new ", takenOff: true }]);
    expect(await acceptRosterDiff(deps, dee, prog, a)).toEqual({ ok: true, added: 1, removed: 1, changed: 0 });
    expect(await teamRosterDiffs(db.pool, dee, a, new Date())).toEqual([]);
    expect((await leagueRosters(deps, dee, a))[0].players.map((p) => [p.first, p.addedBy, p.removedBy])).toEqual([
      ["Zed", "Dee X", null],
      ["Eve", null, null],
      [" new ", "Dee X", null],
      ["Ava", null, "Dee X"],
    ]);
    // Back on the team: accepting puts the crossed-out player back (no second copy).
    await q("insert into scenic_team_players (team_id, first_name, last_name, grade, added_by) values ($1, 'Ava', 'P', 5, 't')", [a]);
    expect(await acceptRosterDiff(deps, dee, prog, a)).toEqual({ ok: true, added: 1, removed: 0, changed: 0 });
    expect(await q("select count(*)::int as n from scenic_snapshot_players where team_id = $1 and first_name = 'Ava'", [a])).toEqual([{ n: 1 }]);
    expect(await teamRosterDiffs(db.pool, dee, a, new Date())).toEqual([]);
    // A number or birthdate the team changed: listed, approved line by line; a birthdate keeps the old one, crossed out.
    await q("update scenic_team_players set jersey = '44' where team_id = $1 and first_name = 'Zed'", [a]);
    await q("update scenic_team_players set birthdate = '2016-06-06' where team_id = $1 and first_name = 'Eve'", [a]);
    const changes = async () => (await teamRosterDiffs(db.pool, dee, a, new Date())).flatMap((x) => x.rows.filter((r) => r.change).map((r) => [r.team!.first, r.change, r.number, r.birthdate])).sort();
    expect(await changes()).toEqual([["Eve", "details", false, true], ["Zed", "details", true, false]]);
    expect(await acceptRosterDiff(deps, kim, prog, a, [{ first: "Zed", last: "P" }])).toMatchObject({ ok: false });
    expect(await acceptRosterDiff(deps, dee, prog, a, [{ first: "Zed", last: "P" }])).toEqual({ ok: true, added: 0, removed: 0, changed: 1 });
    expect(await changes()).toEqual([["Eve", "details", false, true]]);
    expect(await acceptRosterDiff(deps, dee, prog, a, [{ first: "Eve", last: "P" }])).toEqual({ ok: true, added: 0, removed: 0, changed: 1 });
    expect(await changes()).toEqual([]);
    expect((await leagueRosters(deps, dee, a))[0].players.filter((p) => p.first === "Eve").map((p) => [p.birthdate, p.addedBy, p.removedBy])).toEqual([
      ["2016-06-06", "Dee X", null],
      ["2016-05-03", null, "Dee X"],
    ]);
    expect(await addSnapshotPlayer(deps, dee, prog, d, { first: "Zed", last: "P" })).toMatchObject({ ok: false }); // no snapshot yet
    // Deleting a team with a snapshot still works.
    await q("delete from scenic_teams where id = $1", [b]);
    expect(await q("select 1 from scenic_roster_snapshots where team_id = $1", [b])).toEqual([]);
  }, 120_000);
});
