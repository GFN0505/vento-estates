import { describe, expect, test } from "vitest";
import { listNames, phoneError, showDay, showPhone, showTime } from "../src/words.ts";

describe("words", () => {
  test("a day", () => expect(showDay("2027-01-04")).toBe("4 Jan 2027"));

  test("a time is in Lagos, and says the day when it isn't today", () => {
    const at = new Date("2027-01-04T23:42:10Z");
    expect(showTime(at, new Date("2027-01-05T08:00:00Z"))).toBe("00:42");
    expect(showTime(at, new Date("2027-01-04T22:59:00Z"))).toBe("00:42 on 5 Jan 2027");
  });

  test("a phone number", () => {
    expect(showPhone("+2348010000001")).toBe("0801 000 0001");
    expect(showPhone("+447700900123")).toBe("+447700900123");
    expect(phoneError("0801 000 0001")).toBeUndefined();
    expect(phoneError("0801 000")).toContain("full phone number");
  });

  test("names", () => {
    expect(listNames(["Ada"])).toBe("Ada");
    expect(listNames(["Ada", "Bola"])).toBe("Ada and Bola");
    expect(listNames(["Ada", "Bola", "Chidi"])).toBe("Ada, Bola and Chidi");
  });
});
