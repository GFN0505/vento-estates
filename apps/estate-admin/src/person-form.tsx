import type { PersonInput } from "@vento-estates/contracts";
import { Field, PhoneField } from "@vento-estates/ui-web";
import { useState } from "react";
import { problemOf } from "./api.ts";
import { FormProblem, phoneError, SamePersonDialog } from "./parts.tsx";

/** Name and phone number, with the question to ask when the number is saved under another name. */
export function usePersonForm({
  error,
  send,
}: {
  error: unknown;
  send: (person: PersonInput, name: string) => void;
}) {
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [checked, setChecked] = useState(false);
  /** The failure already answered with "Change the details". */
  const [dismissed, setDismissed] = useState<unknown>();
  const name = fullName.trim();
  const problem = problemOf(error);
  return {
    fullName,
    setFullName,
    phone,
    setPhone,
    nameError: checked && !name ? "Enter a name." : undefined,
    phoneError: checked ? phoneError(phone) : undefined,
    error,
    saved: problem?.code === "person_exists" && error !== dismissed ? problem.details : undefined,
    isQuestion: problem?.code === "person_exists",
    dismiss: () => setDismissed(error),
    addSaved: (saved: { personId: string; fullName: string }) =>
      send({ personId: saved.personId }, saved.fullName),
    submit(restIsRight: boolean) {
      setChecked(true);
      if (restIsRight && name && !phoneError(phone)) send({ fullName: name, phone }, name);
    },
  };
}

export function PersonFields({
  form,
  busy,
}: {
  form: ReturnType<typeof usePersonForm>;
  busy: boolean;
}) {
  const { saved } = form;
  return (
    <>
      <Field
        label="Full name"
        autoComplete="off"
        autoCapitalize="words"
        maxLength={120}
        value={form.fullName}
        onValue={form.setFullName}
        error={form.nameError}
      />
      <PhoneField
        label="Phone number"
        hint="They sign in with this number. Check it with them, because it can't be changed later."
        value={form.phone}
        onValue={form.setPhone}
        error={form.phoneError}
      />
      {!form.isQuestion && <FormProblem error={form.error} />}
      {saved && (
        <SamePersonDialog
          typedName={form.fullName.trim()}
          saved={saved}
          busy={busy}
          onConfirm={() => form.addSaved(saved)}
          onClose={form.dismiss}
        />
      )}
    </>
  );
}
