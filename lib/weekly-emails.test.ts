import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { createTestDb, grant } from "./testing/db";
import { confirmWeek } from "./game-confirm";
import { emailImpact, lastSlot, nextSlot, regDeadline, runWeeklyEmails, saveWeeklyEmail, sendWeeklyTest, weeklyEmailLog, weeklyEmails } from "./weekly-emails";

const person = (coachId: string, firstName: string): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;
const eve = person("5550901", "Eve"); // Scenic City Director of Events
const sam = person("5550902", "Sam"); // Head Coach of 5B Aces

describe("weekly emails: when", () => {
  it("this week's time is the latest at or before now (Eastern); the next one a week on", () => {
    const sun6 = (d: string) => new Date(`${d}T23:00:00Z`); // 6:00 PM Eastern
    expect(lastSlot(0, "18:00", new Date("2026-12-06T23:30:00Z")).toISOString()).toBe(sun6("2026-12-06").toISOString()); // Sunday 6:30 PM
    expect(lastSlot(0, "18:00", new Date("2026-12-06T22:00:00Z")).toISOString()).toBe(sun6("2026-11-29").toISOString()); // Sunday 5 PM: last week's
    expect(lastSlot(0, "18:00", new Date("2026-12-09T15:00:00Z")).toISOString()).toBe(sun6("2026-12-06").toISOString()); // Wednesday
    expect(nextSlot(0, "18:00", new Date("2026-12-09T15:00:00Z")).toISOString()).toBe(sun6("2026-12-13").toISOString());
  });
  it("Get Registered's deadline: 9 PM Eastern the Sunday before the Game Day (a week before a Sunday)", () => {
    expect(regDeadline("2026-12-19").toISOString()).toBe("2026-12-14T02:00:00.000Z"); // Saturday → Sunday Dec 13, 9 PM
    expect(regDeadline("2026-12-20").toISOString()).toBe("2026-12-14T02:00:00.000Z"); // Sunday → the Sunday before
  });
});

