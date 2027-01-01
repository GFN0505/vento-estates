import type { RoleHolder } from "@vento-living/contracts";
import { can, canEndRole } from "@vento-living/domain";
import {
  Badge,
  Button,
  ButtonLink,
  EmptyState,
  Loaded,
  Page,
  StackedList,
  StackedRow,
  showPhone,
  useDialogs,
} from "@vento-living/ui-web";
import { useEstate, usePaths, usePeople } from "../estate.ts";
import { CorrectNameDialog, EndRolesDialog, mayCorrectName, rolesOf } from "../parts.tsx";
import { roleNames } from "../words.ts";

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
                    badges={
                      <>
                        {person.roles.map(({ id, role }) => (
                          <Badge key={id}>{roleNames[role]}</Badge>
                        ))}
                        {person.company && <Badge>Manager for {person.company.name}</Badge>}
                      </>
                    }
                    actions={canEdit ? <PersonActions person={person} onOpen={open} /> : undefined}
                  >
                    <span>{showPhone(person.phone)}</span>
                    {person.company && canEdit && (
                      <span>Only {person.company.name} can end that access.</span>
                    )}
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
                fullName={dialog.person.fullName}
                company={dialog.person.company?.name}
                homes={(people.find(({ id }) => id === dialog.person.id) ?? dialog.person).homes}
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
  const forPerson = <span className="visually-hidden"> for {person.fullName}</span>;
  const single = person.roles.length === 1 && !person.company;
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
          {forPerson}
        </Button>
      ))}
      {person.roles.length > 1 && endable.length === person.roles.length && (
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
          {forPerson}
        </Button>
      )}
      {mayCorrectName(mine, rolesOf(person)) && (
        <Button look="quiet" onClick={() => onOpen({ kind: "name", person })}>
          Correct name
          {forPerson}
        </Button>
      )}
    </>
  );
}
