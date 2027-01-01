import type { RoleHolder } from "@vento-living/contracts";
import { listNames, lower } from "@vento-living/ui-web";
import { usePeople } from "./estate.ts";
import { roleNames } from "./words.ts";

const isManager = ({ roles }: RoleHolder) => roles.some(({ role }) => role === "manager");
const namesOf = (people: RoleHolder[]) => listNames(people.map(({ fullName }) => fullName));

/**
 * What happens to people when a company goes. Someone it chose may also have a role of their own,
 * and keeps that. Everything is undefined until the people are loaded.
 */
export function useLeaving() {
  const people = usePeople().data;
  const chosen = people?.filter(({ company }) => company);
  return {
    loses: chosen?.filter(({ roles }) => roles.length === 0),
    keeps: chosen?.filter(({ roles }) => roles.length > 0),
    managers: people?.filter(isManager),
  };
}
type Leaving = ReturnType<typeof useLeaving>;

export function LosesAccess({ company, loses, keeps }: { company: string } & Leaving) {
  if (!loses) return <p>Everyone {company} chose, unless they have another role here.</p>;
  if (loses.length > 0) {
    return (
      <p>
        <strong>{namesOf(loses)}</strong>
      </p>
    );
  }
  return (
    <p>
      {keeps?.length
        ? `Nobody. Everyone ${company} chose has another role here.`
        : `Nobody. ${company} hasn't chosen anyone.`}
    </p>
  );
}

export function KeepsAccess({ company, keeps }: { company: string } & Leaving) {
  return (
    <>
      {keeps?.map(({ id, fullName, roles }) => (
        <p key={id}>
          {fullName} stops being a manager for {company}, but stays as{" "}
          {listNames(roles.map(({ role }) => `${articles[role]} ${lower(roleNames[role])}`))}.
        </p>
      ))}
      <p>
        Guards, staff and anyone else with their own role here stay too, even if {company} added
        them. You'll check them next.
      </p>
      <p>Anyone with a home here can still open it as a resident. Only a manager can end that.</p>
    </>
  );
}

const articles = {
  principal: "the",
  manager: "an",
  committee: "a",
  staff: "a member of",
  guard: "a",
} as const;

/** Whether anyone still manages the estate once the company is gone and not replaced. */
export function ManagerLeft({ managers }: Leaving) {
  if (!managers) return null;
  return (
    <p>
      {managers.length > 0
        ? `The estate still has a manager: ${namesOf(managers)}.`
        : "The estate will have no manager until you add one or appoint another company."}
    </p>
  );
}
