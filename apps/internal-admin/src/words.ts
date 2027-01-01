import type { ActivityEntry, StaffStatus } from "@vento-estates/contracts";
import {
  type BlockReason,
  blockReasons,
  type ManagementType,
  type StaffRole,
  type TrialReason,
  trialReasons,
} from "@vento-estates/domain";
import { count, lower, showDate, showDay, showTime, trialReasonNames } from "@vento-estates/ui-web";

export const staffRoleNames: Record<StaffRole, string> = {
  admin: "Admin",
  operations: "Operations",
  support: "Support",
  finance: "Finance",
};
export const staffRoleHints: Record<StaffRole, string> = {
  admin: "Can do everything here, including settings and staff.",
  operations: "Sets up estates and companies, changes trials and electricity, and blocks numbers.",
  support: "Can see estates, companies and settings. Can't change anything.",
  finance: "Can see estates, companies and settings. Can't change anything.",
};

export const staffStatusNames: Record<StaffStatus, string> = {
  invited: "Invited",
  needs_link: "Needs a new link",
  active: "Active",
  removed: "Removed",
};

export const managementNames: Record<ManagementType, string> = {
  association: "Its own association",
  manager: "A manager",
};

export const managementHints: Record<ManagementType, string> = {
  association: "The residents' association runs it",
  manager: "A hired manager or the developer runs it",
};

export const blockReasonNames: Record<BlockReason, string> = {
  lost_phone: "The phone was lost or stolen",
  number_changed_hands: "Someone else has the number now",
  suspicious_use: "It's being used in a suspicious way",
};

export const showMoment = (iso: string) => `${showDate(iso)} at ${showTime(iso)}`;
export const days = (number: number) => count(number, "day", "days");

const isTrialReason = (reason: string): reason is TrialReason =>
  trialReasons.some((known) => known === reason);
const isBlockReason = (reason: string): reason is BlockReason =>
  blockReasons.some((known) => known === reason);

function because(reason: ActivityEntry["details"]["reason"]): string {
  if (!reason) return "";
  if (isTrialReason(reason)) return `. Reason: ${lower(trialReasonNames[reason])}`;
  return isBlockReason(reason) ? `. Reason: ${lower(blockReasonNames[reason])}` : "";
}

/** One plain sentence for each entry. Who did it is shown beside it. */
export function describeActivity({
  action,
  estate,
  company,
  member,
  details,
}: ActivityEntry): string {
  const where = estate?.name ?? "an estate";
  const person = member?.fullName ?? "a member of staff";
  const role = details.role ? lower(staffRoleNames[details.role]) : "another role";
  const onOrOff = details.on ? "on" : "off";
  switch (action) {
    case "estate.created":
      return `Set up ${where}`;
    case "trial.changed":
      return `Changed the trial's last day for ${where}${
        details.from ? ` from ${showDay(details.from)}` : ""
      }${details.to ? ` to ${showDay(details.to)}` : ""}${because(details.reason)}`;
    case "electricity.changed":
      return `Turned the electricity switch ${onOrOff} for ${where}`;
    case "person.renamed":
      return `Corrected the contact's name at ${where}`;
    case "person.rename_refused":
      return `Gave a wrong name for the contact at ${where}. Nothing was changed.`;
    case "company.created":
      return `Added the company ${company?.name ?? ""}`.trim();
    case "staff.invited":
      return `Invited ${person}. Role: ${role}`;
    case "staff.invited_by_command":
      return `Invited ${person} as an admin${
        details.lostPasskeys ? ", and cancelled every other admin's passkey" : ""
      }`;
    case "staff.link_renewed":
      return `Made a new link for ${person}`;
    case "staff.passkey_set_up":
      return "Set up their passkey";
    case "staff.role_changed":
      return `Changed the role of ${person}${
        details.previousRole ? ` from ${lower(staffRoleNames[details.previousRole])}` : ""
      } to ${role}`;
    case "staff.removed":
      return `Removed ${person}`;
    case "phone.blocked":
      return `Blocked a phone number${because(details.reason)}`;
    case "phone.unblocked":
      return "Unblocked a phone number";
    case "settings.trial_changed":
      return `Set new trials to ${days(details.days ?? 0)}${
        details.startsOn ? `, starting ${showDay(details.startsOn)}` : ""
      }`;
    case "settings.electricity_changed":
      return `Turned the electricity master switch ${onOrOff}`;
    default:
      return "Made a change";
  }
}

/** The command has nobody signed in, so the entry holds the admin it invited. */
export const whoDidIt = ({ action, staffName }: ActivityEntry) =>
  action === "staff.invited_by_command" ? "Command on our server" : staffName;
