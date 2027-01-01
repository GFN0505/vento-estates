import type { OccupancyKind } from "./homes.ts";

/**
 * What someone may do because of their own link to one home. Kept apart from `can`, because no role
 * gives any of this, and a home gives no role.
 */
export type ResidentPermission =
  | "home.view"
  /** See who lives there, add and remove their own household, and say who answers the gate. */
  | "household.manage";

/** `link` is their current link to that home. */
export function residentCan(
  link: { kind: OccupancyKind; livesHere: boolean },
  permission: ResidentPermission,
): boolean {
  switch (permission) {
    case "home.view":
      return true;
    case "household.manage":
      // An owner who let the home doesn't act for it.
      return link.kind !== "household" && link.livesHere;
  }
}
