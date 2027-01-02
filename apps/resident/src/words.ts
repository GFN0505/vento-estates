import type { MyHome, MyHomes } from "@vento-living/contracts";
import { showDay } from "@vento-living/ui-mobile";

export const kindNames = {
  owner: "Owner",
  tenant: "Main tenant",
  household: "Household member",
} as const;

type Link = Pick<MyHomes["homes"][number], "kind" | "livesHere">;
export const describeLink = ({ kind, livesHere }: Link) =>
  kind === "owner" && !livesHere ? "Owner, lives elsewhere" : kindNames[kind];

export const lastDayLine = (day: string) => `Last day ${showDay(day)}`;

/** Under "My home" on the home screen. */
export function describeHousehold({ canManage, me, people }: MyHome): string {
  if (!canManage) return me.livesHere ? "You're a household member" : "You don't live here";
  if (people.length === 0) return "Only you live here";
  return `You and ${people.length} ${people.length === 1 ? "other person" : "others"}`;
}
