import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { addIncident, gameIncidents, incidentPeople, incidentsToAnswer, incidentsToSettle, penaltyFor, removeIncident, reviewIncident, settleIncident } from "./game-incidents";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, firstName: string): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;
const eve = person("5550901", "Eve"); // the League's Director of Scores
const sam = person("5550902", "Sam"); // a Head Coach: can't note them

describe("the League's ejection rules", () => {
  it("1st: a 1-game suspension (may attend); 2nd and later: the next 3 Game Days out of the gym", () => {
    expect(penaltyFor(1, "coach")).toContain("a coach sits in the stands");
    expect(penaltyFor(1, "player")).toContain("a player sits on the bench, not dressed out");
    expect(penaltyFor(2, "player")).toBe("2nd ejection: suspended for the League's next 3 Game Days, OUT of the gym.");
    expect(penaltyFor(3, "coach")).toBe("3rd ejection: suspended for the League's next 3 Game Days, OUT of the gym (every team they coach).");
  });
});

describe("technicals and ejections", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("the game's Scorers note them (who it's on required), and a person's ejections count across the League", async () => {
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell, email) values ('5550901', 'Eve', 'X', '4235550901', 'eve@example.com'),
         ('5550902', 'Sam', 'X', '4235550902', 'sam@example.com'), ('5550903', 'Bo', 'X', '4235550903', 'bo@example.com')`,
    );
    await grant(db.pool, "5550901 scenic-city Director");
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550901', 'scenic-city', 'scores', 't')");
    const prog = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter', '2026-12-05', '2027-02-28', '2026-10-01', '2026-12-31', 't', 't') returning id::text`,
      )
    ).rows[0].id;
    const div = (await db.pool.query<{ id: string }>(`insert into scenic_divisions (program_id, gender, grade_low, grade_high) values (${prog}, 'Boys', 4, 5) returning id::text`)).rows[0].id;
    await db.pool.query(
      `insert into scenic_teams (name, gender, grade_low, grade, level, coach_id, owner_coach_id, created_by, updated_by) values
         ('5B Aces', 'Boys', 5, 5, 'COMP', '5550902', '5550902', 't', 't'), ('5B Bolts', 'Boys', 5, 5, 'COMP', '5550903', '5550903', 't', 't')`,
    );
    await db.pool.query(`insert into scenic_grade_groups (division_id, grade, level) values (${div}, 5, 'COMP')`);
    await db.pool.query("insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups");
    await db.pool.query(`insert into scenic_registrations (program_id, team_id, pool_id, registered_by) select ${prog}, t.id, (select id from scenic_pools), 't' from scenic_teams t`);
    const [aces, bolts] = (await db.pool.query<{ id: string }>("select id::text from scenic_teams order by id")).rows.map((x) => x.id);
    const kid = (
      await db.pool.query<{ id: string }>(
        "insert into scenic_team_players (team_id, first_name, last_name, grade, jersey, added_by) values ($1, 'Kid', 'One', 5, '12', 't') returning id::text",
        [aces],
      )
    ).rows[0].id;
    const game = async (day: string) =>
      (
        await db.pool.query<{ id: string }>(
          `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side)
           values ($1, $2, $3, $4, $5, 't', 'a') returning id::text`,
          [prog, div, day, aces, bolts],
        )
      ).rows[0].id;
    const g1 = await game("2026-12-05");
    const g2 = await game("2026-12-12");
    const deps = { pool: db.pool, now: () => new Date("2026-12-12T20:00:00Z") };

    // Only the game's Scorers; their lists: the Aces' player and Head Coach (home), the Bolts' Head Coach (away).
    expect(await incidentPeople(db.pool, sam, g1)).toBeNull();
    const people = (await incidentPeople(db.pool, eve, g1))!;
    expect(people.find((p) => p.side === "home")).toEqual({
      side: "home",
      team: "5B Aces",
      players: [{ key: `l${kid}`, label: "#12 Kid One" }],
      coaches: [{ key: "c5550902", label: "Sam X (Head Coach)" }],
    });
    expect(await addIncident(deps, sam, g1, { side: "home", kind: "technical", who: "coach", person: "c5550902" })).toMatchObject({ ok: false });

    // Who it's on is required: a player or coach from that team's list; the bench or a fan by name.
    expect(await addIncident(deps, eve, g1, { side: "home", kind: "technical", who: "player" })).toMatchObject({ ok: false, message: expect.stringContaining("Pick the player") });
    expect(await addIncident(deps, eve, g1, { side: "away", kind: "ejection", who: "player", person: `l${kid}` })).toMatchObject({ ok: false }); // not a Bolt
    expect(await addIncident(deps, eve, g1, { side: "away", kind: "technical", who: "fan" })).toMatchObject({ ok: false, message: expect.stringContaining("name") });

    // Several on one game.
    expect(await addIncident(deps, eve, g1, { side: "home", kind: "technical", who: "coach", person: "c5550902", note: "Language" })).toEqual({ ok: true });
    expect(await addIncident(deps, eve, g1, { side: "home", kind: "ejection", who: "player", person: `l${kid}` })).toEqual({ ok: true });
    expect(await addIncident(deps, eve, g1, { side: "away", kind: "technical", who: "fan", name: "Man in red hat" })).toEqual({ ok: true });
    // The same player ejected again the next Game Day: his 2nd.
    expect(await addIncident(deps, eve, g2, { side: "home", kind: "ejection", who: "player", person: `l${kid}` })).toEqual({ ok: true });

    const list = await gameIncidents(db.pool, [g1, g2]);
    expect(list.map((x) => [x.matchupId === g1 ? "g1" : "g2", x.kind, x.who, x.name, x.nth])).toEqual([
      ["g1", "technical", "coach", "Sam X (Head Coach)", null],
      ["g1", "technical", "fan", "Man in red hat", null],
      ["g1", "ejection", "player", "#12 Kid One", 1],
      ["g2", "ejection", "player", "#12 Kid One", 2],
    ]);
    expect(list[2].penalty).toContain("1-game suspension");
    expect(list[3].penalty).toBe("2nd ejection: suspended for the League's next 3 Game Days, OUT of the gym.");
    expect(list[0]).toMatchObject({ side: "home", team: "5B Aces", note: "Language", notedBy: "Eve X" });

    // Taken off by mistake: the next one becomes his 1st.
    expect(await removeIncident(deps, sam, list[2].id)).toMatchObject({ ok: false });
    expect(await removeIncident(deps, eve, list[2].id)).toEqual({ ok: true });
    expect((await gameIncidents(db.pool, [g2]))[0].nth).toBe(1);

    // Officials report too, from their games; the other side confirms or rejects; a rejected one is settled.
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550904', 'Ray', 'X', '4235550904')");
    await db.pool.query("insert into organizations (slug, name, short_name, kind) values ('refs', 'Refs', 'Refs', 'Organization')");
    const ray = person("5550904", "Ray");
    const tech = { side: "away", kind: "technical", who: "coach", person: "c5550903" };
    expect(await addIncident(deps, ray, g2, tech, "official")).toMatchObject({ ok: false, message: "Only the game's officials can report this." });
    await db.pool.query("insert into game_officials (matchup_id, position, officials_org, coach_id, assigned_by) values ($1, 1, 'refs', '5550904', 't')", [g2]);
    expect(await addIncident(deps, ray, g2, tech, "official")).toEqual({ ok: true });
    const rays = () => gameIncidents(db.pool, [g2]).then((l) => l.filter((x) => x.kind === "technical"));
    expect(await rays()).toMatchObject([{ source: "official", notedBy: "Ray X (official)", waiting: true, status: "Waiting for the Scorer to confirm" }]);
    // The pop-up: the game's Scorers (not the one who reported it, not a coach); the official sees the Scorer's reports.
    expect((await incidentsToAnswer(db.pool, eve, deps.now())).map((x) => [x.kind, x.name])).toEqual([["technical", "Bo X (Head Coach)"]]);
    expect((await incidentsToAnswer(db.pool, ray, deps.now())).map((x) => [x.kind, x.name])).toEqual([["ejection", "#12 Kid One"]]);
    expect(await incidentsToAnswer(db.pool, sam, deps.now())).toEqual([]);
    // The Scorer reports the same one: it confirms Ray's instead of noting it twice.
    expect(await addIncident(deps, eve, g2, tech)).toEqual({ ok: true, matched: true });
    expect(await rays()).toMatchObject([{ waiting: false, status: "Confirmed by Eve X" }]);
    expect(await incidentsToAnswer(db.pool, eve, deps.now())).toEqual([]);

    // Ray rejects the Scorer's ejection (a reason required): to the League and the officials to settle.
    const ej = (await gameIncidents(db.pool, [g2])).find((x) => x.kind === "ejection")!;
    expect(await reviewIncident(deps, eve, ej.id, "confirm")).toMatchObject({ ok: false }); // her own
    expect(await reviewIncident(deps, ray, ej.id, "reject", " ")).toMatchObject({ ok: false, message: expect.stringContaining("why") });
    expect(await reviewIncident(deps, ray, ej.id, "reject", "Wrong player")).toEqual({ ok: true });
    expect((await gameIncidents(db.pool, [g2])).find((x) => x.id === ej.id)).toMatchObject({ disputed: true, status: "Rejected by Ray X: Wrong player · the League settles it" });
    expect(await removeIncident(deps, eve, ej.id)).toMatchObject({ ok: false }); // answered: the League settles it
    expect((await incidentsToSettle(db.pool, "scenic-city")).map((x) => x.id)).toEqual([ej.id]);
    expect((await incidentsToSettle(db.pool, "refs")).map((x) => x.id)).toEqual([ej.id]);
    expect(await settleIncident(deps, sam, ej.id, "removed")).toMatchObject({ ok: false });
    expect(await settleIncident(deps, eve, ej.id, "removed")).toEqual({ ok: true });
    expect(await incidentsToSettle(db.pool, "scenic-city")).toEqual([]);
    expect((await gameIncidents(db.pool, [g2])).map((x) => x.kind)).toEqual(["technical"]); // removed: counts for nothing
    // Confirming can carry a note too.
    expect(await addIncident(deps, eve, g2, { side: "home", kind: "technical", who: "bench", name: "Jo Doe" })).toEqual({ ok: true });
    const jo = (await gameIncidents(db.pool, [g2])).find((x) => x.name === "Jo Doe")!;
    expect(await reviewIncident(deps, ray, jo.id, "confirm", "Saw it from the baseline")).toEqual({ ok: true });
    expect((await gameIncidents(db.pool, [g2])).find((x) => x.id === jo.id)?.status).toBe("Confirmed by Ray X: Saw it from the baseline");
  }, 120_000);
});
