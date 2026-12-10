import { describe, expect, it } from "vitest";
import { addLabel, addable, bookingLines, choiceCode, fromChoiceCode, closeLabel, closedReason, optionLastDay, planChoice, type Choice, type ProgramOption } from "./program-options";

const offered: ProgramOption[] = [
  { kind: "all_season", feeCents: 30000 },
  { kind: "single_1", feeCents: 3500 },
  { kind: "single_2nd", feeCents: 2000 },
  { kind: "single_2", feeCents: 6000 },
];
const dates = ["2026-12-05", "2026-12-12", "2026-12-19", "2027-01-09"];
const none: Choice = { allSeason: false, days: [] };

describe("League registration choices", () => {
  it("ALL Season: 1GG every Game Day and the brackets; a 2nd Game makes a day 2GG", () => {
    const r = planChoice(offered, dates, none, { allSeason: true, days: [{ date: "2026-12-12", kind: "single_2nd" }] });
    expect(r).toMatchObject({
      result: { perDate: { "2026-12-05": 1, "2026-12-12": 2, "2026-12-19": 1, "2027-01-09": 1 }, bracket: true, feeCents: 32000 },
      newFeeCents: 32000,
    });
  });

  it("Single Days: 1GG or 2GG per date; the brackets need half the Game Days; fees per date", () => {
    const one = planChoice(offered, dates, none, { allSeason: false, days: [{ date: "2026-12-05", kind: "single_2" }] });
    expect(one).toMatchObject({ result: { perDate: { "2026-12-05": 2 }, bracket: false, feeCents: 6000 } });
    const had = (one as { merged: Choice }).merged;
    // Later: another day, then a 2nd Game on it. Two of four days = half: in the brackets.
    const two = planChoice(offered, dates, had, { allSeason: false, days: [{ date: "2027-01-09", kind: "single_1" }] });
    expect(two).toMatchObject({ result: { perDate: { "2026-12-05": 2, "2027-01-09": 1 }, bracket: true }, newFeeCents: 3500 });
    const three = planChoice(offered, dates, (two as { merged: Choice }).merged, {
      allSeason: false,
      days: [{ date: "2027-01-09", kind: "single_2nd" }],
    });
    expect(three).toMatchObject({ result: { perDate: { "2027-01-09": 2 }, feeCents: 11500 }, newFeeCents: 2000 });
  });

  it("refuses what doesn't fit", () => {
    const err = (had: Choice, add: Choice) => (planChoice(offered, dates, had, add) as { error?: string }).error;
    const day = (date: string, kind: "single_1" | "single_2nd" | "single_2") => ({ allSeason: false, days: [{ date, kind }] });
    expect(err(none, none)).toBe("Pick ALL Season or at least one date.");
    expect(err(none, day("2026-12-06", "single_1"))).toMatch(/isn't one of this League's Game Days/);
    expect(err(none, day("2026-12-05", "single_2nd"))).toMatch(/needs a game that day first/);
    expect(err({ allSeason: true, days: [] }, day("2026-12-05", "single_1"))).toMatch(/ALL Season already plays/);
    expect(err({ allSeason: true, days: [] }, day("2026-12-05", "single_2"))).toMatch(/Pick Add a 2nd Game/);
    expect(err(day("2026-12-05", "single_1"), day("2026-12-05", "single_1"))).toMatch(/Already registered/);
    expect(err({ allSeason: true, days: [] }, { allSeason: true, days: [] })).toBe("Already registered for ALL Season.");
    expect(
      (planChoice([{ kind: "single_1", feeCents: 100 }], dates, none, { allSeason: true, days: [] }) as { error?: string }).error,
    ).toBe("This League doesn't offer ALL Season.");
  });

  it("each option's own close: on a date, or days before the event; only new additions are checked", () => {
    const opts: ProgramOption[] = [
      { kind: "all_season", feeCents: 30000, closesOn: "2026-11-30" },
      { kind: "single_1", feeCents: 3500, closesDaysBefore: 3 },
      { kind: "single_2nd", feeCents: 2000 },
    ];
    expect(optionLastDay(opts[0], dates[0])).toBe("2026-11-30");
    expect(optionLastDay(opts[1], "2026-12-12")).toBe("2026-12-09");
    expect(optionLastDay(opts[2], "2026-12-12")).toBeNull();
    const all: Choice = { allSeason: true, days: [] };
    expect(closedReason(opts, dates, none, all, "2026-11-30")).toBeNull();
    expect(closedReason(opts, dates, none, all, "2026-12-01")).toBe("ALL Season registration closed Nov 30.");
    const dec12: Choice = { allSeason: false, days: [{ date: "2026-12-12", kind: "single_1" }] };
    expect(closedReason(opts, dates, none, dec12, "2026-12-09")).toBeNull();
    expect(closedReason(opts, dates, none, dec12, "2026-12-10")).toBe("1 Game – Single Day for Dec 12 closed Dec 9.");
    // Already registered: not checked again.
    expect(closedReason(opts, dates, dec12, dec12, "2026-12-10")).toBeNull();
    expect(closeLabel(opts[0])).toBe("closes Nov 30");
    expect(closeLabel(opts[1])).toBe("closes 3 days before each date");
    expect(closeLabel({ kind: "all_season", feeCents: 1, closesDaysBefore: 1 })).toBe("closes 1 day before the first Game Day");
    expect(closeLabel(opts[2])).toBe("");
  });
});

