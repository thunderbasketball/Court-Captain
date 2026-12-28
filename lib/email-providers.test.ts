import { describe, expect, it } from "vitest";
import { isYahooRun } from "./email-providers";

describe("isYahooRun", () => {
  it("knows Yahoo-run addresses, masked or not", () => {
    for (const e of ["p*******5@yahoo.com", "a@YAHOO.COM", "a@yahoo.co.uk", "a@ymail.com", "a@aol.com", "a@bellsouth.net", "a@att.net", "a@verizon.net"])
      expect(isYahooRun(e), e).toBe(true);
  });
  it("leaves everyone else alone", () => {
    for (const e of ["a@gmail.com", "a@icloud.com", "a@outlook.com", "a@notyahoo.com", "a@yahoo.com.evil.org", "", null, undefined, "nope"])
      expect(isYahooRun(e), String(e)).toBe(false);
  });
});
