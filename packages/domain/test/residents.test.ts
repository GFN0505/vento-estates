import { expect, test } from "vitest";
import { occupancyKinds, residentCan } from "../src/index.ts";

test("only the tenant, or an owner who lives there, manages a household", () => {
  const links = occupancyKinds.flatMap((kind) =>
    [true, false].map((livesHere) => ({ kind, livesHere })),
  );
  expect(links.filter((link) => residentCan(link, "household.manage"))).toEqual([
    { kind: "owner", livesHere: true },
    { kind: "tenant", livesHere: true },
  ]);
  expect(links.every((link) => residentCan(link, "home.view"))).toBe(true);
});
