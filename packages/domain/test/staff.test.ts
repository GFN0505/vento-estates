import { describe, expect, test } from "vitest";
import {
  electricityIsOn,
  nigerianStates,
  type StaffPermission,
  staffCan,
  staffRoles,
} from "../src/index.ts";

test.each<[StaffPermission, string[]]>([
  ["accounts.view", ["admin", "operations", "support", "finance"]],
  ["accounts.edit", ["admin", "operations"]],
  ["phones.block", ["admin", "operations"]],
  ["settings.edit", ["admin"]],
  ["staff.manage", ["admin"]],
])("%s belongs to %j", (permission, roles) => {
  expect(staffRoles.filter((role) => staffCan(role, permission))).toEqual(roles);
});

describe("electricity", () => {
  test.each([
    [false, false, false],
    [false, true, false],
    [true, false, false],
    [true, true, true],
  ])("master %s and estate %s gives %s", (master, estate, expected) => {
    expect(electricityIsOn(master, estate)).toBe(expected);
  });
});

test("there are 36 states and Abuja", () => {
  expect(new Set(nigerianStates).size).toBe(37);
});
