import { describe, expect, test } from "vitest";
import { isolate, listNames, phoneError, showDay, showPhone, showTime } from "../src/words.ts";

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
    // Shows as 0801 432 5678, but would be sent as 0801 234 5678.
    expect(phoneError("0801\u202e234\u202c5678")).toContain("hidden characters");
    // Some contact apps put these round a number. They can't change how it reads.
    expect(phoneError("\u202a0801 000 0001\u202c")).toBeUndefined();
  });

  test("names", () => {
    expect(listNames(["Ada"])).toBe("Ada");
    expect(listNames(["Ada", "Bola"])).toBe("Ada and Bola");
    expect(listNames(["Ada", "Bola", "Chidi"])).toBe("Ada, Bola and Chidi");
  });

  test("a name from the right keeps its place in a sentence, and others stay as they are", () => {
    for (const name of ["فاطمة", "דנה", "𞤀𞤣𞤤𞤢𞤥"]) expect(isolate(name)).toBe(`\u2068${name}\u2069`);
    for (const name of ["Ṣadé Ọláyínká", "Ada", "李"]) expect(isolate(name)).toBe(name);
    expect(listNames(["Ada", "فاطمة"])).toBe("Ada and \u2068فاطمة\u2069");
  });
});
