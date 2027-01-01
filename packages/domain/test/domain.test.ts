import { describe, expect, test } from "vitest";
import {
  can,
  canEndRole,
  canGiveRole,
  canGiveSelf,
  canRename,
  type EstateRole,
  estateRoles,
  normalisePhone,
  tidyText,
} from "../src/index.ts";

describe("phone numbers", () => {
  test.each([
    ["08031234567", "+2348031234567"],
    ["0803 123 4567", "+2348031234567"],
    ["+234 803 123 4567", "+2348031234567"],
    ["2348031234567", "+2348031234567"],
    ["+23408031234567", "+2348031234567"],
    ["+44 7911 123456", "+447911123456"],
    ["\u202a+234 803\u2011123\u20114567\u202c", "+2348031234567"],
  ])("%s becomes %s", (input, expected) => {
    expect(normalisePhone(input)).toBe(expected);
  });

  test.each(["", "hello", "0803123456", "+2341234567890", "7911123456", "08031234567x"])(
    "%j is refused",
    (input) => expect(normalisePhone(input)).toBeNull(),
  );
});

test("names that look the same are tidied to the same text", () => {
  const same = [
    "Ọ̀na Villa".normalize("NFD"),
    "Ọ̀na Villa".normalize("NFC"),
    " Ọ̀na \u200bVil\u00adla\u2028",
  ];
  expect(new Set(same.map(tidyText)).size).toBe(1);
  for (const blank of ["\u3164", "\u034f", "\u2800", "\u115f", "\ufe0f", "\u2028", "\u200b"]) {
    expect(tidyText(blank)).toBe("");
  }
});

describe("permissions", () => {
  test("guards and staff can't see people or the audit log", () => {
    for (const role of ["guard", "staff"] as const) {
      expect(can([role], "people.view")).toBe(false);
      expect(can([role], "audit.view")).toBe(false);
      expect(can([role], "estate.edit")).toBe(false);
    }
  });

  test("only the manager changes homes, and only the contact, manager and committee see them", () => {
    const having = (
      permission: "homes.view" | "homes.edit" | "homes.phones" | "homes.check" | "people.edit",
    ) => estateRoles.filter((role) => can([role], permission));
    expect(having("homes.view")).toEqual(["principal", "manager", "committee"]);
    expect(having("homes.edit")).toEqual(["manager"]);
    expect(having("homes.phones")).toEqual(["principal", "manager"]);
    expect(having("homes.check")).toEqual(["principal", "manager"]);
    expect(having("people.edit")).toEqual(["principal", "manager"]);
  });

  test("only the owner contact appoints a company and reviews access", () => {
    expect(estateRoles.filter((role) => can([role], "company.manage"))).toEqual(["principal"]);
  });

  test("the only role someone can give themselves is manager, as the owner contact", () => {
    const pairs = estateRoles.flatMap((by) =>
      estateRoles.filter((role) => canGiveSelf([by], role)).map((role) => `${by} ${role}`),
    );
    expect(pairs).toEqual(["principal manager"]);
  });

  test("nobody renames themselves, and managers can't rename anyone who has run the estate", () => {
    const allowed = (by: EstateRole) =>
      estateRoles.filter((role) => canRename([by], { isSelf: false, everHeld: [role] }));
    expect(allowed("principal")).toEqual(estateRoles);
    expect(allowed("manager")).toEqual(["staff", "guard"]);
    expect(allowed("committee")).toEqual([]);
    expect(canRename(["manager"], { isSelf: false, everHeld: [] })).toBe(true);
    expect(canRename(["manager"], { isSelf: false, everHeld: ["guard", "committee"] })).toBe(false);
    for (const by of estateRoles) {
      expect(canRename([by], { isSelf: true, everHeld: [] })).toBe(false);
    }
  });

  test("no role gives no access", () => expect(can([], "estate.view")).toBe(false));

  test("only the owner contact manages managers and committee", () => {
    for (const target of ["manager", "committee"] as const) {
      expect(estateRoles.filter((role) => canGiveRole([role], target))).toEqual(["principal"]);
    }
  });

  test("nobody can hand out the owner contact role", () => {
    expect(canGiveRole(estateRoles, "principal")).toBe(false);
  });

  test("the owner contact can end every role but the owner contact's", () => {
    const ends = (by: "principal" | "manager" | "committee") =>
      estateRoles.filter((role) => canEndRole([by], role));
    expect(ends("principal")).toEqual(["manager", "committee", "staff", "guard"]);
    expect(ends("manager")).toEqual(["staff", "guard"]);
    expect(ends("committee")).toEqual([]);
  });
});
