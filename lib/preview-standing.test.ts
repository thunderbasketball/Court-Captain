import { describe, expect, it } from "vitest";
import { highestPerOrg } from "./preview-standing";

const row = (org: string, role: string, name = org) => ({ org, name, role });

describe("highestPerOrg", () => {
  it("shows only the highest role in each organization (Owner covers Admin and Director)", () => {
    const s = highestPerOrg(
      [
        row("city", "Director", "City of Chattanooga"),
        row("city", "Owner", "City of Chattanooga"),
        row("city", "Admin", "City of Chattanooga"),
        row("thunder", "Director", "Thunder Basketball"),
        row("thunder", "Admin", "Thunder Basketball"),
        row("scenic-city", "Director", "Scenic City Basketball"),
      ],
      "scenic-city",
    );
    expect(s).toEqual([
      { slug: "scenic-city", name: "Scenic City Basketball", role: "director" },
      { slug: "city", name: "City of Chattanooga", role: "owner" },
      { slug: "thunder", name: "Thunder Basketball", role: "admin" },
    ]);
  });

  it("leaves out a Director of an organization other than the League", () => {
    expect(highestPerOrg([row("howard", "Director")], "scenic-city")).toEqual(
      [],
    );
  });

  it("ignores other roles", () => {
    expect(highestPerOrg([row("scenic-city", "Coach")], "scenic-city")).toEqual(
      [],
    );
  });
});
