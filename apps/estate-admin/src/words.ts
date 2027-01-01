import type { HistoryEntry, HomePerson } from "@vento-estates/contracts";
import type { EstateRole, LagosDate } from "@vento-estates/domain";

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

const inLagos = { timeZone: "Africa/Lagos" } as const;
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  ...inLagos,
  day: "numeric",
  month: "short",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("en-GB", {
  ...inLagos,
  hour: "2-digit",
  minute: "2-digit",
});

export const showDate = (iso: string) => dateFormat.format(new Date(iso));
export const showTime = (iso: string) => timeFormat.format(new Date(iso));
/** Noon, so the day is the same whichever way the clock is read. */
export const showDay = (day: LagosDate) => showDate(`${day}T12:00:00Z`);

/** Nigerian numbers the way people write them: 0803 123 4567. */
export function showPhone(phone: string): string {
  const local = /^\+234(\d{3})(\d{3})(\d{4})$/.exec(phone);
  return local ? `0${local[1]} ${local[2]} ${local[3]}` : phone;
}

export const count = (number: number, one: string, many: string) =>
  `${number.toLocaleString("en-NG")} ${number === 1 ? one : many}`;

/** "Ada", "Ada and Bola", "Ada, Bola and Chidi" */
export const listNames = (names: string[]) =>
  new Intl.ListFormat("en-GB", { type: "conjunction" }).format(names);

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

export const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

const householdOf = (size: number) => count(size, "household member", "household members");
const withHousehold = (size: number | undefined) => (size ? `, with ${householdOf(size)}` : "");

/** One plain sentence for each entry. Who did it is shown beside it. */
export function describeEntry({ action, personName, homeLabel, details }: HistoryEntry): string {
  const person = personName ?? "someone";
  const home = homeLabel ?? "a home";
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
    default:
      return "Made a change";
  }
}
