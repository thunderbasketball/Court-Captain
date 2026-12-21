import { describe, expect, it } from "vitest";
import { followedGroups, leagueStandouts, teamResults, teamTotals } from "./league-standouts";
import type { PublicDay, PublicGame, PublicGroup } from "./public-league";

const team = (id: string) => ({ id, name: `T${id}`, tag: "X", pi: 500, w: 0, l: 0 });
const groups: PublicGroup[] = [
  { label: "4th Boys COMP", division: "Boys 4th–5th", level: "COMP", grade: "4th Grade", teams: ["1", "2", "3"].map(team) },
  { label: "5th Boys COMP", division: "Boys 4th–5th", level: "COMP", grade: "5th Grade", teams: ["4"].map(team) },
  { label: "4th Girls REC", division: "Girls 4th–5th", level: "REC", grade: "4th Grade", teams: ["5", "6"].map(team) },
];
const game = (h: string, a: string, hs: number | null, as: number | null, forfeit: "home" | "away" | null = null): PublicGame =>
  ({ group: ["5", "6"].includes(h) ? "4th Girls REC" : "4th Boys COMP", homeId: h, awayId: a, home: `T${h}`, away: `T${a}`, final: hs === null ? null : { id: "g", home: hs, away: as, forfeit, share: false } }) as PublicGame;
const days: PublicDay[] = [
  { date: "2026-12-12", soon: [], games: [game("1", "2", 40, 20), game("3", "4", 30, 28), game("5", "6", 10, 8)] },
  { date: "2026-12-19", soon: [], games: [game("1", "3", 50, 10), game("2", "4", 22, 20), game("5", "6", 0, 0, "home"), game("4", "1", null, null)] },
];

describe("League standouts", () => {
  it("each division's best offense and defense, 2+ scored games, forfeits and unplayed games left out", () => {
    expect(leagueStandouts(groups, days)).toMatchObject([
      {
        key: "Boys 4th–5th|COMP",
        division: "Boys 4th–5th",
        level: "COMP",
        teamIds: ["1", "2", "3", "4"],
        offense: { id: "1", name: "T1", games: 2, avg: 45 },
        defense: { id: "1", name: "T1", games: 2, avg: 15 },
        facts: {
          streak: null, // 2 wins in a row: a streak starts at 3
          bigWin: { date: "2026-12-19", winner: "T1", loser: "T3", won: 50, lost: 10 },
          closest: { date: "2026-12-12", winner: "T3", loser: "T4", won: 30, lost: 28 },
          highScore: { date: "2026-12-12", winner: "T1", loser: "T2", won: 40, lost: 20 },
          tough: { id: "1", name: "T1", opp: 500 },
          unbeaten: [],
        },
      },
      // Girls REC: one scored game each (the forfeit doesn't count), so no offense or defense, but its game's facts.
      {
        key: "Girls 4th–5th|REC",
        division: "Girls 4th–5th",
        level: "REC",
        teamIds: ["5", "6"],
        offense: null,
        defense: null,
        facts: {
          streak: null,
          bigWin: { date: "2026-12-12", winner: "T5", loser: "T6", won: 10, lost: 8 },
          closest: { date: "2026-12-12", winner: "T5", loser: "T6", won: 10, lost: 8 },
          highScore: { date: "2026-12-12", winner: "T5", loser: "T6", won: 10, lost: 8 },
          tough: { id: "5", name: "T5", opp: 500 },
          unbeaten: [],
        },
      },
    ]);
    expect(leagueStandouts(groups, null)).toEqual([]);
  });

  it("each measure's top 5, the leader first", () => {
    const [boys] = leagueStandouts(groups, days);
    expect(boys.top.offense.map((x) => [x.name, x.avg])).toEqual([["T1", 45], ["T4", 24], ["T2", 21], ["T3", 20]]);
    expect(boys.top.defense[0]).toEqual(boys.defense);
    expect(boys.top.bigWin.map((g) => g.won - g.lost)).toEqual([40, 20, 2, 2]);
    expect(boys.top.closest.map((g) => g.won - g.lost)).toEqual([2, 2, 20, 40]);
    expect(boys.top.streak.map((x) => [x.name, x.n])).toEqual([["T1", 2], ["T2", 1]]);
  });

  it("a winning streak of 3 or more, and unbeaten teams", () => {
    const g4: PublicGroup[] = [{ ...groups[0], teams: [{ ...team("1"), w: 3, l: 0 }, team("2"), team("3")] }];
    const d4: PublicDay[] = [
      ...days.slice(0, 1),
      { date: "2026-12-19", soon: [], games: [game("1", "3", 50, 10)] },
      { date: "2027-01-09", soon: [], games: [game("2", "1", 5, 30)] },
    ];
    const [boys] = leagueStandouts(g4, d4);
    expect(boys.facts.streak).toEqual({ id: "1", name: "T1", n: 3 });
    expect(boys.facts.unbeaten).toEqual([{ id: "1", name: "T1", w: 3 }]);
  });

  it("each team's points and its opponents' Power Index", () => {
    const pis: PublicGroup[] = groups.map((g) => ({ ...g, teams: g.teams.map((t) => ({ ...t, pi: 400 + Number(t.id) * 10 })) }));
    const t = teamTotals(pis, days);
    expect(t["1"]).toEqual({ games: 2, scored: 90, allowed: 30, oppPi: 425 }); // played 2 (420) and 3 (430)
    expect(t["5"]).toEqual({ games: 1, scored: 10, allowed: 8, oppPi: 460 }); // the forfeit counts for opponents, not points
    expect(t["4"].oppPi).toBe(425); // 3 (430) and 2 (420); its unplayed game with 1 left out
  });

  it("each team's results, a forfeit a win for the other team", () => {
    const r = teamResults(days);
    expect(r["1"]).toEqual([
      { date: "2026-12-12", opponent: "T2", us: 40, them: 20, won: true, forfeit: false },
      { date: "2026-12-19", opponent: "T3", us: 50, them: 10, won: true, forfeit: false },
    ]);
    expect(r["5"][1]).toEqual({ date: "2026-12-19", opponent: "T6", us: null, them: null, won: false, forfeit: true }); // 5 (home) forfeited
    expect(r["6"][1]).toMatchObject({ won: true, forfeit: true });
    expect(r["4"].map((x) => x.opponent)).toEqual(["T3", "T2"]); // its unplayed game left out
  });

  it("the grades the followed teams play in", () => {
    expect(followedGroups(groups, ["6", "2", "9"]).map((g) => g.label)).toEqual(["4th Boys COMP", "4th Girls REC"]);
  });
});
