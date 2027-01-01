import type { RoleHolder } from "@vento-estates/contracts";
import { can, canEndRole } from "@vento-estates/domain";
import {
  Badge,
  Button,
  ButtonLink,
  ConfirmDialog,
  EmptyState,
  Notice,
  StackedList,
  StackedRow,
} from "@vento-estates/ui-web";
import { useState } from "react";
import { api, messageOf } from "../api.ts";
import { useChange, useEstate, usePaths, usePeople } from "../estate.ts";
import { CorrectNameDialog, Loaded, mayCorrectName, Page, usePassedNotice } from "../parts.tsx";
import { listNames, roleNames, showPhone } from "../words.ts";

type Held = RoleHolder["roles"][number];
type Dialog =
  | { kind: "name"; person: RoleHolder }
  | { kind: "end"; person: RoleHolder; ending: Held[]; path: string };

export function People() {
  const { roles } = useEstate();
  const canEdit = can(roles, "people.edit");
  const paths = usePaths();
  const query = usePeople();
  const passed = usePassedNotice();
  const [saved, setSaved] = useState(passed);
  const [dialog, setDialog] = useState<Dialog>();
  const close = (notice?: string) => {
    setDialog(undefined);
    if (notice) setSaved(notice);
  };
  const add = canEdit ? <ButtonLink to={paths.addRole}>Add role</ButtonLink> : undefined;
  return (
    <Page
      title="People and roles"
      action={add}
      intro="People who help run the estate. Residents are under Homes."
    >
      {saved && <Notice tone="good">{saved}</Notice>}
      <Loaded query={query}>
        {(people) => (
          <>
            {people.length === 0 ? (
              <EmptyState title="Nobody has a role yet">People you add will show here.</EmptyState>
            ) : (
              <StackedList label="People with a role">
                {people.map((person) => (
                  <StackedRow
                    key={person.id}
                    title={person.fullName}
                    badges={person.roles.map(({ id, role }) => (
                      <Badge key={id}>{roleNames[role]}</Badge>
                    ))}
                    actions={
                      canEdit ? <PersonActions person={person} onOpen={setDialog} /> : undefined
                    }
                  >
                    {showPhone(person.phone)}
                  </StackedRow>
                ))}
              </StackedList>
            )}
            {dialog?.kind === "name" && (
              <CorrectNameDialog
                person={{
                  personId: dialog.person.id,
                  fullName: (people.find(({ id }) => id === dialog.person.id) ?? dialog.person)
                    .fullName,
                }}
                onClose={close}
              />
            )}
            {dialog?.kind === "end" && <EndRolesDialog {...dialog} onClose={close} />}
          </>
        )}
      </Loaded>
    </Page>
  );
}

function PersonActions({
  person,
  onOpen,
}: {
  person: RoleHolder;
  onOpen: (dialog: Dialog) => void;
}) {
  const mine = useEstate().roles;
  const endable = person.roles.filter(({ role }) => canEndRole(mine, role));
  const single = person.roles.length === 1;
  return (
    <>
      {endable.map((held) => (
        <Button
          key={held.id}
          look="quiet"
          onClick={() =>
            onOpen({ kind: "end", person, ending: [held], path: `/estate/roles/${held.id}` })
          }
        >
          {single ? "End role" : `End role: ${roleNames[held.role]}`}
        </Button>
      ))}
      {!single && endable.length === person.roles.length && (
        <Button
          look="quiet"
          onClick={() =>
            onOpen({
              kind: "end",
              person,
              ending: endable,
              path: `/estate/people/${person.id}/roles`,
            })
          }
        >
          End all roles
        </Button>
      )}
      {mayCorrectName(
        mine,
        person.roles.map(({ role }) => role),
      ) && (
        <Button look="quiet" onClick={() => onOpen({ kind: "name", person })}>
          Correct name
        </Button>
      )}
    </>
  );
}

function EndRolesDialog({
  person,
  ending,
  path,
  onClose,
}: Extract<Dialog, { kind: "end" }> & { onClose: (notice?: string) => void }) {
  const { busy, error, send } = useChange((_: null, estateId) => api.delete(path, estateId));
  const names = listNames(ending.map(({ role }) => roleNames[role]));
  const many = ending.length > 1;
  return (
    <ConfirmDialog
      title={`End ${person.fullName}'s ${many ? "roles" : "role"}?`}
      confirmLabel={many ? "End roles" : "End role"}
      busy={busy}
      error={messageOf(error)}
      onConfirm={() =>
        send(null, () => onClose(`${person.fullName}'s ${many ? "roles have" : "role has"} ended.`))
      }
      onClose={() => onClose()}
    >
      <p>
        {names}. What {many ? "these roles let" : "this role lets"} them do stops straight away.
        Their history stays, and so does any home they live in.
      </p>
    </ConfirmDialog>
  );
}
