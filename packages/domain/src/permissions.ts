/** Roles a person can hold in an estate. See docs/roles-and-permissions.md. */
export const estateRoles = ["principal", "manager", "committee", "staff", "guard"] as const;
export type EstateRole = (typeof estateRoles)[number];

export type Permission =
  | "estate.view"
  | "estate.edit"
  | "homes.view"
  | "homes.edit"
  | "people.view"
  | "people.edit"
  | "audit.view";

const grants: Record<EstateRole, readonly Permission[]> = {
  principal: ["estate.view", "homes.view", "people.view", "people.edit", "audit.view"],
  manager: [
    "estate.view",
    "estate.edit",
    "homes.view",
    "homes.edit",
    "people.view",
    "people.edit",
    "audit.view",
  ],
  committee: ["estate.view", "homes.view", "people.view", "audit.view"],
  staff: ["estate.view"],
  guard: ["estate.view"],
};

/** Nobody can give out "principal" in the app. Our handover process does that. */
const canGive: Record<EstateRole, readonly EstateRole[]> = {
  principal: ["manager", "committee"],
  manager: ["staff", "guard"],
  committee: [],
  staff: [],
  guard: [],
};

export function can(roles: readonly EstateRole[], permission: Permission): boolean {
  return roles.some((role) => grants[role].includes(permission));
}

export function canGiveRole(roles: readonly EstateRole[], target: EstateRole): boolean {
  return roles.some((role) => canGive[role].includes(target));
}

/**
 * The owner contact may also be the manager. Nobody else can give themselves a role. Otherwise a
 * manager could keep a lesser role to fall back on after being replaced.
 */
export function canGiveSelf(roles: readonly EstateRole[], target: EstateRole): boolean {
  return target === "manager" && roles.includes("principal");
}

/** The owner contact can end anyone's role but their own, so nobody can hide behind a lesser one. */
export function canEndRole(roles: readonly EstateRole[], target: EstateRole): boolean {
  if (roles.includes("principal")) return target !== "principal";
  return canGiveRole(roles, target);
}
