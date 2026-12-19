import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { confirmStamp, confirmWeek, deviceConfirm, needsConfirm, weekConfirmed, weekTeams, weekToConfirm } from "./game-confirm";
import { snapshotGames } from "./schedule-snapshots";
import { publishedDay, publishedDays } from "./published-report";
import { createTestDb, grant } from "./testing/db";
import { confirmedSides } from "./game-confirm-sides";
import { checkTone } from "./game-confirm-tone";
import { scheduledGames } from "./scenic-games";

const person = (coachId: string, firstName: string, extra: Partial<SessionUser> = {}): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false, ...extra }) as SessionUser;
const hal = person("5560001", "Hal"); // Head Coach of Magic
const ann = person("5560002", "Ann"); // Assistant Coach of Magic
const sam = person("5560003", "Sam"); // nobody

describe("needsConfirm", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  const at = (h: number) => new Date(now.getTime() + h * 3_600_000);
  it("pops up only with a game in the next 96 hours and something not seen as it is", () => {
    expect(needsConfirm([], now)).toBe(false);
    expect(needsConfirm([{ at: at(97), info: "a", seen: null }], now)).toBe(false);
    expect(needsConfirm([{ at: at(-1), info: "a", seen: null }], now)).toBe(false); // already started
    expect(needsConfirm([{ at: at(95), info: "a", seen: null }], now)).toBe(true);
    expect(needsConfirm([{ at: at(95), info: "a", seen: "a" }], now)).toBe(false);
    expect(needsConfirm([{ at: at(95), info: "b", seen: "a" }], now)).toBe(true); // changed
    expect(needsConfirm([{ at: at(10), info: "a", seen: "a" }, { at: at(120), info: "c", seen: null }], now)).toBe(true); // a new game later this week
  });
});

describe("checkTone", () => {
  it("green once confirmed; not yet: yellow from Thursday 8 AM, red from Friday 8 AM before a Saturday Game Day", () => {
    const day = "2026-12-05"; // a Saturday
    expect(checkTone(true, day, new Date("2026-12-01T12:00:00Z"))).toBe("green");
    expect(checkTone(false, day, new Date("2026-12-03T12:59:00Z"))).toBeNull(); // Thu 7:59 AM Eastern
    expect(checkTone(false, day, new Date("2026-12-03T13:00:00Z"))).toBe("yellow"); // Thu 8 AM
    expect(checkTone(false, day, new Date("2026-12-04T13:00:00Z"))).toBe("red"); // Fri 8 AM
    expect(checkTone(false, "2026-12-01", new Date("2026-11-30T13:00:00Z"))).toBe("red"); // across a month
  });
});