describe("weekly emails: Rate the officiating", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("only Directors of Events set it up; it goes once a week, in Bcc, to Head Coaches whose teams haven't rated", async () => {
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell, email) values ('5550901', 'Eve', 'X', '4235550901', 'eve@example.com'),
         ('5550902', 'Sam', 'X', '4235550902', 'sam@example.com'), ('5550903', 'Bo', 'X', '4235550903', 'bo@example.com')`,
    );
    await grant(db.pool, "5550901 scenic-city Director");
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550901', 'scenic-city', 'programs', 't')");
    await db.pool.query("insert into organizations (slug, name, short_name, kind) values ('host', 'Host Rec', 'Host', 'Organization')");
    const gym = (await db.pool.query<{ id: string }>("insert into gyms (name, org) values ('Host Gym', 'host') returning id::text")).rows[0].id;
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
    const g = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side, court_key, starts)
         values ($1, $2, '2026-12-05', $3, $4, 't', 'a', $5, '09:00') returning id::text`,
        [prog, div, aces, bolts, `o${gym}-gym`],
      )
    ).rows[0].id;
    await db.pool.query("insert into scenic_published_schedules (program_id, day, level, published_by, published_at) values ($1, '2026-12-05', 'COMP', 't', now())", [prog]);
    // The Aces' coach rated it; the Bolts' coach hasn't.
    await db.pool.query("insert into official_ratings (matchup_id, coach_id, rating) values ($1, '5550902', 4)", [g]);

    const sunday = new Date("2026-12-06T23:05:00Z"); // Sunday 6:05 PM Eastern
    const mail: Mail[] = [];
    const deps = (now: Date, live = true) => ({ pool: db.pool, now: () => now, sendMail: async (m: Mail) => void mail.push(m), live, appUrl: "https://court-captain.com" });

    expect(await weeklyEmails(deps(sunday), sam, prog)).toMatchObject({ ok: false });
    expect(await saveWeeklyEmail(deps(sunday), sam, prog, "rate-officials", { enabled: true, weekday: 0, time: "18:00", message: "" })).toMatchObject({ ok: false });
    expect(await saveWeeklyEmail(deps(sunday), eve, prog, "rate-officials", { enabled: true, weekday: 0, time: "18:10", message: "" })).toMatchObject({
      ok: false,
      message: expect.stringContaining("quarter hour"),
    });
    const view = await weeklyEmails(deps(sunday), eve, prog);
    const rate = view.ok ? view.emails.find((x) => x.kind === "rate-officials") : null;
    expect(rate).toMatchObject({ enabled: false, weekday: 0, time: "18:00", now: { emails: 1, teams: 1 } });
    expect(rate!.message).toContain("How your ratings help us develop our officials");

    // Off: nothing goes.
    expect((await runWeeklyEmails(deps(sunday))).sent).toEqual([]);
    expect(await saveWeeklyEmail(deps(sunday), eve, prog, "rate-officials", { enabled: true, weekday: 0, time: "18:00", message: "" })).toEqual({ ok: true });
    // Sunday 5:30 PM: not yet. 6:05 PM: once, To Eve, Bcc the Bolts' coach only; a second run sends nothing.
    expect((await runWeeklyEmails(deps(new Date("2026-12-06T22:30:00Z")))).sent).toEqual([]);
    expect((await runWeeklyEmails(deps(sunday))).sent).toEqual([{ program: prog, kind: "rate-officials", recipients: 1 }]);
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ to: "eve@example.com", bcc: ["bo@example.com"], subject: "Winter: please rate the officiating from your games" });
    expect(mail[0].text).toContain("Rate your games now: https://court-captain.com/login/scenic-city");
    expect((await runWeeklyEmails(deps(new Date("2026-12-06T23:20:00Z")))).sent).toEqual([]);
    // More than 6 hours late: skipped until next week.
    expect((await runWeeklyEmails(deps(new Date("2026-12-07T06:00:00Z")))).sent).toEqual([]);

    // A test: only to whoever asks, listing who it would go to.
    mail.length = 0;
    expect(await sendWeeklyTest(deps(sunday), eve, prog, "rate-officials")).toEqual({ ok: true, would: 1 });
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ to: "eve@example.com", subject: "[TEST] Winter: please rate the officiating from your games" });
    expect(mail[0].bcc).toBeUndefined();
    expect(mail[0].text).toContain("bo@example.com");

    // The Sent log: newest first, each send with when, who sent it and who it went to (name, team, email). Only
    // Directors of Events see it.
    expect(await weeklyEmailLog(deps(sunday), sam, prog, "rate-officials")).toMatchObject({ ok: false });
    // The Sent log's title: the last time it really went out (the test doesn't count).
    const lv = await weeklyEmails(deps(sunday), eve, prog);
    expect(lv.ok && lv.emails.find((x) => x.kind === "rate-officials")!.lastSent).toEqual({ at: sunday.toISOString(), recipients: 1, error: null });
    const log = await weeklyEmailLog(deps(sunday), eve, prog, "rate-officials");
    expect(log).toEqual({
      ok: true,
      log: [
        { at: sunday.toISOString(), scheduled: false, by: "Eve X (test)", recipients: 1, sentTo: [{ name: "Eve X", teams: [], email: "eve@example.com" }], error: null, acted: null },
        { at: sunday.toISOString(), scheduled: true, by: "Scheduled", recipients: 1, sentTo: [{ name: "Bo X", teams: ["5B Bolts"], email: "bo@example.com" }], error: null, acted: { teams: 1, done: [] } },
      ],
    });

    // Everyone rated: next week nothing goes. The Sent log counts the Bolts as having taken action (rated after the send).
    await db.pool.query("insert into official_ratings (matchup_id, coach_id, rating, rated_at) values ($1, '5550903', 3, '2026-12-07T15:00:00Z')", [g]);
    const after = await weeklyEmailLog(deps(sunday), eve, prog, "rate-officials");
    expect(after.ok && after.log[1].acted).toEqual({ teams: 1, done: ["5B Bolts"] });
    // The impact pop-up: Directors of Events only; the latest send that teams acted on (the past 7 days).
    expect(await emailImpact(deps(new Date("2026-12-07T16:00:00Z")), sam)).toEqual([]);
    expect(await emailImpact(deps(new Date("2026-12-07T16:00:00Z")), eve)).toEqual([
      { id: expect.any(String), program: "Winter", kind: "rate-officials", title: "🦓 Rate the officiating", at: sunday.toISOString(), coaches: 1, teams: 1, done: ["5B Bolts"] },
    ]);
    expect(await emailImpact(deps(new Date("2026-12-14T16:00:00Z")), eve)).toEqual([]); // over a week old
    mail.length = 0;
    expect((await runWeeklyEmails(deps(new Date("2026-12-13T23:05:00Z")))).sent).toEqual([]);
    expect(mail).toEqual([]);

    // Confirm your schedule (Wednesday 6 PM by default): coaches of teams with games in the next 7 days not confirmed.
    await db.pool.query(
      `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side, court_key, starts)
       values ($1, $2, '2026-12-12', $3, $4, 't', 'a', $5, '10:00')`,
      [prog, div, aces, bolts, `o${gym}-gym`],
    );
    await db.pool.query("insert into scenic_published_schedules (program_id, day, level, published_by, published_at) values ($1, '2026-12-12', 'COMP', 't', now())", [prog]);
    const wed = new Date("2026-12-09T23:05:00Z"); // Wednesday 6:05 PM Eastern
    const c = await weeklyEmails(deps(wed), eve, prog);
    expect(c.ok && c.emails.find((x) => x.kind === "confirm-schedule")).toMatchObject({ weekday: 3, time: "18:00", button: "Confirm your games", now: { emails: 2, teams: 2 } });
    await confirmWeek({ pool: db.pool, now: () => wed }, sam); // the Aces' coach confirms
    expect(await saveWeeklyEmail(deps(wed), eve, prog, "confirm-schedule", { enabled: true, weekday: 3, time: "18:00", message: "" })).toEqual({ ok: true });
    mail.length = 0;
    expect((await runWeeklyEmails(deps(wed))).sent).toEqual([{ program: prog, kind: "confirm-schedule", recipients: 1 }]);
    expect(mail[0]).toMatchObject({ bcc: ["bo@example.com"], subject: "Winter: please confirm your games this week" });
    expect(mail[0].text).toContain("How to confirm:");
    expect(mail[0].text).toContain("Confirm your games: https://court-captain.com/login/scenic-city");
    // Every 12 hours from Wednesday 6 PM: Thursday 6 AM again to the Bolts' coach; once he confirms, nothing; and a game
    // whose time has passed is no longer asked about.
    const confirmSent = (d: Date) => runWeeklyEmails(deps(d)).then((x) => x.sent.filter((y) => y.kind === "confirm-schedule"));
    expect(await confirmSent(new Date("2026-12-10T11:05:00Z"))).toEqual([{ program: prog, kind: "confirm-schedule", recipients: 1 }]);
    expect(await confirmSent(new Date("2026-12-10T11:20:00Z"))).toEqual([]); // once per time
    const c2 = await weeklyEmails(deps(new Date("2026-12-12T23:05:00Z")), eve, prog); // Saturday 6:05 PM: the game was at 10
    expect(c2.ok && c2.emails.find((x) => x.kind === "confirm-schedule")!.now).toMatchObject({ emails: 0, teams: 0 });
    const bo = person("5550903", "Bo");
    await confirmWeek({ pool: db.pool, now: () => new Date("2026-12-10T12:00:00Z") }, bo);
    // The Sent log: both sends to the Bolts' coach show the Bolts took action (confirmed after each).
    const cl = await weeklyEmailLog(deps(new Date("2026-12-10T12:30:00Z")), eve, prog, "confirm-schedule");
    expect(cl.ok && cl.log.map((x) => x.acted)).toEqual([
      { teams: 1, done: ["5B Bolts"] },
      { teams: 1, done: ["5B Bolts"] },
    ]);
    expect(await confirmSent(new Date("2026-12-10T23:05:00Z"))).toEqual([]); // Thursday 6 PM: everyone confirmed

    // ⚠️ A schedule change: just on or off; Thursday and Friday at noon and midnight; only teams that had confirmed.
    expect(await saveWeeklyEmail(deps(wed), eve, prog, "schedule-change", { enabled: true })).toEqual({ ok: true });
    const thuNoon = new Date("2026-12-10T17:05:00Z");
    mail.length = 0;
    expect((await runWeeklyEmails(deps(thuNoon))).sent).toEqual([]); // nothing changed since the Aces confirmed
    await db.pool.query("update scenic_matchups set starts = '11:00' where day = '2026-12-12'");
    const fri0 = new Date("2026-12-11T05:05:00Z"); // Thursday midnight (12:05 AM Friday)
    expect((await runWeeklyEmails(deps(fri0))).sent).toEqual([{ program: prog, kind: "schedule-change", recipients: 2 }]);
    expect(mail[0]).toMatchObject({ bcc: ["bo@example.com", "sam@example.com"], subject: "Winter: a game changed, please confirm you've seen it" }); // both had confirmed
    expect((await runWeeklyEmails(deps(new Date("2026-12-11T05:20:00Z")))).sent).toEqual([]); // once per time
    await confirmWeek({ pool: db.pool, now: () => fri0 }, sam);
    await confirmWeek({ pool: db.pool, now: () => fri0 }, bo);
    expect((await runWeeklyEmails(deps(new Date("2026-12-11T17:05:00Z")))).sent.filter((x) => x.kind === "schedule-change")).toEqual([]); // confirmed: Friday noon sends nothing
    // The email service refuses one: the log says Not sent, and why; nothing claims it went out.
    await db.pool.query("update scenic_matchups set starts = '12:00' where day = '2026-12-12'");
    const friMid = new Date("2026-12-12T05:20:00Z"); // Friday midnight (12:20 AM Saturday)
    const refuse = { ...deps(friMid), sendMail: async () => Promise.reject(new Error("quota reached")) };
    expect((await runWeeklyEmails(refuse)).sent).toEqual([]);
    const bad = await weeklyEmailLog(deps(friMid), eve, prog, "schedule-change");
    expect(bad.ok && bad.log[0]).toMatchObject({
      scheduled: true,
      recipients: 2,
      sentTo: [
        { name: "Bo X", teams: ["5B Bolts"] },
        { name: "Sam X", teams: ["5B Aces"] },
      ],
      error: expect.stringContaining("quota reached"),
    });
    expect(bad.ok && bad.log).toHaveLength(2); // the Thursday-midnight send and this one; Thursday noon found nobody
    // 📋 Roster not complete: every day at the time picked, to the coaches of teams with a game coming up whose roster
    // isn't complete. Neither team has players yet: both coaches. The Bolts finish theirs: only the Aces' coach.
    const r0 = await weeklyEmails(deps(new Date("2026-12-10T23:05:00Z")), eve, prog);
    expect(r0.ok && r0.emails.find((x) => x.kind === "roster-incomplete")).toMatchObject({ daily: true, time: "18:00", now: { emails: 2, teams: 2 } });
    expect(await saveWeeklyEmail(deps(fri0), eve, prog, "roster-incomplete", { enabled: true, weekday: 0, time: "18:00", message: "" })).toEqual({ ok: true });
    await db.pool.query(
      "insert into scenic_team_players (team_id, first_name, last_name, grade, jersey, birthdate, added_by) values ($1, 'Kid', 'One', 5, '3', '2015-10-10', 't')",
      [bolts],
    );
    mail.length = 0;
    const roster = (d: Date) => runWeeklyEmails(deps(d)).then((x) => x.sent.filter((y) => y.kind === "roster-incomplete"));
    expect(await roster(new Date("2026-12-10T23:05:00Z"))).toEqual([{ program: prog, kind: "roster-incomplete", recipients: 1 }]); // Thursday 6:05 PM
    expect(mail.find((m) => m.subject.includes("roster"))).toMatchObject({ bcc: ["sam@example.com"], subject: "Winter: finish your team's roster before your next game" });
    expect(await roster(new Date("2026-12-10T23:20:00Z"))).toEqual([]); // once a day
    expect(await roster(new Date("2026-12-11T23:05:00Z"))).toEqual([{ program: prog, kind: "roster-incomplete", recipients: 1 }]); // Friday again
    const rl = await weeklyEmailLog(deps(fri0), eve, prog, "roster-incomplete");
    expect(rl.ok && rl.log[0].sentTo).toEqual([{ name: "Sam X", teams: ["5B Aces"], email: "sam@example.com" }]);
    expect(rl.ok && rl.log[0].acted).toEqual({ teams: 1, done: [] }); // the Aces' roster isn't complete yet
    // After the last game: no game coming up, nothing goes.
    expect(await roster(new Date("2026-12-13T23:05:00Z"))).toEqual([]);

    // 📝 Get Registered: on the days picked (Thursday and Sunday to start), to teams not ALL Season not registered for
    // the next Game Day whose deadline (9 PM the Sunday before) hasn't passed; the day and deadline filled in.
    const days = (
      await db.pool.query<{ id: string; day: string }>(
        "insert into game_days (day, created_by) values ('2026-12-19', 't'), ('2026-12-26', 't') returning id::text, day::text",
      )
    ).rows;
    await db.pool.query("insert into program_game_days (program_id, game_day_id, added_by) select $1, id, 't' from game_days where day in ('2026-12-19', '2026-12-26')", [prog]);
    const thu = new Date("2026-12-10T17:05:00Z"); // Thursday 12:05 PM
    const g0 = await weeklyEmails(deps(thu), eve, prog);
    const reg = g0.ok ? g0.emails.find((x) => x.kind === "get-registered")! : null;
    expect(reg).toMatchObject({ pickDays: true, weekdays: [0, 4], time: "12:00", now: { emails: 2, teams: 2 } });
    expect(reg!.subject).toBe("Winter: register for Sat, Dec 19 by 9:00 PM Sunday, December 13");
    expect(reg!.example).toContain("the next Game Day, Saturday, December 19. To play that day, register by 9:00 PM Sunday, December 13 (Eastern)");
    expect(await saveWeeklyEmail(deps(thu), eve, prog, "get-registered", { enabled: true, weekdays: [], time: "12:00" })).toMatchObject({ ok: false });
    expect(await saveWeeklyEmail(deps(thu), eve, prog, "get-registered", { enabled: true, weekdays: [4, 0], time: "12:00" })).toEqual({ ok: true });
    // The Aces register for Dec 19: only the Bolts' coach.
    await db.pool.query(
      "insert into scenic_registration_days (program_id, team_id, game_day_id, kind, registered_by) values ($1, $2, $3, 'single_1', 't')",
      [prog, aces, days.find((d) => d.day === "2026-12-19")!.id],
    );
    const regSent = (d: Date) => runWeeklyEmails(deps(d)).then((x) => x.sent.filter((y) => y.kind === "get-registered"));
    mail.length = 0;
    expect(await regSent(thu)).toEqual([{ program: prog, kind: "get-registered", recipients: 1 }]);
    expect(mail.find((m) => m.subject.includes("register"))).toMatchObject({ bcc: ["bo@example.com"], subject: "Winter: register for Sat, Dec 19 by 9:00 PM Sunday, December 13" });
    expect(await regSent(new Date("2026-12-11T17:05:00Z"))).toEqual([]); // Friday: not a day picked
    expect(await regSent(new Date("2026-12-13T17:05:00Z"))).toEqual([{ program: prog, kind: "get-registered", recipients: 1 }]); // Sunday noon
    // Past Sunday's 9 PM: next Thursday it's about Dec 26, and neither team has it.
    mail.length = 0;
    expect(await regSent(new Date("2026-12-17T17:05:00Z"))).toEqual([{ program: prog, kind: "get-registered", recipients: 2 }]);
    expect(mail.find((m) => m.subject.includes("register"))!.subject).toBe("Winter: register for Sat, Dec 26 by 9:00 PM Sunday, December 20");
    // An ALL Season team never gets it.
    await db.pool.query("update scenic_registrations set all_season = true where team_id = $1", [bolts]);
    const g1 = await weeklyEmails(deps(new Date("2026-12-17T17:05:00Z")), eve, prog);
    expect(g1.ok && g1.emails.find((x) => x.kind === "get-registered")!.now).toMatchObject({ emails: 1, teams: 1 });

    const v = await weeklyEmails(deps(fri0), eve, prog);
    expect(v.ok && v.emails.find((x) => x.kind === "schedule-change")!.when).toBe("Thursday noon, Thursday midnight, Friday noon, Friday midnight");
  }, 120_000);
});
