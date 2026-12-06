import { describe, expect, it } from "vitest";
import { balanceOf, pairOf } from "./official-pairing";
import type { BoardGame } from "./officiating-schedule";

const L: Record<string, string> = { c1: "Certified", c2: "Certified", e1: "Experienced", e2: "Experienced", s1: "Student", s2: "Student" };
const levelOf = (id: string) => L[id] ?? null;
const game = (...ids: (string | null)[]): BoardGame => ({
  id: ids.join("-"), kind: "League", orgName: "x", home: "A", away: "B", start: "", end: "", started: false,
  soon: false, gym: "g", court: null,
  spots: ids.map((id, i) => ({ position: i + 1, official: id ? { id, name: id } : null, assignedBy: null, answer: null })),
});

describe("referee pairing", () => {
  it("two Students: red; two Certified: yellow; a 3 and a 1, two 2s, or a spot open: no warning; one-official games never", () => {
    expect(pairOf(game("s1", "s2"), levelOf)).toEqual({ tone: "red", text: "Two Students" });
    expect(pairOf(game("c1", "c2"), levelOf)).toEqual({ tone: "yellow", text: "Two Certified" });
    expect(pairOf(game("c1", "s1"), levelOf)).toBeNull();
    expect(pairOf(game("e1", "e2"), levelOf)).toBeNull();
    expect(pairOf(game("s1", null), levelOf)).toBeNull();
    expect(pairOf(game("s1"), levelOf)).toBeNull(); // K–1st: one official
  });

  it("a gym's day: Certified 3, Experienced 2, Student 1 over its full 2-official games", () => {
    expect(balanceOf([game("c1", "s1"), game("e1", "e2")], levelOf)?.label).toBe("Balanced 4.0");
    expect(balanceOf([game("c1", "c2"), game("c1", "e1")], levelOf)?.label).toBe("Too high 5.5");
    expect(balanceOf([game("s1", "s2"), game("s1", "e1")], levelOf)?.label).toBe("Too low 2.5");
    expect(balanceOf([game("c1", "e1"), game("e1", "e2")], levelOf)?.label).toBe("Avg 4.5"); // between: just the average
    expect(balanceOf([game("c1", null), game("s1")], levelOf)).toBeNull(); // nothing full yet (K–1st doesn't count)
  });
});
