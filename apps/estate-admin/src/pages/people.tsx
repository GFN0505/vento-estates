import type { RoleHolder } from "@vento-estates/contracts";
import { can, canEndRole } from "@vento-estates/domain";
import {
  Badge,
  Button,
  ButtonLink,
  ConfirmDialog,
  EmptyState,
  StackedList,
  StackedRow,
} from "@vento-estates/ui-web";
import { api, messageOf } from "../api.ts";
import { useChange, useEstate, usePaths, usePeople } from "../estate.ts";
import { CorrectNameDialog, Loaded, mayCorrectName, Page, useDialogs, useGone } from "../parts.tsx";
import { listNames, lower, roleNames, showPhone } from "../words.ts";

type Held = RoleHolder["roles"][number];
type Dialog =
  | { kind: "name"; person: RoleHolder }
  | { kind: "end"; person: RoleHolder; ending: Held[]; path: string };

export function People() {
  const { roles } = useEstate();
  const canEdit = can(roles, "people.edit");
  const paths = usePaths();
  const query = usePeople();
  const { dialog, banner, open, close, closeAsGone } = useDialogs<Dialog>();
  const add = canEdit ? <ButtonLink to={paths.addRole}>Add role</ButtonLink> : undefined;
  return (
    <Page
      title="People and roles"
      action={add}
      intro="People who help run the estate. Residents are under Homes."
    >
      {banner}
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
                    actions={canEdit ? <PersonActions person={person} onOpen={open} /> : undefined}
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
            {dialog?.kind === "end" && (
              <EndRolesDialog
                {...dialog}
                isGone={
                  !people.some(({ roles: held }) =>
                    held.some(({ id }) => dialog.ending.some((ending) => ending.id === id)),
                  )
                }
                onClose={close}
                onGone={closeAsGone}
              />
            )}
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
  isGone,
  onClose,
  onGone,
}: Extract<Dialog, { kind: "end" }> & {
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
      title={
        many
          ? `End all of ${person.fullName}'s roles?`
          : `End ${person.fullName}'s role as ${names}?`
      }
      confirmLabel={many ? "End all roles" : "End role"}
      busy={busy}
      error={messageOf(error)}
      onConfirm={() =>
        send(null, () =>
          onClose(
            many
              ? `${person.fullName}'s roles have ended.`
              : `${person.fullName}'s role as ${names} has ended.`,
          ),
        )
      }
      onClose={() => onClose()}
    >
      <p>
        {many
          ? `They lose their access as ${names} straight away.`
          : "They lose this role's access straight away."}{" "}
        Their history stays, and so does any home they live in.
      </p>
    </ConfirmDialog>
  );
}
