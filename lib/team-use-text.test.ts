import { describe, expect, it } from "vitest";
import { teamText } from "./team-use-text";

describe("the text to a team not using the app", () => {
  const base = { team: "5B Thunder Lee", first: "Ann", org: "thunder", site: "https://court-captain.com" };
  it("names the team and its League; says the schedule is live with the next game, or when it goes live; the login link", () => {
    expect(teamText({ ...base, program: "Winter (26/27)", next: "2026-12-05", live: true })).toBe(
      "Hi Coach Ann! 5B Thunder Lee is set for Winter (26/27). Your schedule is LIVE: your next game is Sat, Dec 5. See your games, times and gyms (with directions) there. Coaches: log in with your cell to manage your team (roster, staff, schedule requests): https://court-captain.com/login/thunder Share the same link with your parents so they can see the public schedule (no login needed).",
    );
    expect(teamText({ ...base, program: "Winter (26/27)", next: "2026-12-12", live: false })).toContain("The schedule goes live before Sat, Dec 12");
    expect(teamText({ ...base, first: null, program: null, next: null, live: false })).toBe(
      "Hi Coach! 5B Thunder Lee is set up in CourtCaptain. Coaches: log in with your cell to manage your team (roster, staff, schedule requests): https://court-captain.com/login/thunder Share the same link with your parents so they can see the public schedule (no login needed).",
    );
  });
});
