import { describe, expect, it } from "vitest";
import { askedLabel } from "./asked-label";

const b = (s: number, e: number, label = "x") => ({ label, start: s * 60, end: e * 60 });

describe("askedLabel", () => {
  it("joins back-to-back times, in time order", () => {
    expect(askedLabel([b(19, 21), b(17, 19)])).toBe("5–9 PM");
    expect(askedLabel([b(9, 11), b(11, 13)])).toBe("9 AM–1 PM");
  });
  it("joins the team's and the League's times alike, and keeps times with a gap apart", () => {
    expect(askedLabel([b(9, 11), b(17, 19), b(9, 14, "9 AM–2 PM (League)")])).toBe("9 AM–2 PM, 5–7 PM");
    expect(askedLabel([b(9, 13), b(13, 16, "1–4 PM (League)")])).toBe("9 AM–4 PM");
  });
  it("shows minutes when a block isn't on the hour", () => {
    expect(askedLabel([{ label: "x", start: 9 * 60 + 30, end: 12 * 60 }])).toBe("9:30 AM–12 PM");
  });
});
