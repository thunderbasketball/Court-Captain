import { describe, expect, it } from "vitest";
import { confirmAllText, confirmText, loginLink } from "./confirm-text";

describe("confirmText", () => {
  const games = [
    { date: "2026-12-12", starts: "09:00", home: true, opponent: "Hawks", gym: "Action Church", court: "Court 1" },
    { date: "2026-12-12", starts: "13:30", home: false, opponent: "Lions", gym: null, court: null },
  ];
  it("has the team's games and the link to log in", () => {
    expect(confirmText({ team: "Magic", confirmed: false, games, link: loginLink("thunder") })).toBe(
      "Magic: please confirm your games this week:\nSat, Dec 12, 9:00 AM vs Hawks at Action Church, Court 1\nSat, Dec 12, 1:30 PM @ Lions\n\nTo confirm, log in and tap the green ✓: https://court-captain.com/login/thunder",
    );
  });
  it("doesn't ask a team that confirmed", () => {
    expect(confirmText({ team: "Magic", confirmed: true, games: games.slice(0, 1), link: "L" })).toBe(
      "Magic: your game this week:\nSat, Dec 12, 9:00 AM vs Hawks at Action Church, Court 1\n\nSee your schedule and directions: L",
    );
  });
  it("to every team: their organization's link, or the site's when they differ", () => {
    expect(confirmAllText(["a", "a"])).toMatch(/: a$/);
    expect(confirmAllText(["a", "b"])).toMatch(/: https:\/\/court-captain\.com\/login$/);
  });
});
