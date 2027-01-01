import type { AddRoleBody, PersonInput, RoleGiven } from "@vento-estates/contracts";
import { canGiveRole, type EstateRole, estateRoles } from "@vento-estates/domain";
import { Button, ButtonLink, RadioGroup } from "@vento-estates/ui-web";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../api.ts";
import { useChange, useEstate, usePaths } from "../estate.ts";
import { Page } from "../parts.tsx";
import { PersonFields, usePersonForm } from "../person-form.tsx";
import { roleNames } from "../words.ts";

const roleHints: Partial<Record<EstateRole, string>> = {
  manager: "Runs the estate: homes, residents, staff and guards.",
  committee: "Can see homes, people and history. Can't change anything.",
  staff: "Works for the manager. There's nothing for them on this site yet.",
  guard: "Works at the gate. There's nothing for them on this site yet.",
};

export function AddRole() {
  const { roles } = useEstate();
  const navigate = useNavigate();
  const paths = usePaths();
  const [role, setRole] = useState<EstateRole>();
  const [checked, setChecked] = useState(false);
  const { busy, error, send } = useChange((body: AddRoleBody, estateId) =>
    api.post<RoleGiven>("/estate/roles", body, estateId),
  );
  const form = usePersonForm({
    error,
    send: (person: PersonInput, name) => {
      if (!role) return;
      send({ role, person }, () =>
        navigate(paths.people, {
          state: { notice: `${name} now has the role: ${roleNames[role]}.` },
        }),
      );
    },
  });
  return (
    <Page
      title="Add role"
      back={{ to: paths.people, label: "People and roles" }}
      intro={
        roles.includes("principal")
          ? "We don't text people when you add them, so let them know yourself. To be the manager as well, enter your own details."
          : "We don't text people when you add them, so let them know yourself."
      }
    >
      <form
        className="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setChecked(true);
          form.submit(role !== undefined);
        }}
      >
        <RadioGroup
          legend="Role"
          options={estateRoles
            .filter((target) => canGiveRole(roles, target))
            .map((value) => ({ value, label: roleNames[value], hint: roleHints[value] }))}
          value={role}
          onValue={setRole}
          error={checked && !role ? "Choose a role." : undefined}
        />
        <PersonFields form={form} busy={busy} />
        <div className="actions">
          <Button type="submit" busy={busy}>
            Add role
          </Button>
          <ButtonLink look="secondary" to={paths.people}>
            Cancel
          </ButtonLink>
        </div>
      </form>
    </Page>
  );
}
