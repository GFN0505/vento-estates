/** Roles a person can hold in an estate. See docs/roles-and-permissions.md. */
export const estateRoles = ["principal", "manager", "committee", "staff", "guard"] as const;
export type EstateRole = (typeof estateRoles)[number];

export type Permission =
  | "estate.view"
  | "estate.edit"
  /** See when the trial ends. */
  | "trial.view"
  | "homes.view"
  | "homes.edit"
  /** See residents' phone numbers. */
  | "homes.phones"
  /** See the homes to check, and say that one has been checked. */
  | "homes.check"
  | "people.view"
  | "people.edit"
  /** Appoint, replace or end the management company, and review who has access. */
  | "company.manage"
  | "audit.view";

const grants: Record<EstateRole, readonly Permission[]> = {
  principal: [
    "estate.view",
    "trial.view",
    "homes.view",
    "homes.phones",
    "homes.check",
    "people.view",
    "people.edit",
    "company.manage",
    "audit.view",
  ],
  manager: [
    "estate.view",
    "estate.edit",
    "trial.view",
    "homes.view",
    "homes.edit",
    "homes.phones",
    "homes.check",
    "people.view",
    "people.edit",
    "audit.view",
  ],
  committee: ["estate.view", "trial.view", "homes.view", "people.view", "audit.view"],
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

/**
 * Who may correct a name. History shows names, so nobody can change their own, and a manager
 * can't change the name of anyone who has ever run the estate. `everHeld` includes ended roles.
 */
export function canRename(
  roles: readonly EstateRole[],
  target: { isSelf: boolean; everHeld: readonly EstateRole[] },
): boolean {
  if (target.isSelf) return false;
  if (roles.includes("principal")) return true;
  const ranTheEstate = target.everHeld.some((role) => role !== "staff" && role !== "guard");
  return can(roles, "people.edit") && !ranTheEstate;
}
