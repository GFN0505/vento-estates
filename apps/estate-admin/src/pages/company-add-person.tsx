import type { AddCompanyPersonBody, CompanyPersonAnswer } from "@vento-estates/contracts";
import {
  api,
  Button,
  ButtonLink,
  Field,
  Form,
  FormProblem,
  Page,
  PhoneField,
  phoneError,
  problemOf,
  RadioGroup,
} from "@vento-estates/ui-web";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useCompany, useCompanyChange, useCompanyPaths } from "../company.ts";

export function AddCompanyPerson() {
  const { company, estates } = useCompany();
  const paths = useCompanyPaths();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [kind, setKind] = useState<"person" | "admin">();
  const [checked, setChecked] = useState(false);
  const { busy, error, maybeSaved, send } = useCompanyChange(
    (body: AddCompanyPersonBody, path, place) =>
      api.post<CompanyPersonAnswer>(`${path}/people`, body, place),
  );
  const name = fullName.trim();
  const problem = problemOf(error);
  const isTaken = problem?.code === "already_in_company";
  return (
    <Page
      title="Add person"
      back={{ to: paths.people, label: "Company people" }}
      intro="We don't text people when you add them, so let them know yourself."
    >
      <Form
        onSubmit={() => {
          setChecked(true);
          if (!name || phoneError(phone) || !kind) return;
          send({ fullName: name, phone, isAdmin: kind === "admin" }, ({ person }) =>
            estates.length > 0
              ? navigate(paths.person(person.id), {
                  state: { notice: `${name} was added. Now choose the estates they can open.` },
                })
              : navigate(paths.people, { state: { notice: `${name} was added.` } }),
          );
        }}
      >
        <Field
          label="Full name"
          hint="The estates you choose for them see this name."
          autoComplete="off"
          autoCapitalize="words"
          maxLength={120}
          value={fullName}
          onValue={setFullName}
          error={checked && !name ? "Enter a name." : undefined}
        />
        <PhoneField
          label="Phone number"
          hint="They sign in with this number. Check it with them, because it can't be changed later."
          value={phone}
          onValue={setPhone}
          error={checked ? phoneError(phone) : undefined}
        />
        <RadioGroup
          legend="What can they do?"
          hint="Have at least two admins, in case one loses their phone number."
          options={[
            {
              value: "person",
              label: "Manage the estates you choose",
              hint: "They can't see or change your company's people.",
            },
            {
              value: "admin",
              label: "Company admin",
              hint: "Can also add and remove people, including other admins, and choose who opens each estate.",
            },
          ]}
          value={kind}
          onValue={setKind}
          error={checked && !kind ? "Choose what they can do." : undefined}
        />
        <FormProblem
          error={error}
          message={
            isTaken && maybeSaved
              ? `Your first try worked, or someone in ${company.name} already had this number. Check Company people.`
              : undefined
          }
        />
        <div className="actions">
          <Button type="submit" busy={busy}>
            Add person
          </Button>
          <ButtonLink look="secondary" to={paths.people}>
            Cancel
          </ButtonLink>
        </div>
      </Form>
    </Page>
  );
}
