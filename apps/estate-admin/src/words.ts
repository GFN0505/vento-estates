import type { HistoryEntry, HomePerson } from "@vento-living/contracts";
import type { EstateRole } from "@vento-living/domain";
import { count, listNames, lower, showDay, trialReasonNames } from "@vento-living/ui-web";

export const roleNames: Record<EstateRole, string> = {
  principal: "Estate owner contact",
  manager: "Estate manager",
  committee: "Committee member",
  staff: "Estate staff",
  guard: "Guard",
};

export const kindNames = {
  owner: "Owner",
  tenant: "Main tenant",
  household: "Household member",
} as const;

/** They don't live here, so ending their link ends ownership and nobody moves out. */
export const livesElsewhere = ({ kind, livesHere }: HomePerson) => kind === "owner" && !livesHere;

export function describeLink(
  { kind, livesHere, underId }: HomePerson,
  everyone: readonly HomePerson[],
): string {
  if (kind === "owner") return livesHere ? "Owner, lives here" : "Owner, lives elsewhere";
  if (kind === "tenant") return "Main tenant";
  const main = everyone.find(({ id }) => id === underId);
  return main ? `Household of ${main.fullName}` : "Household member";
}

/** Up to three names, or how many there are: "40 estates". */
export const nameOrCount = (names: string[], many: string) =>
  names.length > 3 ? `${names.length.toLocaleString("en-NG")} ${many}` : listNames(names);

const householdOf = (size: number) => count(size, "household member", "household members");
const withHousehold = (size: number | undefined) => (size ? `, with ${householdOf(size)}` : "");

/** One plain sentence for each entry. Who did it is shown beside it. */
export function describeEntry({
  action,
  personName,
  homeLabel,
  companyName,
  previousCompanyName,
  details,
}: HistoryEntry): string {
  const person = personName ?? "someone";
  const home = homeLabel ?? "a home";
  const company = companyName ?? "a management company";
  const role = details.role ? lower(roleNames[details.role]) : "a role";
  switch (action) {
    case "estate.created":
      return "Set up the estate";
    case "estate.renamed":
      return "Renamed the estate";
    case "person.added":
      return `Added ${person}`;
    case "person.renamed":
      return `Corrected the name of ${person}`;
    case "role.given":
      return `Gave ${person} a role: ${role}`;
    case "role.ended":
      return `Ended a role for ${person}: ${role}`;
    case "homes.added":
      return `Added ${count(details.count ?? 0, "home", "homes")}`;
    case "home.renamed":
      return `Renamed a home to ${home}`;
    case "home.archived":
      return `Archived ${home}`;
    case "occupancy.added":
      return `Added ${person} to ${home}${details.kind ? ` as ${lower(kindNames[details.kind])}` : ""}`;
    case "occupancy.ended":
      return details.lastDay
        ? `Set ${person}'s last day at ${home} to ${showDay(details.lastDay)}${withHousehold(details.household)}`
        : `Ended ${person}'s access to ${home}${withHousehold(details.household)}`;
    case "occupancy.end_cancelled":
      return `Cancelled ${person}'s last day at ${home}`;
    case "occupancy.lives_here_changed":
      return details.livesHere
        ? `Changed ${person} to living at ${home}`
        : `Changed ${person} to living away from ${home}${
            details.household ? `. Ended access for ${householdOf(details.household)}` : ""
          }`;
    case "company.appointed":
      return `Appointed ${company} to manage the estate`;
    case "company.replaced":
      return `Replaced ${previousCompanyName ?? "the management company"} with ${company}`;
    case "company.ended":
      return `Ended the appointment of ${company}`;
    case "company_access.given":
      return `Chose ${person} as a manager for ${company}`;
    case "company_access.ended":
      return `Ended ${person}'s access as a manager for ${company}`;
    case "trial.changed":
      return `Changed the trial's last day${details.from ? ` from ${showDay(details.from)}` : ""}${
        details.to ? ` to ${showDay(details.to)}` : ""
      }${details.reason ? `. Reason: ${lower(trialReasonNames[details.reason])}` : ""}`;
    case "electricity.changed":
      return `Turned ${details.on ? "on" : "off"} this estate's electricity switch`;
    default:
      return "Made a change";
  }
}
