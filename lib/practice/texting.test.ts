import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "../auth/service";
import { createTestDb } from "../testing/db";
import { zonedTime } from "../time";
import { practiceCoaches } from "./texting";

const person = (coachId: string, isDirector: boolean): SessionUser => ({
  coachId,
  firstName: "X",
  lastName: "X",
  isDirector,
  isCoach: !isDirector,
  requestPending: false,
  hasThunderRole: true,
});
const director = person("9913694", true);
const coach = person("5550001", false);
const at = (day: number, hour = 18) => zonedTime(2026, 12, day, hour);

describe("practiceCoaches", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values
         ('9913694','Earl','Epps','4239913694'), ('5550001','Hal','Adams','4235550001'), ('5550002','Pam','Baker','4235550002'),
         ('5550003','Olga','Cole','4235550003'), ('5550004','Ned','Dunn','4235550004')`,
    );
    const t = await db.pool.query<{ id: string }>(
      `insert into teams (name, gender, grades, grade_sort, level, created_by) values
         ('4G A','Girls','{4}',4,'REC','x'), ('5G B','Girls','{5}',5,'REC','x'), ('6B C','Boys','{6}',6,'REC','x') returning id::text`,
    );
    const [a, b, c] = t.rows.map((r) => r.id);
    await db.pool.query(
      `insert into team_staff (team_id, coach_id, role, added_by) values
         ($1,'5550001','HeadCoach','x'), ($1,'5550002','TeamParent','x'), ($2,'5550001','AsstCoach','x'),
         ($2,'5550004','Manager','x'), ($3,'5550003','HeadCoach','x')`,
      [a, b, c],
    );
    const g = await db.pool.query<{ id: string }>(
      "insert into gyms (name) values ('Action Church'), ('East Ridge') returning id::text",
    );
    const ct = await db.pool.query<{ id: string }>(
      "insert into courts (gym_id, name) values ($1,'Goal #1'), ($2,'Goal #1') returning id::text",
      [g.rows[0].id, g.rows[1].id],
    );
    const [church, ridge] = ct.rows.map((r) => r.id);
    // Action Church: 4G A Mon 12/14, 5G B Thu 12/17, an open slot Tue. East Ridge: 6B C Mon.
    await db.pool.query(
      `insert into slots (court_id, starts_at, team_id, created_by) values
         ($1, $3, $5, 'x'), ($1, $4, $6, 'x'), ($2, $3, $7, 'x'), ($1, $8, null, 'x')`,
      [church, ridge, at(14), at(17, 19), a, b, c, at(15)],
    );
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  const deps = () => ({ pool: db.pool });

  it("one day: staff of teams practicing at that gym that day, never team parents or other gyms", async () => {
    const r = await practiceCoaches(deps(), director, {
      gym: "Action Church",
      from: "2026-12-14",
      to: "2026-12-14",
    });
    expect(r).toEqual({
      ok: true,
      people: [{ name: "Hal Adams", cell: "4235550001", teams: ["4G A"] }],
    });
  });

  it("the week: everyone once, with all their teams", async () => {
    const r = await practiceCoaches(deps(), director, {
      gym: "Action Church",
      from: "2026-12-14",
      to: "2026-12-20",
    });
    expect(r).toEqual({
      ok: true,
      people: [
        { name: "Hal Adams", cell: "4235550001", teams: ["4G A", "5G B"] },
        { name: "Ned Dunn", cell: "4235550004", teams: ["5G B"] },
      ],
    });
    const ridge = await practiceCoaches(deps(), director, {
      gym: "East Ridge",
      from: "2026-12-14",
      to: "2026-12-20",
    });
    expect(ridge.ok && ridge.people.map((p) => p.name)).toEqual(["Olga Cole"]);
  });

  it("Directors only; bad or too-long ranges refused", async () => {
    expect(
      await practiceCoaches(deps(), coach, {
        gym: "Action Church",
        from: "2026-12-14",
        to: "2026-12-14",
      }),
    ).toMatchObject({ ok: false });
    expect(
      await practiceCoaches(deps(), director, {
        gym: "",
        from: "2026-12-14",
        to: "2026-12-14",
      }),
    ).toMatchObject({ ok: false });
    expect(
      await practiceCoaches(deps(), director, {
        gym: "Action Church",
        from: "2026-12-14",
        to: "2026-12-31",
      }),
    ).toMatchObject({ ok: false });
    expect(
      await practiceCoaches(deps(), director, {
        gym: "Action Church",
        from: "12/14",
        to: "2026-12-14",
      }),
    ).toMatchObject({ ok: false });
  });
});
