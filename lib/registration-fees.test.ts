import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, grant } from "./testing/db";
import { HEADER, row } from "./testing/winter-registrations/fixtures";
import { loadRows } from "./testing/winter-registrations/import";
import { parseCsv } from "./csv";
import { applyFeeEntry, feeHistory } from "./registration-fees";

describe("Winter fees, kept in the app (TeamSnap retired): Apply payment, Apply discount, Add fee", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  beforeEach(async () => db.reset());
  const NOW = new Date("2027-01-01T18:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => NOW });
  const person = (coachId: string, extra: object = {}) =>
    ({ coachId, firstName: "Earl", lastName: "Epps", isDirector: false, thunderAreas: [], ...extra }) as never;
  const owner = person("5551001");
  const fees = async () =>
    (
      await db.pool.query(
        "select total_fees::float as t, amount_paid::float as p, amount_remaining::float as o, fees_changed_by as by from registrations where registrant_id = '1'",
      )
    ).rows[0];

  it("a payment adds to paid, a discount takes off the total, never more than owed; each logged; Owners only", async () => {
    await db.pool.query(
      "insert into users (coach_id, first_name, last_name, cell) values ('5551001', 'Earl', 'Epps', '4235551001'), ('5551002', 'Cora', 'Coach', '4235551002')",
    );
    await grant(db.pool, "5551001 thunder Owner");
    await loadRows(db.pool, parseCsv([HEADER, row({ rid: "1" })].join("\n")), NOW);
    await db.pool.query("update registrations set total_fees = 350, amount_paid = 100, amount_remaining = 250 where registrant_id = '1'");
    const pay = (who: never, kind: string, amount: string, note?: string) =>
      applyFeeEntry(deps(), who, { registrantId: "1", kind, amount, note });

    // Refused: not an Owner, viewing as someone, a bad kind or amount, more than owed, nobody.
    expect(await pay(person("5551002"), "payment", "50")).toMatchObject({ ok: false });
    expect(await pay(person("5551001", { actingBy: { coachId: "x", name: "X" } }), "payment", "50")).toMatchObject({ ok: false });
    expect(await pay(owner, "refund", "50")).toMatchObject({ ok: false });
    expect(await pay(owner, "payment", "=1+1")).toMatchObject({ ok: false });
    expect(await pay(owner, "payment", "0")).toMatchObject({ ok: false });
    expect(await pay(owner, "payment", "251")).toMatchObject({ ok: false, message: expect.stringContaining("250.00") });
    expect(await applyFeeEntry(deps(), owner, { registrantId: "nobody", kind: "payment", amount: "5" })).toMatchObject({ ok: false });
    expect(await fees()).toMatchObject({ t: 350, p: 100, o: 250 });

    expect(await pay(owner, "payment", "$100.50", "Cash at practice")).toEqual({ ok: true, owes: "149.50" });
    expect(await fees()).toEqual({ t: 350, p: 200.5, o: 149.5, by: "Earl Epps" });
    expect(await pay(owner, "discount", "49.50", "Sibling discount")).toEqual({ ok: true, owes: "100.00" });
    expect(await fees()).toMatchObject({ t: 300.5, p: 200.5, o: 100 });
    expect(await pay(owner, "payment", "100")).toEqual({ ok: true, owes: "0.00" });
    expect(await pay(owner, "payment", "1")).toMatchObject({ ok: false, message: "They don't owe anything." });

    // Add fee: even when nothing is owed, adds to the total (so it's owed), and must say what it's for.
    expect(await pay(owner, "fee", "25")).toMatchObject({ ok: false, message: expect.stringContaining("what the fee is for") });
    expect(await pay(person("5551002"), "fee", "25", "Late fee")).toMatchObject({ ok: false });
    expect(await pay(owner, "fee", "25", "Late fee")).toEqual({ ok: true, owes: "25.00" });
    expect(await fees()).toMatchObject({ t: 325.5, p: 300.5, o: 25 });
    expect(await pay(owner, "payment", "25")).toEqual({ ok: true, owes: "0.00" });

    const h = (await feeHistory(db.pool, ["1"])).get("1")!;
    expect(h.map((x) => [x.kind, Number(x.amount), x.note, x.by])).toEqual([
      ["payment", 25, null, "Earl Epps"],
      ["fee", 25, "Late fee", "Earl Epps"],
      ["payment", 100, null, "Earl Epps"],
      ["discount", 49.5, "Sibling discount", "Earl Epps"],
      ["payment", 100.5, "Cash at practice", "Earl Epps"],
    ]);

    // Waived fees can't take a payment.
    await db.pool.query("update registrations set fees_waived_by = 'X', fees_waived_at = now(), amount_paid = 0, amount_remaining = 325.5 where registrant_id = '1'");
    expect(await pay(owner, "payment", "10")).toMatchObject({ ok: false, message: expect.stringContaining("waived") });
  });
});
