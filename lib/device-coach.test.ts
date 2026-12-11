import { describe, expect, it } from "vitest";
import { readDevice, signDevice } from "./device-coach";

describe("device coach cookie", () => {
  it("reads back only a value it signed with the same key", () => {
    const v = signDevice("4889990", "k1");
    expect(readDevice(v, "k1")).toBe("4889990");
    expect(readDevice(v, "k2")).toBeNull(); // another key
    expect(readDevice(v.replace("4889990", "4889991"), "k1")).toBeNull(); // someone else's id with this signature
    expect(readDevice("4889990", "k1")).toBeNull(); // no signature
    expect(readDevice("4889990.abc", "k1")).toBeNull();
    expect(readDevice(undefined, "k1")).toBeNull();
    expect(readDevice("", "k1")).toBeNull();
  });
});
