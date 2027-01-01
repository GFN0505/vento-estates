import { describe, expect, test } from "vitest";
import {
  companyCodeAlphabet,
  companyCodeLength,
  normaliseCompanyCode,
  showCompanyCode,
} from "../src/index.ts";

describe("company codes", () => {
  test("use 32 different characters, without the ones that are easy to confuse", () => {
    expect(new Set(companyCodeAlphabet).size).toBe(32);
    expect(companyCodeAlphabet).toHaveLength(32);
    expect(companyCodeAlphabet).not.toMatch(/[01IO]/);
  });

  test.each([
    "ABCD2345",
    "abcd2345",
    "ABCD-2345",
    " abcd 2345 ",
    "AB-CD 23-45",
    "ABCD\u20132345",
    "\u202aABCD\u20112345\u202c",
  ])("%j is read as ABCD2345", (input) => expect(normaliseCompanyCode(input)).toBe("ABCD2345"));

  test.each([
    "",
    "ABCD234",
    "ABCD23456",
    "ABCD-234O",
    "ABCD-2341",
    "ABCD_2345",
    "ABCD-234Ọ",
    "ABCD2345\nABCD2345",
  ])("%j is refused", (input) => expect(normaliseCompanyCode(input)).toBeNull());

  test("every character is accepted, and a shown code can be typed back", () => {
    for (let start = 0; start < companyCodeAlphabet.length; start += companyCodeLength) {
      const code = companyCodeAlphabet.slice(start, start + companyCodeLength);
      expect(showCompanyCode(code)).toMatch(/^.{4}-.{4}$/);
      expect(normaliseCompanyCode(showCompanyCode(code))).toBe(code);
    }
  });
});
