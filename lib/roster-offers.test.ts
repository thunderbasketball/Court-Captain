// Spring rosters, step 2 (Earl, Dec 22): offers. A Director of Programs puts a Spring tryout player on a team: an offer
// (4 days), emailed to the parents; a parent on the player accepts or declines (the first answer counts); several
// offers at once, up to two teams accepted (then the rest close); Head Coaches see them on their team.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { addPlayers, allRosterBoards, listRoster, movePlayer, removePlayer, rosterBoard } from "./rosters";
import { uncheckedLevel, uncheckedLevelAsk } from "./roster-levels";
import { answerOffer, familyOffers, makeOffer, teamOffers } from "./roster-offers";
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
const pat = person("5551111", "Pat"); // Ava's parent (on her tryout sign-up)
const sam = person("5552222", "Sam"); // Ava's 2nd parent
const stranger = person("5553333", "Kim");

describe("roster offers", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  let clock = new Date("2026-12-22T17:00:00Z");
  const mail: Mail[] = [];
  const deps = () => ({ pool: db.pool, now: () => clock, send: async (m: Mail) => void mail.push(m), appUrl: "https://court-captain.com" });
  let spring = "";
  let a = "";
  let b = "";
  let c = "";
  let winterTeam = "";
  let ava = "";

  beforeEach(async () => {
    await db.reset();
    clock = new Date("2026-12-22T17:00:00Z");
    mail.length = 0;
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell, email) values ('5551111', 'Pat', 'Zed', '4235551111', 'pat@example.com'),
         ('5552222', 'Sam', 'Zed', '4235552222', 'sam@example.com'), ('5553333', 'Kim', 'Q', '4235553333', 'kim@example.com'),
         ('5550001', 'Hank', 'Coach', '4235550001', null)`,
    );
    const winter = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by) values ('thunder', 'Season', 'Winter 26/27', '2026-09-01', '2026-12-01', 'x') returning id::text",
      )
    ).rows[0].id;
    spring = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by, team_levels) values ('thunder', 'Season', 'Spring 2027', '2026-12-31', '2027-03-01', 'x', '{Local,Regional}') returning id::text",
      )
    ).rows[0].id;
    const fee = (
      await db.pool.query<{ id: string }>(
        "insert into program_fee_levels (program_id, position, name, fee_cents, set_by) values ($1, 1, 'Regional', 35000, 'x') returning id::text",
        [spring],
      )
    ).rows[0].id;
    const team = async (name: string, program: string, level: string | null, feeId: string | null) =>
      (
        await db.pool.query<{ id: string }>(
          "insert into teams (name, gender, grades, grade_sort, level, season_level, fee_level_id, created_by, program_id, practice_locations) values ($1, 'Girls', '{4}', 4, 'REC', $3, $4, 'x', $2, '{Action Church}') returning id::text",
          [name, program, level, feeId],
        )
      ).rows[0].id;
    a = await team("4G A", spring, "Regional", fee);
    b = await team("4G B", spring, "Local", null);
    c = await team("4G C", spring, "Local", null);
    winterTeam = await team("4G Winter", winter, null, null);
    await db.pool.query("insert into team_staff (team_id, coach_id, role, added_by) values ($1, '5550001', 'HeadCoach', 'x')", [a]);
    ava = `tryout-${
      (
        await db.pool.query<{ id: string }>(
          `insert into tryout_signups (program_id, first_name, last_name, gender, grade, birthdate, school, parent_name, parent_cell, parent_email, parent2_cell, parent2_email)
           values ($1, 'Ava', 'Zed', 'Girls', '4', '2016-05-01', 'School', 'Pat Zed', '4235551111', 'pat@example.com', '4235552222', 'sam@example.com') returning id::text`,
          [spring],
        )
      ).rows[0].id
    }`;
    await db.pool.query(
      `insert into registrations (registrant_id, registration_id, first_name, last_name, gender, grade, grade_sort, program, raw, imported_at, imported_by, program_id)
       values ('r1', 'r1', 'Wyn', 'Ter', 'Girls', '4', 4, 'x', '{}', now(), 'x', $1)`,
      [winter],
    );
  });

  const offerOf = async (team: string) =>
    (await db.pool.query<{ id: string }>("select id::text from roster_offers where team_id = $1 order by id desc limit 1", [team])).rows[0].id;

  it("onto a team on the board: an offer (4 days, the team's level fee), emailed to both parents; on the team as Offered", async () => {
    expect(await movePlayer(deps(), director, ava, a, null)).toEqual({ ok: true });
    expect(await listRoster(deps(), director, a)).toEqual([]); // not on the roster
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ to: "pat@example.com", cc: ["sam@example.com"], subject: "Ava Zed: a spot on 4G A" });
    expect(mail[0].text).toContain("4G A (Regional, $350)");
    expect(mail[0].text).toContain("https://court-captain.com/");
    const board = (await rosterBoard(deps(), director, "Girls", "4", spring))!;
    expect(board.teams.find((t) => t.id === a)!.players).toMatchObject([{ registrantId: ava, offer: "offered" }]);
    // Still free (another team may offer too), with its offers listed.
    expect(board.unrostered).toMatchObject([{ registrantId: ava, offers: [{ team: "4G A", status: "offered", expiresAt: "2026-12-26T17:00:00.000Z" }] }]);
    expect(await teamOffers(db.pool, a, clock)).toMatchObject([{ first: "Ava", status: "offered" }]);
    // Again, or by someone else, or a Winter player: refused.
    expect(await makeOffer(deps(), director, ava, a)).toEqual({ ok: false, message: "Ava Zed already has an offer from 4G A." });
    expect(await makeOffer(deps(), stranger, ava, b)).toMatchObject({ ok: false });
    expect(await makeOffer(deps(), director, "r1", a)).toMatchObject({ ok: false });
    expect(await makeOffer(deps(), director, ava, winterTeam)).toMatchObject({ ok: false });
    // A team's + Add players: an offer too.
    expect(await addPlayers(deps(), director, b, [ava])).toEqual({ ok: true, added: 1 });
    expect((await familyOffers(db.pool, pat, clock)).map((o) => [o.team, o.status, o.fee])).toEqual([
      ["4G B", "offered", null],
      ["4G A", "offered", "$350"],
    ]);
  });

  it("the board shows the levels the family checked, and which teams' levels they didn't", async () => {
    // Not asked yet: nothing to warn about.
    let board = (await rosterBoard(deps(), director, "Girls", "4", spring))!;
    expect(board.unrostered).toMatchObject([{ registrantId: ava, levels: null }]);
    await db.pool.query("update tryout_signups set interested_levels = '{Local}' where 'tryout-' || id = $1", [ava]);
    await makeOffer(deps(), director, ava, a);
    board = (await rosterBoard(deps(), director, "Girls", "4", spring))!;
    expect(board.unrostered).toMatchObject([{ registrantId: ava, levels: ["Local"] }]);
    const onA = board.teams.find((t) => t.id === a)!;
    expect(onA.level).toBe("Regional");
    expect(onA.players).toMatchObject([{ registrantId: ava, levels: ["Local"] }]);
    expect(uncheckedLevel(["Local"], onA.level)).toBe(true);
    expect(uncheckedLevel(["local", "Regional"], "Regional")).toBe(false);
    expect(uncheckedLevel(null, "Regional")).toBe(false);
    expect(uncheckedLevelAsk("Ava", "Regional", ["Local"])).toContain("didn't check Regional");
    const all = (await allRosterBoards(deps(), director, spring))!;
    expect(all.flatMap((g) => g.unrostered)).toMatchObject([{ registrantId: ava, levels: ["Local"] }]);
  });

  it("a parent on the player answers; the first answer counts; others can't", async () => {
    await makeOffer(deps(), director, ava, a);
    const id = await offerOf(a);
    expect(await answerOffer(deps(), stranger, id, true)).toEqual({ ok: false, message: "That offer no longer exists." });
    expect(await answerOffer(deps(), sam, id, true)).toEqual({ ok: true, status: "accepted" });
    expect(await answerOffer(deps(), pat, id, false)).toMatchObject({ ok: false, message: expect.stringContaining("already answered") });
    const board = (await rosterBoard(deps(), director, "Girls", "4", spring))!;
    expect(board.unrostered).toEqual([]); // accepted: off the free list
    expect(board.teams.find((t) => t.id === a)!.players).toMatchObject([{ registrantId: ava, offer: "accepted" }]);
    expect((await familyOffers(db.pool, pat, clock))[0]).toMatchObject({ status: "accepted", answeredBy: "Sam X", headCoach: "Hank Coach", gyms: ["Action Church"] });
    // Declined elsewhere: back on the board, marked.
    await makeOffer(deps(), director, ava, b);
    expect(await answerOffer(deps(), pat, await offerOf(b), false)).toEqual({ ok: true, status: "declined" });
    expect(await teamOffers(db.pool, b, clock)).toEqual([]);
  });

  it("no answer in 4 days: expired, and the Director can offer again", async () => {
    await makeOffer(deps(), director, ava, a);
    const id = await offerOf(a);
    clock = new Date("2026-12-26T17:00:01Z");
    expect(await answerOffer(deps(), pat, id, true)).toMatchObject({ ok: false, message: expect.stringContaining("expired") });
    expect((await rosterBoard(deps(), director, "Girls", "4", spring))!.unrostered).toMatchObject([{ offers: [{ status: "expired" }] }]);
    expect(await teamOffers(db.pool, a, clock)).toEqual([]);
    expect(await makeOffer(deps(), director, ava, a)).toMatchObject({ ok: true });
  });

  it("several offers; two teams accepted closes the rest; a 3rd can't be accepted or offered", async () => {
    for (const t of [a, b, c]) expect(await makeOffer(deps(), director, ava, t)).toMatchObject({ ok: true });
    expect(await answerOffer(deps(), pat, await offerOf(a), true)).toMatchObject({ ok: true });
    expect(await answerOffer(deps(), pat, await offerOf(b), true)).toMatchObject({ ok: true });
    expect(await answerOffer(deps(), pat, await offerOf(c), true)).toMatchObject({ ok: false, message: expect.stringContaining("already answered (closed)") });
    expect((await db.pool.query("select status from roster_offers where team_id = $1", [c])).rows).toEqual([{ status: "closed" }]);
  });

  it("the Director withdraws: dragged off the team, or removed on the team page; the family no longer sees it", async () => {
    await makeOffer(deps(), director, ava, a);
    expect(await movePlayer(deps(), director, ava, null, a)).toEqual({ ok: true });
    expect(await familyOffers(db.pool, pat, clock)).toEqual([]);
    await makeOffer(deps(), director, ava, b);
    expect(await removePlayer(deps(), director, b, ava)).toEqual({ ok: true });
    expect(await teamOffers(db.pool, b, clock)).toEqual([]);
    // Dragged from one team to another: withdrawn there, offered here.
    await makeOffer(deps(), director, ava, a);
    expect(await movePlayer(deps(), director, ava, c, a)).toEqual({ ok: true });
    expect((await db.pool.query("select t.name, o.status from roster_offers o join teams t on t.id = o.team_id order by o.id")).rows.slice(-2)).toEqual([
      { name: "4G A", status: "withdrawn" },
      { name: "4G C", status: "offered" },
    ]);
  });
});
