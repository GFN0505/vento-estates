/** Roles a person can hold in an estate. See docs/roles-and-permissions.md. */
export const estateRoles = ["principal", "manager", "committee", "staff", "guard"] as const;
export type EstateRole = (typeof estateRoles)[number];

export type Permission =
  "estate.view" | "estate.edit" | "people.view" | "people.add" | "audit.view";

const grants: Record<EstateRole, readonly Permission[]> = {
  principal: ["estate.view", "people.view", "people.add", "audit.view"],
  manager: ["estate.view", "estate.edit", "people.view", "people.add", "audit.view"],
  committee: ["estate.view", "people.view", "audit.view"],
  staff: ["estate.view"],
  guard: ["estate.view"],
};

/** Nobody can give out or end "principal" in the app. Our handover process does that. */
const manageable: Record<EstateRole, readonly EstateRole[]> = {
  principal: ["manager", "committee"],
  manager: ["staff", "guard"],
  committee: [],
  staff: [],
  guard: [],
};

export function can(roles: readonly EstateRole[], permission: Permission): boolean {
  return roles.some((role) => grants[role].includes(permission));
}

export function canManageRole(roles: readonly EstateRole[], target: EstateRole): boolean {
  return roles.some((role) => manageable[role].includes(target));
}
