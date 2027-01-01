import type { RoleHolder } from "@vento-living/contracts";
import type { EstateRole } from "@vento-living/domain";
import {
  api,
  ButtonLink,
  ConfirmDialog,
  count,
  Field,
  Loaded,
  listNames,
  lower,
  messageOf,
  problemOf,
  StackedList,
  StackedRow,
  useGone,
} from "@vento-living/ui-web";
import { useState } from "react";
import { useChange, useHomesToCheckCount, usePaths } from "./estate.ts";
import { roleNames } from "./words.ts";

/** Leads to Homes to check and says how many there are. Only for the contact and managers. */
export function HomesToCheckLink() {
  const paths = usePaths();
  return (
    <Loaded query={useHomesToCheckCount()} failedTitle="We couldn't load homes to check">
      {(total) => (
        <StackedList label="Homes to check">
          <StackedRow to={paths.homesToCheck} title="Homes to check">
            {total === 0
              ? "None right now"
              : `${count(total, "home needs", "homes need")} checking`}
          </StackedRow>
        </StackedList>
      )}
    </Loaded>
  );
}

/** The number is saved here under another name. It catches a mistyped number. */
export function SamePersonDialog({
  typedName,
  saved,
  busy,
  onConfirm,
  onClose,
}: {
  typedName: string;
  saved: { fullName: string };
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <ConfirmDialog
      title={`This number belongs to ${saved.fullName}. Add them?`}
      look="primary"
      confirmLabel={`Add ${saved.fullName}`}
      cancelLabel="Change the details"
      busy={busy}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p>
        You typed {typedName}. If that is someone else, go back and check the phone number. Nothing
        has been saved yet.
      </p>
    </ConfirmDialog>
  );
}

/** A manager from the company counts as a manager, as they do on the server. */
export const rolesOf = (person: RoleHolder | undefined): EstateRole[] => [
  ...(person?.roles.map(({ role }) => role) ?? []),
  ...(person?.company ? (["manager"] as const) : []),
];

/**
 * Whether to offer a name correction, as far as this page can tell. Nobody can correct their own
 * name, and a manager can't correct the contact, managers or committee. The server also knows
 * who held a role before, and refuses those.
 */
export function mayCorrectName(
  mine: readonly EstateRole[],
  theirs: readonly EstateRole[],
): boolean {
  if (mine.includes("principal")) return !theirs.includes("principal");
  return (
    mine.includes("manager") &&
    !theirs.some((role) => role === "principal" || role === "manager" || role === "committee")
  );
}

/**
 * Phone numbers can't be changed, because a new number would hand over access. Pass the latest
 * `person`, so a second try after someone else's correction sends the name now on screen.
 */
export function CorrectNameDialog({
  person,
  onClose,
}: {
  person: { personId: string; fullName: string };
  onClose: (notice?: string) => void;
}) {
  const [fullName, setFullName] = useState(person.fullName);
  const [missing, setMissing] = useState(false);
  const { busy, error, send } = useChange((name: string, estateId) =>
    api.patch(
      `/estate/people/${person.personId}`,
      { fullName: name, previousName: person.fullName },
      estateId,
    ),
  );
  return (
    <ConfirmDialog
      title={`Correct the name of ${person.fullName}`}
      look="primary"
      confirmLabel="Save name"
      busy={busy}
      error={
        problemOf(error)?.code === "not_allowed"
          ? "You can't correct this name. Nobody can correct their own, and only the estate owner contact can correct someone who is or was a manager or committee member."
          : messageOf(error)
      }
      onConfirm={() => {
        const name = fullName.trim();
        setMissing(!name);
        if (name) send(name, () => onClose(`Name saved as ${name}.`));
      }}
      onClose={() => onClose()}
    >
      <Field
        label="Full name"
        hint="To change a phone number, end this person's access and add the new number."
        value={fullName}
        onValue={setFullName}
        maxLength={120}
        autoComplete="off"
        error={missing ? "Enter a name." : undefined}
      />
    </ConfirmDialog>
  );
}

/** Ends one role or all of someone's roles. Access through the company isn't a role, so it stays. */
export function EndRolesDialog({
  fullName,
  company,
  homes,
  ending,
  path,
  isGone,
  onClose,
  onGone,
}: {
  fullName: string;
  /** The company this person is also a manager for, if any. */
  company: string | undefined;
  /** The homes this person has here. Nothing if we don't know. */
  homes: RoleHolder["homes"] | undefined;
  ending: readonly { id: string; role: EstateRole }[];
  path: string;
  isGone: boolean;
  onClose: (notice?: string) => void;
  onGone: () => void;
}) {
  const { busy, error, send } = useChange((_: null, estateId) => api.delete(path, estateId));
  useGone(error, isGone, onGone);
  const names = listNames(ending.map(({ role }) => lower(roleNames[role])));
  const many = ending.length > 1;
  return (
    <ConfirmDialog
      title={many ? `End all of ${fullName}'s roles?` : `End ${fullName}'s role as ${names}?`}
      confirmLabel={many ? "End all roles" : "End role"}
      busy={busy}
      error={messageOf(error)}
      onConfirm={() =>
        send(null, () =>
          onClose(
            many ? `${fullName}'s roles have ended.` : `${fullName}'s role as ${names} has ended.`,
          ),
        )
      }
      onClose={() => onClose()}
    >
      <p>
        {many
          ? `They lose their access as ${names} straight away.`
          : "They lose this role's access straight away."}{" "}
        Their history stays.
      </p>
      <HomesKept homes={homes} />
      {company && (
        <p>
          <strong>They can still open this estate as a manager for {company}.</strong> Only the
          company can end that.
        </p>
      )}
    </ConfirmDialog>
  );
}

/** Ending a role doesn't end a home, so they can still open the estate. */
function HomesKept({ homes }: { homes: RoleHolder["homes"] | undefined }) {
  const paths = usePaths();
  const keeps = "keep their access as a resident until someone ends it.";
  if (!homes) {
    return <p>We couldn't check if they also have a home here. If they do, they {keeps}</p>;
  }
  if (homes.length === 0) return null;
  const linked = homes.slice(0, 3);
  const more = homes.length - linked.length;
  return (
    <div>
      <p>
        {more > 0 ? (
          `They also have ${count(homes.length, "home", "homes")} here.`
        ) : (
          <>
            They also have {homes.length === 1 ? "a home" : "homes"}:{" "}
            <strong>{listNames(homes.map(({ label }) => label))}</strong>.
          </>
        )}{" "}
        They {keeps}
      </p>
      <div className="actions baseline">
        {linked.map(({ id, label }) => (
          <ButtonLink key={id} look="quiet" to={paths.home(id)}>
            Open {label}
          </ButtonLink>
        ))}
        {more > 0 && <span>and {more.toLocaleString("en-NG")} more</span>}
      </div>
    </div>
  );
}
