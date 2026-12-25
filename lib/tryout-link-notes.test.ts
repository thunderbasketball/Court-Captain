import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, grant } from "./testing/db";
import { addLinkNote, deleteLinkNote, linkNotes } from "./tryout-marketing";

describe("tryout link notes", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  const now = new Date("2027-01-05T15:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => now });
  let prog = "";
  const director = { coachId: "5550003" };
  const parent = { coachId: "5550001" };

  beforeEach(async () => {
    await db.reset();
    await db.pool.query(
      "insert into users (coach_id, first_name, last_name, cell) values ('5550001','Mo','Ray','4235550001'), ('5550003','Di','Rector','4235550003')",
    );
    await grant(db.pool, "5550003 thunder Director");
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550003', 'thunder', 'players', 'x')");
    prog = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by, tryouts) values ('thunder', 'Season', 'Spring 2027', '2026-12-31', '2027-03-01', 'x', true) returning id::text",
      )
    ).rows[0].id;
  });

  it("a Director of Programs notes where a link was posted; checked on the server; taken off again", async () => {
    expect(await addLinkNote(deps(), parent, { programId: prog, source: "facebook", note: "Hoops group" })).toMatchObject({ ok: false });
    expect(await addLinkNote(deps(), { ...director, actingBy: { coachId: "x" } }, { programId: prog, source: "facebook", note: "x" })).toMatchObject({ ok: false });
    expect(await addLinkNote(deps(), director, { programId: prog, source: "face book!", note: "x" })).toMatchObject({ ok: false });
    expect(await addLinkNote(deps(), director, { programId: prog, source: "facebook", note: "=HYPERLINK()" })).toMatchObject({ ok: false });
    expect(await addLinkNote(deps(), director, { programId: prog, source: "facebook", note: "" })).toMatchObject({ ok: false });
    expect(await addLinkNote(deps(), director, { programId: prog, source: "facebook", note: "  Chattanooga Hoops  Parents group " })).toEqual({ ok: true });
    expect(await addLinkNote(deps(), director, { programId: prog, source: "/Church", note: "Action Church bulletin" })).toEqual({ ok: true });
    const list = await linkNotes(db.pool, prog);
    expect(list.map((n) => [n.source, n.note, n.by])).toEqual([
      ["church", "Action Church bulletin", "Di Rector"],
      ["facebook", "Chattanooga Hoops Parents group", "Di Rector"],
    ]);
    expect(await deleteLinkNote(deps(), parent, { programId: prog, id: list[0].id })).toMatchObject({ ok: false });
    expect(await deleteLinkNote(deps(), director, { programId: prog, id: list[0].id })).toEqual({ ok: true });
    expect((await linkNotes(db.pool, prog)).map((n) => n.source)).toEqual(["facebook"]);
  });
});
