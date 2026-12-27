import { describe, expect, it } from "vitest";
import { eventLink, eventSlug, findEvent } from "./event-link";

describe("event links by name", () => {
  it("builds the year and name", () => {
    expect(eventSlug("SC March Shootout", "2027-03-13")).toBe("2027-SC-March-Shootout");
    expect(eventSlug("SC Mother's Day Shootout", "2027-05-08")).toBe("2027-SC-Mothers-Day-Shootout");
    expect(eventSlug("Winter (26/27)", "2026-12-05")).toBe("2026-Winter-26-27");
    expect(eventLink("scenic-city", { id: "5", name: "SC March Shootout", startsOn: "2027-03-13" })).toBe(
      "/register-team/scenic-city?program=2027-SC-March-Shootout",
    );
  });
  it("finds the event by number, name link, or name alone", () => {
    const list = [
      { id: "3", name: "Winter (26/27)", startsOn: "2026-12-05" },
      { id: "5", name: "SC March Shootout", startsOn: "2027-03-13" },
    ];
    expect(findEvent(list, "5")?.id).toBe("5");
    expect(findEvent(list, "2027-sc-march-shootout")?.id).toBe("5");
    expect(findEvent(list, "SC-March-Shootout")?.id).toBe("5");
    expect(findEvent(list, "2026-SC-March-Shootout")).toBeUndefined();
    expect(findEvent(list, undefined)).toBeUndefined();
  });
});