describe("coaches confirm their week's games", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const one = async (sql: string, p: unknown[] = []) => (await db.pool.query<{ id: string }>(sql, p)).rows[0]?.id as string;
  const now = new Date("2026-12-03T14:00:00Z"); // Thursday 9 AM Eastern; games Saturday Dec 5
  const deps = (at = now) => ({ pool: db.pool, now: () => at });

  it("pops up within 96 hours until the ✓, again when a game changes; Home counts who confirmed", async () => {
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5560001', 'Hal', 'X', '4235560001'), ('5560002', 'Ann', 'X', '4235560002'),
         ('5560003', 'Sam', 'X', '4235560003')`,
    );
    const prog = await one(
      "insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by) values ('League', 'W', '2026-12-05', '2027-02-28', '2026-10-01', '2027-01-31', 't', 't') returning id::text",
    );
    const org = (await db.pool.query<{ org: string }>("select org from scenic_programs where id = $1", [prog])).rows[0].org;
    const div = await one("insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Boys', 5, 5) returning id::text", [prog]);
    const grp = await one("insert into scenic_grade_groups (division_id, grade, level) values ($1, 5, 'COMP') returning id::text", [div]);
    const pool = await one("insert into scenic_pools (group_id, name) values ($1, 'A') returning id::text", [grp]);
    const team = async (name: string, coach: string | null) => {
      const id = await one(
        "insert into scenic_teams (name, gender, grade_low, grade, level, coach_id, owner_coach_id, created_by, updated_by) values ($1, 'Boys', 5, 5, 'COMP', $2, coalesce($2, '5560003'), 't', 't') returning id::text",
        [name, coach],
      );
      await db.pool.query("insert into scenic_registrations (program_id, team_id, pool_id, registered_by) values ($1, $2, $3, 't')", [prog, id, pool]);
      return id;
    };
    const [magic, hawks, lions] = [await team("Magic", "5560001"), await team("Hawks", null), await team("Lions", null)];
    await db.pool.query(
      "insert into scenic_team_staff (team_id, role, first_name, last_name, cell, added_by, coach_id) values ($1, 'AsstCoach', 'Ann', 'X', '4235560002', 't', '5560002')",
      [magic],
    );
    const gym = await one("insert into gyms (name, org) values ('Action Church', 'thunder') returning id::text");
    const game = (home: string, away: string, starts: string) => {
      const [a, b] = Number(home) < Number(away) ? [home, away] : [away, home];
      return one(
        `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, home_side, starts, court_key, created_by)
         values ($1, $2, '2026-12-05', $3, $4, $5, $6, $7, 't') returning id::text`,
        [prog, div, a, b, a === home ? "a" : "b", starts, `o${gym}`],
      );
    };
    await game(magic, hawks, "09:00");
    const late = await game(lions, magic, "13:00");

    // Not published: nothing.
    expect(await weekToConfirm(db.pool, hal, now)).toBeNull();
    expect(await confirmStamp(db.pool, hal, now)).toBe("none"); // the quick check a page left open makes agrees
    await db.pool.query("insert into scenic_published_schedules (program_id, day, level, published_by, published_at) values ($1, '2026-12-05', 'COMP', 't', now())", [prog]);

    // More than 96 hours out (Monday before): nothing yet.
    expect(await weekToConfirm(db.pool, hal, new Date("2026-11-30T14:00:00Z"))).toBeNull();
    // Within 96 hours: both games, by time, from Magic's side.
    const week = (await weekToConfirm(db.pool, hal, now))!;
    expect(week.games.map((g) => `${g.date} ${g.starts} ${g.team} ${g.home ? "vs" : "at"} ${g.opponent} ${g.gym} ${g.changed}`)).toEqual([
      "2026-12-05 09:00 Magic vs Hawks Action Church false",
      "2026-12-05 13:00 Magic at Lions Action Church false",
    ]);
    expect(await weekToConfirm(db.pool, ann, now)).not.toBeNull(); // the Assistant Coach too
    expect(await weekToConfirm(db.pool, sam, now)).toBeNull();
    expect(await confirmStamp(db.pool, hal, now)).toBe("confirm");
    expect(await confirmStamp(db.pool, sam, now)).toBe("none");
    // Logged out on their device (lib/device-coach): asked to log in, with only their first name and where.
    expect(await deviceConfirm(db.pool, "5560001", now)).toMatchObject({ first: "Hal", login: expect.stringMatching(/^\/login(\/[a-z0-9-]+)?$/) });
    expect(await deviceConfirm(db.pool, "5560003", now)).toBeNull(); // not a coach of a team playing
    // Never while viewed as.
    const viewing = person("5560001", "Hal", { actingBy: { coachId: "5560003", name: "Sam" } });
    expect(await weekToConfirm(db.pool, viewing, now)).toBeNull();
    expect(await confirmStamp(db.pool, viewing, now)).toBe("none");
    expect(await confirmWeek(deps(), viewing)).toMatchObject({ ok: false });

    // Home: 0 of 2 confirmed; both waiting.
    expect(await weekConfirmed(db.pool, org, now)).toMatchObject({ using: 0, total: 2, waiting: [{ name: "Ann X", teams: ["Magic"] }, { name: "Hal X", teams: ["Magic"] }] });

    // By team: none confirmed yet; Magic's staff (Head Coach first) with when last in the app (Ann never).
    await db.pool.query("update users set last_login_at = '2026-12-01T23:42:00Z' where coach_id = '5560001'");
    const before = await weekTeams(db.pool, org, now);
    // Before its coaches are asked (Monday, more than 96 hours before Saturday's games): not on Home yet (Dec 13).
    expect(await weekTeams(db.pool, org, new Date("2026-11-30T14:00:00Z"))).toEqual([]);
    // By first game, then name: Hawks and Magic at 9, Lions at 1.
    expect(before.map((t) => [t.team, t.confirmed])).toEqual([["Hawks", false], ["Magic", false], ["Lions", false]]);
    expect(before.find((t) => t.team === "Magic")!.staff).toMatchObject([
      { name: "Hal X", role: "HeadCoach", cell: "4235560001", lastIn: "Tue, Dec 1, 6:42 PM" },
      { name: "Ann X", role: "AsstCoach", cell: "4235560002", lastIn: null },
    ]);

    // Its text: its games and the link to log in.
    const text = before.find((t) => t.team === "Magic")!.text;
    expect(text).toContain("Magic: please confirm your games this week:\nSat, Dec 5, 9:00 AM vs Hawks at Action Church, Main\nSat, Dec 5, 1:00 PM @ Lions at Action Church, Main\n");
    expect(text).toContain(`https://court-captain.com/login/${org}`);

    // How the app reached each coach: the pop-up, the last confirm email (not a test, a refused one, or another email), the next one.
    await db.pool.query("update users set email = 'Hal@x.com' where coach_id = '5560001'");
    const reach = async (at = now) => Object.fromEntries((await weekTeams(db.pool, org, at)).find((t) => t.team === "Magic")!.staff.map((x) => [x.name, x.reach]));
    expect((await reach())["Hal X"]).toMatchObject({ email: "Hal@x.com", emailedAt: null, next: null, emailsOn: false });
    expect((await reach())["Ann X"]).toMatchObject({ email: null, emailedAt: null, next: null, opened: false });
    await db.pool.query("update scenic_published_schedules set published_at = '2026-11-28T12:00:00Z'");
    await db.pool.query("insert into program_weekly_emails (program_id, kind, enabled, weekday, send_at, set_by) values ($1, 'confirm-schedule', true, 3, '18:00', 't')", [prog]);
    const send = (kind: string, at: string, test: boolean, error: string | null) =>
      db.pool.query("insert into program_weekly_email_sends (program_id, kind, slot, test, recipients, sent_by, sent_at, sent_to, error) values ($1, $2, $3, $4, 1, 't', $3, $5, $6)", [
        prog, kind, at, test, JSON.stringify([{ name: "Hal X", teams: ["Magic"], email: "hal@x.com" }]), error,
      ]);
    await send("confirm-schedule", "2026-12-01T23:00:00Z", false, null);
    await send("confirm-schedule", "2026-12-02T01:00:00Z", true, null);
    await send("confirm-schedule", "2026-12-02T02:00:00Z", false, "refused");
    await send("rate-officials", "2026-12-02T03:00:00Z", false, null);
    const friday = new Date("2026-12-04T15:00:00Z"); // 10 AM Eastern
    expect((await reach(friday))["Hal X"]).toEqual({
      posted: "Sat, Nov 28, 7:00 AM",
      asks: "Tue, Dec 1, 9:00 AM",
      up: true,
      opened: true,
      confirmedAt: null,
      changed: null,
      email: "Hal@x.com",
      emailedAt: "Tue, Dec 1, 6:00 PM",
      emailedBefore: false,
      next: "Fri, Dec 4, 6:00 PM",
      emailsOn: true,
    });
    expect((await reach(friday))["Ann X"]).toMatchObject({ up: true, opened: false, email: null, next: null });
    // First posted Nov 28, published again the same Dec 2: still Nov 28. Then the time really changes, published Dec 3.
    const copy = async (at: string, starts: string) =>
      db.pool.query(
        `insert into schedule_snapshots (program_id, day, days, level, games, published_by, published_at) select $1, '2026-12-05', '{2026-12-05}', 'COMP', $2, 't', $3`,
        [prog, JSON.stringify((await snapshotGames(db.pool, prog, ["2026-12-05"], "COMP")).map((g) => (g.id === late ? { ...g, starts } : g))), at],
      );
    await copy("2026-11-28T12:00:00Z", "13:00");
    await copy("2026-12-02T12:00:00Z", "13:00");
    await db.pool.query("update scenic_published_schedules set published_at = '2026-12-02T12:00:00Z'");
    expect((await reach(friday))["Hal X"]).toMatchObject({ posted: "Sat, Nov 28, 7:00 AM", changed: null });
    await db.pool.query("delete from schedule_snapshots");
    await copy("2026-11-28T12:00:00Z", "12:00");
    await copy("2026-12-03T12:00:00Z", "13:00");
    await db.pool.query("insert into coach_game_seen (coach_id, matchup_id, info, seen_at) values ('5560001', $1, 'before', '2026-12-02T00:00:00Z')", [late]);
    expect((await reach(friday))["Hal X"]).toMatchObject({
      posted: "Thu, Dec 3, 7:00 AM", // a real change: posted moves to when it was published (Earl, Dec 19)
      confirmedAt: "Tue, Dec 1, 7:00 PM",
      changed: { at: "Thu, Dec 3, 7:00 AM", what: ["time 12:00 PM → 1:00 PM"] },
      opened: false, // in the app Dec 1, not since the change
      emailedBefore: true,
    });
    expect((await reach(friday))["Ann X"]).toMatchObject({ confirmedAt: null });
    await db.pool.query("delete from coach_game_seen");
    await db.pool.query("delete from schedule_snapshots");
    // Saturday 8 AM: no email before the last game (6 PM is after it).
    expect((await reach(new Date("2026-12-05T13:00:00Z")))["Hal X"]).toMatchObject({ next: null, emailsOn: true });
    await db.pool.query("delete from program_weekly_emails");
    await db.pool.query("delete from program_weekly_email_sends");

    expect(await confirmedSides(db.pool, [late])).toEqual(new Set());
    // Hal taps ✓: gone for him, not for Ann; Home 1 of 2.
    expect(await confirmWeek(deps(), hal)).toEqual({ ok: true });
    // Magic's side of each game is confirmed now; its opponents' aren't (their coaches haven't).
    expect(await confirmedSides(db.pool, [late])).toEqual(new Set([`${late}:${magic}`]));
    expect((await scheduledGames(db.pool, [magic]))[magic].map((g) => g.seen)).toEqual([
      { us: true, them: false },
      { us: true, them: false },
    ]);
    expect(await weekToConfirm(db.pool, hal, now)).toBeNull();
    expect(await weekToConfirm(db.pool, ann, now)).not.toBeNull();
    expect(await confirmStamp(db.pool, hal, now)).toBe("none"); // after the ✓
    expect(await deviceConfirm(db.pool, "5560001", now)).toBeNull();
    expect(await weekConfirmed(db.pool, org, now)).toMatchObject({ using: 1, total: 2, percent: 50, waiting: [{ name: "Ann X" }] });
    // One coach is enough for the team: Magic confirmed, with when; its opponents not.
    const after = await weekTeams(db.pool, org, now);
    expect(after.filter((t) => t.confirmed).map((t) => t.team)).toEqual(["Magic"]);
    expect(after.find((t) => t.team === "Magic")!.confirmedAt).toMatch(/^\w{3}, \w{3} \d+, \d+:\d{2} [AP]M$/);
    // When it was posted, and when each coach confirmed (Hal now; Ann not yet), confirmed or not.
    const magicAfter = after.find((t) => t.team === "Magic")!;
    expect(magicAfter.posted).toMatch(/^\w{3}, \w{3} \d+, \d+:\d{2} [AP]M$/);
    expect(magicAfter.staff.map((x) => [x.name, x.confirmed?.now ?? null])).toEqual([["Hal X", true], ["Ann X", null]]);
    expect(magicAfter.staff[0].confirmed!.at).toMatch(/^\w{3}, \w{3} \d+, \d+:\d{2} [AP]M$/);
    expect(magicAfter.staff.every((x) => x.reach === undefined)).toBe(true); // how the app reached them: only while not confirmed

    // The Published Games report (those who see the Scheduler): Magic's side is confirmed; then once the time changes, it was.
    await db.pool.query("delete from schedule_snapshots");
    await copy("2026-11-28T12:00:00Z", "13:00");
    await grant(db.pool, "5560003 scenic-city Director", "5560003 scenic-city Admin");
    expect(await publishedDay(db.pool, hal, prog, "2026-12-05")).toBeNull();
    const first = (await publishedDay(db.pool, sam, prog, "2026-12-05"))!;
    expect(first).toMatchObject({ games: 2, both: 0, one: 2, down: [] });
    expect(first.publishes.map((x) => [x.level, x.first, x.games.length, x.changes.length])).toEqual([["COMP", true, 2, 0]]);
    expect(first.publishes[0].games[1]).toMatchObject({ home: "Lions", homeOk: "no", away: "Magic", awayOk: "now", current: true });
    await db.pool.query("update scenic_matchups set starts = '14:00' where id = $1", [late]);
    const then = (await publishedDay(db.pool, sam, prog, "2026-12-05"))!;
    expect(then.publishes[0].games[1]).toMatchObject({ awayOk: "was", current: false });
    expect(then.publishes[1]).toMatchObject({ at: null, changes: [{ kind: "changed", what: ["Time: 1:00 PM → 2:00 PM"], game: { awayOk: "no" } }] });
    expect(await publishedDays(db.pool, sam, now)).toMatchObject([{ day: "2026-12-05", publishes: 1, games: 2 }]);
    await db.pool.query("update scenic_matchups set starts = '13:00' where id = $1", [late]);

    // The 1 PM game moves to 2 PM: it pops up again, that game marked Changed.
    await db.pool.query("update scenic_matchups set starts = '14:00' where id = $1", [late]);
    expect((await weekToConfirm(db.pool, hal, now))!.games.map((g) => `${g.starts} ${g.changed}`)).toEqual(["09:00 false", "14:00 true"]);
    expect((await weekToConfirm(db.pool, hal, now))!.change).toBe(true); // a Schedule change pop-up
    expect((await weekToConfirm(db.pool, ann, now))!.change).toBe(false); // Ann never confirmed: her plain week
    expect(await confirmedSides(db.pool, [late])).toEqual(new Set()); // changed: not confirmed until they look again
    expect(await weekConfirmed(db.pool, org, now)).toMatchObject({ using: 0, total: 2 });
    await confirmWeek(deps(), hal);
    expect(await weekToConfirm(db.pool, hal, now)).toBeNull();

    // After the games (Sunday): nothing coming, nothing to confirm or count.
    const sunday = new Date("2026-12-06T14:00:00Z");
    expect(await weekToConfirm(db.pool, ann, sunday)).toBeNull();
    expect(await weekConfirmed(db.pool, org, sunday)).toBeNull();
    expect(await weekTeams(db.pool, org, sunday)).toEqual([]);
  });

  it("a Team Manager is asked too, and their ✓ confirms the team; check-in stays coaches only", async () => {
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5560011', 'Mia', 'X', '4235560011'), ('5560012', 'Ned', 'X', '4235560012')`,
    );
    const mia = person("5560011", "Mia"); // Team Manager of Bulls
    const prog = await one(
      "insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by) values ('League', 'M', '2026-12-05', '2027-02-28', '2026-10-01', '2027-01-31', 't', 't') returning id::text",
    );
    const div = await one("insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Girls', 6, 6) returning id::text", [prog]);
    const grp = await one("insert into scenic_grade_groups (division_id, grade, level) values ($1, 6, 'REC') returning id::text", [div]);
    const pool = await one("insert into scenic_pools (group_id, name) values ($1, 'A') returning id::text", [grp]);
    const team = async (name: string) => {
      const id = await one(
        "insert into scenic_teams (name, gender, grade_low, grade, level, coach_id, owner_coach_id, created_by, updated_by) values ($1, 'Girls', 6, 6, 'REC', null, '5560012', 't', 't') returning id::text",
        [name],
      );
      await db.pool.query("insert into scenic_registrations (program_id, team_id, pool_id, registered_by) values ($1, $2, $3, 't')", [prog, id, pool]);
      return id;
    };
    const [bulls, jets] = [await team("Bulls"), await team("Jets")];
    await db.pool.query(
      "insert into scenic_team_staff (team_id, role, first_name, last_name, cell, added_by, coach_id) values ($1, 'Manager', 'Mia', 'X', '4235560011', 't', '5560011')",
      [bulls],
    );
    const [a, b] = Number(bulls) < Number(jets) ? [bulls, jets] : [jets, bulls];
    const m = await one(
      `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, home_side, starts, court_key, created_by)
       values ($1, $2, '2026-12-05', $3, $4, 'a', '10:00', $5, 't') returning id::text`,
      [prog, div, a, b, `o${await one("insert into gyms (name, org) values ('Bulls Gym', 'thunder') returning id::text")}`],
    );
    await db.pool.query("insert into scenic_published_schedules (program_id, day, level, published_by, published_at) values ($1, '2026-12-05', 'REC', 't', now())", [prog]);

    expect((await weekToConfirm(db.pool, mia, now))!.games.map((g) => g.team)).toEqual(["Bulls"]);
    expect(await confirmStamp(db.pool, mia, now)).toBe("confirm");
    expect(await deviceConfirm(db.pool, "5560011", now)).toMatchObject({ first: "Mia" });
    expect(await confirmedSides(db.pool, [m])).toEqual(new Set());
    expect(await confirmWeek(deps(), mia)).toEqual({ ok: true });
    expect(await weekToConfirm(db.pool, mia, now)).toBeNull();
    expect(await confirmedSides(db.pool, [m])).toEqual(new Set([`${m}:${bulls}`])); // Bulls confirmed, Jets not
    // Check-in (armbands) is still only for Head and Assistant Coaches.
    const { COACHES_SQL } = await import("./coach-checkin");
    expect((await db.pool.query(`select 1 from (${COACHES_SQL}) k where k.coach = '5560011'`)).rowCount).toBe(0);
  });
});
