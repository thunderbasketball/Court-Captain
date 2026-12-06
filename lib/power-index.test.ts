import { describe, expect, it } from "vitest";
import { computePi, consistency, type PiGame, type PiTeam } from "./power-index";

const team = (id: string, grade: number, level = "REC"): PiTeam => ({ id, grade, level });
const win = (a: PiTeam, b: PiTeam, scoreA = 30, scoreB = 20, bracket = false): PiGame => ({ a, b, scoreA, scoreB, forfeit: null, bracket });
const pi = (teams: PiTeam[], games: PiGame[]) => computePi(teams.map((t) => t.id), games);

describe("the Power Index", () => {
  it("everyone starts at 500; the grade itself never matters: 3rd vs 3rd moves exactly as 8th vs 8th", () => {
    const [a3, b3, a8, b8] = [team("a3", 3), team("b3", 3), team("a8", 8), team("b8", 8)];
    const r = pi([a3, b3, a8, b8], [win(a3, b3), win(a8, b8)]);
    expect(r.get("a3")).toEqual(r.get("a8"));
    expect(r.get("b3")).toEqual(r.get("b8"));
    expect(r.get("a3")!.pi).toBeGreaterThan(500);
    expect(r.get("a3")).toMatchObject({ wins: 1, losses: 0, games: 1 });
    expect(pi([a3, b3], []).get("a3")).toEqual({ pi: 500, wins: 0, losses: 0, games: 0 });
  });

  it("playing up, and REC beating COMP, gain more; losing down, and COMP losing to REC, cost more", () => {
    const same = pi([team("x", 4), team("y", 4)], [win(team("x", 4), team("y", 4))]).get("x")!.pi;
    const up = pi([team("x", 4), team("y", 5)], [win(team("x", 4), team("y", 5))]).get("x")!.pi; // a 4th beats a 5th
    const recBeatsComp = pi([team("x", 4), team("y", 4, "COMP")], [win(team("x", 4), team("y", 4, "COMP"))]);
    expect(up).toBeGreaterThan(same);
    expect(recBeatsComp.get("x")!.pi).toBeGreaterThan(up); // +100 for the level beats +50 for one grade
    const lostSame = pi([team("x", 5), team("y", 5)], [win(team("y", 5), team("x", 5))]).get("x")!.pi;
    const lostDown = pi([team("x", 5), team("y", 4)], [win(team("y", 4), team("x", 5))]).get("x")!.pi; // a 5th loses to a 4th
    expect(lostDown).toBeLessThan(lostSame);
    expect(recBeatsComp.get("y")!.pi).toBeLessThan(lostSame); // COMP losing to REC costs the most
  });

  it("tough close wins count more than blowouts; a close loss costs less; a forfeit is a plain win; few games stay near 500; Brackets weigh more", () => {
    const [a, b] = [team("a", 5), team("b", 5)];
    const res = (sa: number, sb: number) => pi([a, b], [win(a, b, sa, sb)]);
    const by = (sa: number, sb: number) => res(sa, sb).get("a")!.pi;
    expect(by(31, 30)).toBeGreaterThan(by(40, 30)); // a 1-point win beats a 10-point win
    expect(by(40, 30)).toBeGreaterThan(by(60, 30)); // a blowout counts least
    expect(res(31, 30).get("b")!.pi).toBeGreaterThan(res(40, 30).get("b")!.pi); // a close loss costs less
    const ff = pi([a, b], [{ a, b, scoreA: null, scoreB: null, forfeit: "b", bracket: false }]).get("a")!;
    expect(ff).toMatchObject({ wins: 1, games: 1 });
    expect(ff.pi).toBeGreaterThan(500);
    expect(by(40, 30)).toBeLessThan(560); // one game: pulled toward 500
    expect(pi([a, b], [win(a, b, 40, 30, true)]).get("a")!.pi).toBeGreaterThan(by(40, 30));
    // Unscored games don't count.
    expect(pi([a, b], [{ a, b, scoreA: null, scoreB: null, forfeit: null, bracket: false }]).get("a")!.games).toBe(0);
  });

  it("beating a strong team counts more than beating a weak one; opponents' opponents count too", () => {
    const [x, y, strong, weak, s2, w2] = ["x", "y", "strong", "weak", "s2", "w2"].map((id) => team(id, 5));
    // strong and weak each played one other game first: strong won, weak lost.
    const first = [win(strong, s2), win(w2, weak)];
    const r1 = pi([x, strong, weak, s2, w2], [...first, win(x, strong)]);
    const r2 = pi([x, strong, weak, s2, w2], [...first, win(x, weak)]);
    expect(r1.get("x")!.pi).toBeGreaterThan(r2.get("x")!.pi);
    // Same results for x and y; only y's opponent's opponent is stronger.
    const [o1, o2, t1, t2] = ["o1", "o2", "t1", "t2"].map((id) => team(id, 5));
    const base = pi([x, y, o1, o2, t1, t2], [win(o1, t1), win(o2, t2), win(t2, team("z", 5)), win(t2, team("z2", 5)), win(x, o1), win(y, o2)]);
    expect(base.get("y")!.pi).toBeGreaterThan(base.get("x")!.pi);
    void weak;
  });

  it("steady results earn up to +20; swinging between upsets costs up to 20; no credit for steadily losing", () => {
    expect(consistency([0.3, 0.3])).toBe(0); // under 3 games
    expect(consistency([0.3, 0.3, 0.3])).toBeCloseTo(12); // steady: 20 × 3/5
    expect(consistency([0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3])).toBeCloseTo(16); // more games, nearer 20
    expect(consistency([0.9, -0.9, 0.9, -0.9])).toBeLessThan(-10); // big upsets both ways
    expect(consistency([-0.3, -0.3, -0.3])).toBe(0); // steadily losing: no credit
    expect(consistency([-0.9, 0.9, -0.9])).toBeLessThan(0);
  });
});
