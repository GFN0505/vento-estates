import type { HistoryEntry, HomePerson, PersonToCheck } from "@vento-living/contracts";
import type { EstateRole } from "@vento-living/domain";
import { count, listNames, lower, showDate, showDay, trialReasonNames } from "@vento-living/ui-web";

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

type Linked = Pick<HomePerson, "id" | "fullName" | "kind" | "livesHere" | "underId">;

export function describeLink(
  { kind, livesHere, underId }: Linked,
  everyone: readonly Linked[],
): string {
  if (kind === "owner") return livesHere ? "Owner, lives here" : "Owner, lives elsewhere";
  if (kind === "tenant") return "Main tenant";
  const main = everyone.find(({ id }) => id === underId);
  return main ? `Household of ${main.fullName}` : "Household member";
}

/** Each owner or tenant, then the household under them. */
export function inHouseholds<Person extends Linked>(people: readonly Person[]): Person[] {
  const mains = people.filter(({ kind }) => kind !== "household");
  const placed = mains
    .sort((a, b) => a.kind.localeCompare(b.kind))
    .flatMap((main) => [main, ...people.filter(({ underId }) => underId === main.id)]);
  // Nobody is ever left out, or a home could be checked without seeing them.
  return [...placed, ...people.filter((person) => !placed.includes(person))];
}

/**
 * "added by Mary while Acme Homes managed the estate, 4 Jan 2027". The company named is the one
 * that managed the estate on that day. Never say or hint where anyone works.
 */
function whoStandsBehind(person: PersonToCheck): string | undefined {
  const { reasons, addedByResident, standsBehind } = person;
  // `whyCheck` says who added them. Until someone checks them, there is nobody else to name.
  if (addedByResident && standsBehind?.did !== "checked") return undefined;
  if (!standsBehind) return "";
  const { did, name, at, companyThen } = standsBehind;
  if (did === "added" && reasons.includes("added_themselves")) return undefined;
  const company = companyThen ? ` while ${companyThen.name} managed the estate` : "";
  return `${did === "added" ? "added" : "last checked"} by ${name}${company}, ${showDate(at)}`;
}

/** Said once for the whole home, when it is the same for everyone there. */
export function sameForEveryone(people: readonly PersonToCheck[]): string | undefined {
  const [first, ...others] = people.map(whoStandsBehind);
  if (first === undefined || others.length === 0) return undefined;
  if (others.some((line) => line !== first)) return undefined;
  return first ? `Everyone here was ${first}.` : "We don't know who added the people here.";
}

/** What to know about this person before checking them, for the contact and managers. */
export function whyCheck({ reasons, addedByResident }: PersonToCheck): string[] {
  const why: string[] = [];
  if (reasons.includes("was_manager")) why.push("Was a manager here before");
  if (reasons.includes("had_role")) why.push("Had a role here before");
  if (addedByResident) why.push("Added by the owner or tenant");
  else if (reasons.includes("added_themselves")) why.push("Added themselves");
  return why;
}

/** Who added or last checked them. Nothing for someone who is only in the same home. */
export function describeStandsBehind(person: PersonToCheck): string | undefined {
  const line = whoStandsBehind(person);
  if (person.reasons.length === 0 || line === undefined) return undefined;
  return line ? line.charAt(0).toUpperCase() + line.slice(1) : "We don't know who added them";
}

/** Why a manager can't check these homes. They may be there only because a resident added them. */
export const linkedToHomes = (homes: string[]) =>
  `You're linked to ${listNames(homes)}, so you can't check ${homes.length > 1 ? "them" : "it"}. The estate owner contact can. If you shouldn't be linked, a manager can end your link, or move out the main person.`;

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
    case "home.checked":
      return `Checked the people at ${home}`;
    case "occupancy.added":
      if (details.kind === "household") return `Added ${person} to ${home} as a household member`;
      return `Added ${person} to ${home}${details.kind ? ` as ${lower(kindNames[details.kind])}` : ""}`;
    case "occupancy.ended":
      // Without `now`, access may have lasted until the end of that day.
      return details.lastDay && !details.now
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
    case "occupancy.gate_answers_changed":
      return details.on
        ? `Allowed ${person} to answer gate requests at ${home}`
        : `Stopped ${person} from answering gate requests at ${home}`;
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
