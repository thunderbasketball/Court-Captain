import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/db";
import { saveUniformSettings, uniformSettings } from "./uniform-settings";

describe("CourtUniforms settings", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  const now = new Date("2026-12-24T15:00:00Z");
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("Owners and Admins set the design date, Uniform fee and sizes; checked on the server", async () => {
    const deps = { pool: db.pool, now: () => now };
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Ann', 'A', '4235550001'), ('5550002', 'Dee', 'D', '4235550002')");
    await db.pool.query("select set_role('5550001', 'thunder', 'Admin', true, 't'), set_role('5550002', 'thunder', 'Director', true, 't'), set_role('5550001', 'scenic-city', 'Admin', true, 't')");
    const ann = { coachId: "5550001", firstName: "Ann", lastName: "A" } as never;
    const dee = { coachId: "5550002", firstName: "Dee", lastName: "D" } as never;
    const good = { designDate: "2026-08-01", fee: "$65.50", sizes: ["AL", "YM", "XXL"] };
    // Not set yet: every size, no date or fee.
    expect(await uniformSettings(db.pool, "thunder")).toMatchObject({ designDate: null, feeCents: null, setBy: null });
    expect((await uniformSettings(db.pool, "thunder")).sizes).toHaveLength(10);
    expect(await saveUniformSettings(deps, dee, "thunder", good)).toMatchObject({ ok: false }); // a Director isn't enough
    expect(await saveUniformSettings(deps, { ...(ann as object), actingBy: "x" } as never, "thunder", good)).toMatchObject({ ok: false });
    expect(await saveUniformSettings(deps, ann, "scenic-city", good)).toMatchObject({ ok: false, message: expect.stringContaining("CourtUniforms") });
    expect(await saveUniformSettings(deps, ann, "thunder", { ...good, designDate: "2026-02-30" })).toMatchObject({ ok: false });
    expect(await saveUniformSettings(deps, ann, "thunder", { ...good, fee: "=1+1" })).toMatchObject({ ok: false });
    expect(await saveUniformSettings(deps, ann, "thunder", { ...good, fee: "1500" })).toMatchObject({ ok: false });
    expect(await saveUniformSettings(deps, ann, "thunder", { ...good, sizes: ["XXL"] })).toMatchObject({ ok: false });
    expect(await saveUniformSettings(deps, ann, "thunder", good)).toEqual({ ok: true });
    expect(await uniformSettings(db.pool, "thunder")).toMatchObject({ designDate: "2026-08-01", feeCents: 6550, sizes: ["YM", "AL"], setBy: "Ann A" });
    // Cleared: no design date, no fee.
    expect(await saveUniformSettings(deps, ann, "thunder", { designDate: "", fee: "", sizes: ["YM"] })).toEqual({ ok: true });
    expect(await uniformSettings(db.pool, "thunder")).toMatchObject({ designDate: null, feeCents: null, sizes: ["YM"] });
  });
});