describe("what a registered team can still add (the Add button's words)", () => {
  const opts = [
    { kind: "all_season" as const, feeCents: 25000, closesOn: "2026-11-28" },
    { kind: "single_1" as const, feeCents: 4000, closesDaysBefore: 6 },
    { kind: "single_2" as const, feeCents: 7500, closesDaysBefore: 6 },
    { kind: "single_2nd" as const, feeCents: 3500, closesDaysBefore: 6 },
  ];
  const dates = ["2026-12-05", "2026-12-12"];
  const today = "2026-11-23";
  it("ALL Season (ALL Season closed): only a 2nd Game; on single days with one left: both; REC (no 2nd Game option) and full: none", () => {
    expect(addLabel(addable(opts, dates, { allSeason: true, days: [] }, today))).toBe("Add a 2nd Game");
    expect(addLabel(addable(opts, dates, { allSeason: false, days: [{ date: "2026-12-05", kind: "single_1" }] }, today))).toBe(
      "Add dates or a 2nd Game",
    );
    const rec = opts.filter((o) => o.kind !== "single_2nd");
    expect(addLabel(addable(rec, dates, { allSeason: false, days: [{ date: "2026-12-05", kind: "single_1" }] }, today))).toBe("Add dates");
    expect(addLabel(addable(rec, dates, { allSeason: true, days: [] }, today))).toBeNull();
    // Everything closed (the day before the last Game Day's 6-day close): nothing.
    expect(addLabel(addable(opts, dates, { allSeason: true, days: [] }, "2026-12-07"))).toBeNull();
  });

  it("says in full what's being booked, and carries it through a page address", () => {
    const c: Choice = { allSeason: true, days: [{ date: "2026-12-19", kind: "single_2nd" }] };
    expect(bookingLines(c).map((l) => l.text)).toEqual([
      "ALL Season: 1 game every Game Day, and the brackets",
      "A 2nd game on Saturday, Dec 19 (2 games that day)",
    ]);
    expect(bookingLines({ allSeason: false, days: [{ date: "2027-01-09", kind: "single_1" }] })[0].text).toBe("1 game on Saturday, Jan 9");
    expect(fromChoiceCode(choiceCode(c))).toEqual(c);
    for (const bad of [null, "", "hello", "2026-12-19.<b>", "2026-12-19"]) expect(fromChoiceCode(bad)).toBeNull();
  });
});
