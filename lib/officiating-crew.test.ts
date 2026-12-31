import { describe, expect, it } from "vitest";
import { dayCrew, gymCrews } from "./officiating-crew";
import type { BoardDay } from "./officiating-schedule";

const spot = (id: string | null, name: string, answer: "yes" | "no" | null) => ({
  position: 1,
  official: id ? { id, name } : null,
  assignedBy: id ? "Scott" : null,
  answer,
});
const game = (spots: ReturnType<typeof spot>[]) => ({ spots }) as unknown as BoardDay["gyms"][number]["games"][number];

describe("the day's crew", () => {
  it("each official once, ✓ when they said yes to every game, ✗ on any no, else waiting; by last name", () => {
    const d = {
      date: "2027-01-09",
      games: 3,
      open: 1,
      gyms: [
        { key: "g1", place: "Main", games: [game([spot("1", "Ann Zane", "yes"), spot("2", "Bo Adams", null)]), game([spot("1", "Ann Zane", "yes"), spot(null, "", null)])] },
        { key: "g2", place: "Aux", games: [game([spot("3", "Cy Moss", "no"), spot("2", "Bo Adams", "yes")])] },
      ],
    } as unknown as BoardDay;
    expect(dayCrew(d)).toEqual([
      { id: "2", name: "Bo Adams", games: 2, status: "waiting" },
      { id: "3", name: "Cy Moss", games: 1, status: "no" },
      { id: "1", name: "Ann Zane", games: 2, status: "yes" },
    ]);
    // By gym: Bo is waiting at the first gym (one game unanswered) and confirmed at the second.
    const byGym = gymCrews(d).map((g) => [g.place, g.crew.map((c) => `${c.name} ${c.status}`)]);
    expect(byGym).toEqual([
      ["Main", ["Bo Adams waiting", "Ann Zane yes"]],
      ["Aux", ["Bo Adams yes", "Cy Moss no"]],
    ]);
  });
});
