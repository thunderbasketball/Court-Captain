import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { REFTOWN_HEADER, officials, reftownGames, reftownPlaces, reftownFile, reftownPreview, reftownRows, reftownUnplaced, reftownDayPlaces, saveReftownDayPlaces, mayExportReftown, saveReftownPlaces, setRefAssignor, type RefGame } from "./reftown";
import { createTestDb, grant } from "./testing/db";
import { xlsx } from "./xlsx";

const g = (gym: string, court: string, starts: string, extra: Partial<RefGame> = {}): RefGame => ({
  day: "2026-10-03",
  starts,
  gym,
  court,
  level: "COMP",
  grade: 5,
  assignor: "Scott Gilbert",
  ...extra,
});

describe("reftownRows", () => {
  it("by gym, court and time, a blank row between courts, as RefTown takes them", () => {
    const rows = reftownRows([
      g("Ridgeland HS", "Aux", "09:00"),
      g("East Hamilton HS", "Main", "09:00"),
      g("East Hamilton HS", "Aux", "13:35", { level: "REC", grade: 1 }),
      g("East Hamilton HS", "Aux", "09:55"),
    ]);
    expect(rows).toEqual([
      ["Date", "Time", "Location", "SubLocation", "Level", "CrewType", "Assignor", "Payor"],
      ["10/3/26", "9:55 AM", "East Hamilton HS", "Aux", "Comp", "2-person", "Scott Gilbert", "East Hamilton HS"],
      ["10/3/26", "1:35 PM", "East Hamilton HS", "Aux", "Rec", "1-person", "Scott Gilbert", "East Hamilton HS"],
      ["", "", "", "", "", "", "", ""],
      ["10/3/26", "9:00 AM", "East Hamilton HS", "Main", "Comp", "2-person", "Scott Gilbert", "East Hamilton HS"],
      ["", "", "", "", "", "", "", ""],
      ["10/3/26", "9:00 AM", "Ridgeland HS", "Aux", "Comp", "2-person", "Scott Gilbert", "Ridgeland HS"],
    ]);
  });
  it("never a formula; no assignor leaves it empty", () => {
    expect(reftownRows([g("=HYPERLINK()", "Main", "12:00", { assignor: null })])[1]).toEqual([
      "10/3/26",
      "12:00 PM",
      "'=HYPERLINK()",
      "Main",
      "Comp",
      "2-person",
      "",
      "'=HYPERLINK()",
    ]);
  });
  it("1st Grade (and younger) 1-person, the rest 2-person, unless the League set its minimum", () => {
    expect([0, 1, 2, 8].map((g) => officials(g))).toEqual(["1-person", "1-person", "2-person", "2-person"]);
    expect([officials(1, 2), officials(5, 3), officials(5, null)]).toEqual(["2-person", "3-person", "2-person"]);
  });
});

describe("reftownPreview", () => {
  it("flags what to check: no assignor, no RefTown name, not published, TBD, two games at once, games left off the Grid", () => {
    const p = reftownPreview(
      [
        g("Gym A", "Main", "09:00", { teams: "Ants at Bees", published: true, named: true }),
        g("Gym A", "Main", "09:00", { teams: "Cats at Dogs", published: false, named: true }),
        g("Gym B", "Main", "10:00", { teams: "TBD at Eels", published: true, named: false, assignor: null }),
      ],
      2,
    );
    expect(p.games).toBe(3);
    expect(p.rows.map((r) => r && r.flags)).toEqual([["Two games on this court at this time"], ["Not published yet", "Two games on this court at this time"], null, ["Opponent TBD"]]);
    expect(p.questions).toEqual([
      "No referee assignor set: the Assignor column is empty. Set it in Games to officiate → ⬇ RefTown → RefTown settings.",
      "No RefTown name for Gym B, Main: the app's name is used. Check it matches RefTown (Gyms, below).",
      "1 game not published yet: it may still change.",
      "1 game with the opponent TBD: still needs referees?",
      "2 games share a court and time with another: fix it on the Grid.",
      "2 games not on the Grid yet (no time or court): left out of the file.",
    ]);
    expect(reftownPreview([g("Gym A", "Main", "09:00", { teams: "Ants at Bees", published: true, named: true })], 0).questions).toEqual([]);
    expect(REFTOWN_HEADER).toHaveLength(8);
  });
});

