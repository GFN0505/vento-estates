import { expect, test } from "vitest";
import { endOfLagosDay, lagosDate } from "../src/index.ts";

test("a Lagos day starts an hour before the UTC day", () => {
  expect(lagosDate(new Date("2027-01-31T22:59:59.999Z"))).toBe("2027-01-31");
  expect(lagosDate(new Date("2027-01-31T23:00:00Z"))).toBe("2027-02-01");
});

test.each([
  ["2027-01-31", "2027-01-31T23:00:00.000Z"],
  ["2027-12-31", "2027-12-31T23:00:00.000Z"],
  ["2028-02-28", "2028-02-28T23:00:00.000Z"],
])("%s lasts until %s", (date, end) => {
  expect(endOfLagosDay(date).toISOString()).toBe(end);
  expect(lagosDate(new Date(endOfLagosDay(date).getTime() - 1))).toBe(date);
});
