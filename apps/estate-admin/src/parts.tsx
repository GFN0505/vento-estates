import type { EstateRole } from "@vento-estates/domain";
import { api, ConfirmDialog, Field, messageOf, problemOf } from "@vento-estates/ui-web";
import { useState } from "react";
import { useChange } from "./estate.ts";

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
