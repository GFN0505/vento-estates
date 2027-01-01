/** Roles our own staff can hold. Kept apart from estate roles, which never reach these actions. */
export const staffRoles = ["admin", "operations", "support", "finance"] as const;
export type StaffRole = (typeof staffRoles)[number];

export type StaffPermission =
  | "accounts.view"
  /** Set up an estate, change its trial end or electricity switch, correct its contact's name. */
  | "accounts.edit"
  | "phones.block"
  /** Change the default trial length and the electricity master switch. */
  | "settings.edit"
  /** Manage platform staff and read Activity. */
  | "staff.manage";

const grants: Record<StaffRole, readonly StaffPermission[]> = {
  admin: ["accounts.view", "accounts.edit", "phones.block", "settings.edit", "staff.manage"],
  operations: ["accounts.view", "accounts.edit", "phones.block"],
  support: ["accounts.view"],
  finance: ["accounts.view"],
};

export function staffCan(role: StaffRole, permission: StaffPermission): boolean {
  return grants[role].includes(permission);
}

/** Both switches must be on: ours for everyone, and the one for the estate. */
export function electricityIsOn(master: boolean, estate: boolean): boolean {
  return master && estate;
}

/** Why an estate's trial end changed. The estate sees this in its history. */
export const trialReasons = [
  "estate_asked",
  "set_up_delayed",
  "our_mistake",
  "agreed_change",
] as const;
export type TrialReason = (typeof trialReasons)[number];

/** Why a phone number was blocked. Only our staff see this. */
export const blockReasons = ["lost_phone", "number_changed_hands", "suspicious_use"] as const;
export type BlockReason = (typeof blockReasons)[number];

/** Who manages the estate: its own association, or a manager. */
export const managementTypes = ["association", "manager"] as const;
export type ManagementType = (typeof managementTypes)[number];

/** In name order. Saved as written here, so changing one needs a migration. */
export const nigerianStates = [
  "Abia",
  "Abuja (FCT)",
  "Adamawa",
  "Akwa Ibom",
  "Anambra",
  "Bauchi",
  "Bayelsa",
  "Benue",
  "Borno",
  "Cross River",
  "Delta",
  "Ebonyi",
  "Edo",
  "Ekiti",
  "Enugu",
  "Gombe",
  "Imo",
  "Jigawa",
  "Kaduna",
  "Kano",
  "Katsina",
  "Kebbi",
  "Kogi",
  "Kwara",
  "Lagos",
  "Nasarawa",
  "Niger",
  "Ogun",
  "Ondo",
  "Osun",
  "Oyo",
  "Plateau",
  "Rivers",
  "Sokoto",
  "Taraba",
  "Yobe",
  "Zamfara",
] as const;
export type NigerianState = (typeof nigerianStates)[number];