describe("xlsx", () => {
  it("is a zip holding the sheet, text escaped", () => {
    const b = xlsx("Games", [["A & <B>", ""], ["", "c"]]);
    expect([...b.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const text = new TextDecoder().decode(b);
    expect(text).toContain("xl/worksheets/sheet1.xml");
    expect(text).toContain("A &amp; &lt;B&gt;");
    expect(text).toContain('<c r="B2" t="inlineStr">');
  });
});

describe("RefTown games and the assignor", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const one = async (sql: string, p: unknown[] = []) => (await db.pool.query<{ id: string }>(sql, p)).rows[0]?.id as string;

  it("a Game Day's placed League games with the League's assignor; only Directors of Events set it", async () => {
    const prog = await one(
      "insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by) values ('League', 'W', '2026-12-05', '2027-02-28', '2026-10-01', '2027-01-31', 't', 't') returning id::text",
    );
    const org = (await db.pool.query<{ org: string }>("select org from scenic_programs where id = $1", [prog])).rows[0].org;
    const div = await one("insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Boys', 1, 1) returning id::text", [prog]);
    const grp = await one("insert into scenic_grade_groups (division_id, grade, level) values ($1, 1, 'REC') returning id::text", [div]);
    const pool = await one("insert into scenic_pools (group_id, name) values ($1, 'A') returning id::text", [grp]);
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5570001', 'Ty', 'X', '4235570001')");
    const team = async (name: string) => {
      const id = await one(
        "insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, created_by, updated_by) values ($1, 'Boys', 1, 1, 'REC', '5570001', 't', 't') returning id::text",
        [name],
      );
      await db.pool.query("insert into scenic_registrations (program_id, team_id, pool_id, registered_by) values ($1, $2, $3, 't')", [prog, id, pool]);
      return id;
    };
    const [a, b] = [await team("Ants"), await team("Bees")];
    const gym = await one("insert into gyms (name, org) values ('East Hamilton High School', 'thunder') returning id::text");
    const c = await team("Cats");
    const game = (other: string, starts: string | null, court: string | null) =>
      db.pool.query(
        "insert into scenic_matchups (program_id, division_id, day, team_a, team_b, starts, court_key, created_by) values ($1, $2, '2026-12-05', $3, $4, $5, $6, 't')",
        [prog, div, a, other, starts, court],
      );
    await game(b, "10:50", `o${gym}`);
    await game(c, null, null); // not on the Grid yet: left out

    const ty = { coachId: "5570001", firstName: "Ty", lastName: "X" } as SessionUser;
    const deps = { pool: db.pool, now: () => new Date() };
    expect(await setRefAssignor(deps, ty, prog, "Scott Gilbert")).toMatchObject({ ok: false });
    expect(await setRefAssignor(deps, ty, prog, "=cmd")).toMatchObject({ ok: false });
    await db.pool.query("update scenic_programs set ref_assignor = 'Scott Gilbert' where id = $1", [prog]);

    const games = await reftownGames(db.pool, org, "2026-12-05");
    expect(reftownRows(games).slice(1)).toEqual([["12/5/26", "10:50 AM", "East Hamilton High School", "Main", "Rec", "1-person", "Scott Gilbert", "East Hamilton High School"]]);
    expect(games[0]).toMatchObject({ teams: "Bees at Ants", published: false, named: false });
    expect(await reftownUnplaced(db.pool, org, "2026-12-05")).toBe(1);
    // A row taken out in the preview is left out of the file.
    expect((await reftownFile(db.pool, org, "2026-12-05")).games).toBe(1);
    expect((await reftownFile(db.pool, org, "2026-12-05", new Set([games[0].id!]))).games).toBe(0);

    // RefTown names: Directors of Events only; then the export uses them.
    expect(await reftownPlaces(db.pool, ty, prog)).toMatchObject({ ok: false });
    await grant(db.pool, `5570001 ${org} Director`);
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5570001', $1, 'programs', 't')", [org]);
    const places = await reftownPlaces(db.pool, ty, prog);
    expect(places).toEqual({ ok: true, places: [{ key: `o${gym}`, gym: "East Hamilton High School", court: "Main", location: null, subLocation: null, excluded: false, games: 1 }] });
    expect(await saveReftownPlaces(deps, ty, prog, [{ key: "o999", location: "X", subLocation: "Y", excluded: false }])).toMatchObject({ ok: false });
    expect(await saveReftownPlaces(deps, ty, prog, [{ key: `o${gym}`, location: "East Hamilton HS", subLocation: "", excluded: false }])).toMatchObject({ ok: false });
    expect(await saveReftownPlaces(deps, ty, prog, [{ key: `o${gym}`, location: "East Hamilton HS", subLocation: "Main", excluded: false }])).toEqual({ ok: true, saved: 1, excluded: 0 });
    expect((await reftownGames(db.pool, org, "2026-12-05"))[0]).toMatchObject({ gym: "East Hamilton HS", court: "Main", named: true });
    expect(await saveReftownPlaces(deps, ty, prog, [{ key: `o${gym}`, location: "", subLocation: "", excluded: false }])).toEqual({ ok: true, saved: 0, excluded: 0 });
    expect((await reftownGames(db.pool, org, "2026-12-05"))[0]).toMatchObject({ gym: "East Hamilton High School", named: false });

    // A gym left out (the preview's Gyms; Schedulers too): not in the file, named in the preview; checked again: back in.
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5570002', 'Sue', 'X', '4235570002')");
    const sue = { coachId: "5570002", firstName: "Sue", lastName: "X" } as SessionUser;
    expect(await reftownDayPlaces(db.pool, sue, org, "2026-12-05")).toMatchObject({ ok: false });
    await grant(db.pool, `5570002 ${org} Director`);
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5570002', $1, 'scheduling', 't')", [org]);
    expect(await saveReftownDayPlaces(deps, sue, org, "2026-12-05", [{ key: `o${gym}`, location: "", subLocation: "", excluded: true }])).toEqual({ ok: true, saved: 0, excluded: 1 });
    const out = await reftownGames(db.pool, org, "2026-12-05");
    expect((await reftownFile(db.pool, org, "2026-12-05")).games).toBe(0);
    expect(reftownPreview(out, 0)).toMatchObject({ games: 0, questions: expect.arrayContaining(["Left out of RefTown (Gyms, below): East Hamilton High School, Main (1 game)."]) });
    expect(await saveReftownDayPlaces(deps, sue, org, "2026-12-05", [{ key: `o${gym}`, location: "", subLocation: "", excluded: false }])).toEqual({ ok: true, saved: 0, excluded: 0 });
    expect((await reftownFile(db.pool, org, "2026-12-05")).games).toBe(1);
    expect(await reftownGames(db.pool, org, "2026-12-12")).toEqual([]);

    // The officials group approved for the League (Earl, Dec 9: RefTown on its page): its Director of Officials exports
    // and sets the assignor and RefTown gyms; not before it's approved, and not a Director of something else there.
    const refs = "refs-test";
    await db.pool.query(`delete from org_role_types where org = '${refs}'; delete from organizations where slug = '${refs}'`);
    await db.pool.query(`insert into organizations (slug, name, short_name, kind) values ('${refs}', 'Refs', 'RF', 'Officials')`);
    await db.pool.query(`insert into org_role_types (org, role) select '${refs}', r from unnest(array['Request', 'Coach', 'Director', 'Admin', 'Owner']) r`);
    await db.pool.query(`insert into org_features (org, feature, source, turned_on_by) values ('${refs}', 'court-officials', 'setup', 't')`);
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5570003', 'Ora', 'X', '4235570003'), ('5570004', 'Pat', 'X', '4235570004')");
    const ora = { coachId: "5570003", firstName: "Ora", lastName: "X" } as SessionUser;
    const pat = { coachId: "5570004", firstName: "Pat", lastName: "X" } as SessionUser;
    await grant(db.pool, `5570003 ${refs} Director`);
    await grant(db.pool, `5570004 ${refs} Director`);
    await db.pool.query(`insert into director_areas (coach_id, org, area, granted_by) values ('5570003', '${refs}', 'officials', 't'), ('5570004', '${refs}', 'uniforms', 't')`);
    await db.pool.query("insert into officiating_partnerships (officials_org, for_org, status, requested_by) values ($1, $2, 'pending', 't')", [refs, org]);
    expect(await mayExportReftown(db.pool, ora, org)).toBe(false);
    expect(await setRefAssignor(deps, ora, prog, "Ora X")).toMatchObject({ ok: false });
    await db.pool.query("update officiating_partnerships set status = 'approved' where officials_org = $1", [refs]);
    expect(await mayExportReftown(db.pool, ora, org)).toBe(true);
    expect(await reftownDayPlaces(db.pool, ora, org, "2026-12-05")).toMatchObject({ ok: true });
    expect(await setRefAssignor(deps, ora, prog, "Ora X")).toEqual({ ok: true });
    expect(await reftownPlaces(db.pool, ora, prog)).toMatchObject({ ok: true });
    expect(await mayExportReftown(db.pool, pat, org)).toBe(false);
    expect(await setRefAssignor(deps, pat, prog, "Pat X")).toMatchObject({ ok: false });
  });
});
