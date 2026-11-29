import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { analytics, bottlenecks, changeTodo, nextSteps, platformHealth, todos } from "./platform-health";
import { createTestDb } from "./testing/db";

describe("CourtCaptain's app health", () => {
  it("next steps: each bottleneck's fix (red first, as given), then the top 3 open To do items", () => {
    const b = [
      { key: "a", tone: "red" as const, title: "Scores missing", lines: [], action: "Remind scorers" },
      { key: "b", tone: "amber" as const, title: "Low use", lines: [], action: "Send reminders" },
    ];
    const t = ["One", "Two", "Three", "Four"].map((text, i) => ({ id: String(i), text, note: null, addedBy: "E", addedAt: "", doneBy: null, doneAt: i === 0 ? "x" : null }));
    expect(nextSteps(b, t).map((s) => [s.tone, s.text])).toEqual([
      ["red", "Remind scorers"],
      ["amber", "Send reminders"],
      ["zinc", "Two"],
      ["zinc", "Three"],
      ["zinc", "Four"],
    ]);
  });

  describe("read and changed", () => {
    let db: Awaited<ReturnType<typeof createTestDb>>;
    beforeAll(async () => {
      db = await createTestDb();
    }, 180_000);
    afterAll(async () => db?.drop());
    const who = (coachId: string) => ({ coachId, firstName: "Ea", lastName: "E", isDirector: true }) as unknown as SessionUser;
    const NOW = new Date("2026-11-28T15:00:00Z");
    const deps = () => ({ pool: db.pool, now: () => NOW });

    it("CourtCaptain staff only; the To do list adds, moves, ticks done and deletes, in order", async () => {
      await db.pool.query("insert into users (coach_id, first_name, last_name, cell, email) values ('5550001', 'Ea', 'E', '4235550001', 'e@x.test'), ('5550002', 'No', 'N', '4235550002', null)");
      await db.pool.query("insert into platform_admins (coach_id, granted_by, granted_at, role) values ('5550001', 't', now(), 'Owner')");
      await db.pool.query("delete from platform_todos");
      expect(await platformHealth(deps(), who("5550002"))).toBeNull();
      expect(await changeTodo(deps(), who("5550002"), { add: { text: "Nope" } })).toMatchObject({ ok: false });
      for (const text of ["First", "Second", "Third"]) expect(await changeTodo(deps(), who("5550001"), { add: { text } })).toEqual({ ok: true });
      expect(await changeTodo(deps(), who("5550001"), { add: { text: "   " } })).toMatchObject({ ok: false });
      let list = await todos(db.pool);
      expect(list.map((t) => t.text)).toEqual(["First", "Second", "Third"]);
      await changeTodo(deps(), who("5550001"), { move: list[2].id, dir: "up" });
      list = await todos(db.pool);
      expect(list.map((t) => t.text)).toEqual(["First", "Third", "Second"]);
      await changeTodo(deps(), who("5550001"), { done: list[0].id, value: true });
      list = await todos(db.pool);
      expect(list.map((t) => [t.text, t.doneBy])).toEqual([
        ["Third", null],
        ["Second", null],
        ["First", "Ea E"],
      ]);
      await changeTodo(deps(), who("5550001"), { remove: list[2].id });
      expect((await todos(db.pool)).length).toBe(2);
    });

    it("analytics and bottlenecks: people on the app, Support waiting, slow spots", async () => {
      await db.pool.query("insert into site_visits (org, hour, coach_id, views) values ('thunder', $1, '5550001', 12)", [new Date("2026-11-27T15:00:00Z")]);
      await db.pool.query("insert into support_questions (coach_id, org, question, asked_at) values ('5550002', 'thunder', 'Help?', '2026-11-26T15:00:00Z')");
      await db.pool.query("insert into slow_spots (day, sql, n, total_ms, max_ms, waited) values ('2026-11-27', 'select * from teams', 3, 3000, 1500, 1)");
      const a = await analytics(db.pool, NOW);
      expect(a).toMatchObject({ active7: 1, views7: 12 });
      expect(a.orgs.find((o) => o.slug === "thunder")).toMatchObject({ active7: 1, views7: 12 });
      const b = await bottlenecks(db.pool, NOW, a);
      expect(b.find((x) => x.key === "support")).toMatchObject({ tone: "red", title: "1 new Support chat" });
      expect(b.find((x) => x.key === "slow")?.lines[0]).toBe("3× · up to 1.5 s · waited for a connection 1× · select * from teams");
      expect(b[0].tone).toBe("red"); // red first
    });
  });
});
