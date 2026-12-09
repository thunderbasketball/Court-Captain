import { describe, expect, it } from "vitest";
import { officialsOn, type HostOfficial } from "./official-pay";

const ref = (id: string, games: HostOfficial["games"]): HostOfficial => ({ id, name: id, cell: "4235550000", email: null, level: "Certified", games, owed: 0, unpriced: 0 });

describe("officialsOn (one gym's officials and pay)", () => {
  it("keeps only that gym's games and pays only those worked", () => {
    const all = [
      ref("a", [
        { matchupId: "1", position: 1, response: "yes", cents: 2500 },
        { matchupId: "2", position: 1, response: null, cents: 2500 },
        { matchupId: "9", position: 1, response: "yes", cents: 2500 },
      ]),
      ref("b", [{ matchupId: "9", position: 2, response: "yes", cents: 2000 }]),
      ref("c", [
        { matchupId: "1", position: 2, response: "no", cents: 2000 },
        { matchupId: "2", position: 2, response: "yes", cents: null },
      ]),
    ];
    const here = officialsOn(all, ["1", "2"]);
    expect(here.map((o) => o.id)).toEqual(["a", "c"]);
    expect(here[0]).toMatchObject({ owed: 5000, unpriced: 0 });
    expect(here[0].games).toHaveLength(2);
    expect(here[1]).toMatchObject({ owed: 0, unpriced: 1 }); // can't make game 1; game 2 has no rate
  });
});
