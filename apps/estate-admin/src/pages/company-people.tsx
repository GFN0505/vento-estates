import type { CompanyPerson } from "@vento-living/contracts";
import {
  api,
  Badge,
  Button,
  ButtonLink,
  ConfirmDialog,
  Loaded,
  messageOf,
  Notice,
  Page,
  StackedList,
  StackedRow,
  showPhone,
  useDialogs,
  useGone,
} from "@vento-living/ui-web";
import { useCompany, useCompanyChange, useCompanyPaths, useCompanyPeople } from "../company.ts";
import { nameOrCount } from "../words.ts";

const estateNames = ({ estates }: CompanyPerson) =>
  nameOrCount(
    estates.map(({ name }) => name),
    "estates",
  );

export function CompanyPeople() {
  const { company } = useCompany();
  const paths = useCompanyPaths();
  const query = useCompanyPeople();
  const { dialog, banner, open, close, closeAsGone } = useDialogs<CompanyPerson>();
  return (
    <Page
      title="People"
      intro={`People who work for ${company.name}. They can open only the estates you choose for them.`}
      action={<ButtonLink to={paths.addPerson}>Add person</ButtonLink>}
    >
      {banner}
      <Loaded query={query}>
        {(people) => (
          <>
            {people.filter(({ isAdmin }) => isAdmin).length < 2 && (
              <Notice tone="warning" title="Add a second admin">
                If you lose your phone number, nobody else can look after {company.name} here.
              </Notice>
            )}
            <StackedList label="Company people">
              {people.map((person) => (
                <StackedRow
                  key={person.id}
                  title={person.fullName}
                  badges={person.isAdmin && <Badge>Company admin</Badge>}
                  actions={
                    <>
                      <ButtonLink look="quiet" to={paths.person(person.id)}>
                        Choose estates
                        <span className="visually-hidden"> for {person.fullName}</span>
                      </ButtonLink>
                      {!person.isSelf && (
                        <Button look="quiet" onClick={() => open(person)}>
                          Remove
                          <span className="visually-hidden"> {person.fullName}</span>
                        </Button>
                      )}
                    </>
                  }
                >
                  <span>{showPhone(person.phone)}</span>
                  <span>
                    {person.estates.length > 0
                      ? `Can open ${estateNames(person)}`
                      : "Can't open any estate yet"}
                  </span>
                  {person.isSelf && <span>This is you. Only another admin can remove you.</span>}
                </StackedRow>
              ))}
            </StackedList>
            {dialog && (
              <RemoveDialog
                person={people.find(({ id }) => id === dialog.id) ?? dialog}
                isGone={!people.some(({ id }) => id === dialog.id)}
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

function RemoveDialog({
  person,
  isGone,
  onClose,
  onGone,
}: {
  person: CompanyPerson;
  isGone: boolean;
  onClose: (notice?: string) => void;
  onGone: () => void;
}) {
  const { company } = useCompany();
  const { busy, error, send } = useCompanyChange((_: null, path, place) =>
    api.post<void>(`${path}/people/${person.id}/remove`, undefined, place),
  );
  useGone(error, isGone, onGone);
  const { fullName, isAdmin, estates } = person;
  return (
    <ConfirmDialog
      title={`Remove ${fullName} from ${company.name}?`}
      confirmLabel="Remove"
      busy={busy}
      error={messageOf(error)}
      onConfirm={() =>
        send(null, () =>
          onClose(
            `${fullName} was removed.${isAdmin ? " Check this list for anyone they added." : ""}`,
          ),
        )
      }
      onClose={() => onClose()}
    >
      <p>
        {estates.length > 0 ? (
          <>
            <strong>They lose every estate straight away</strong>: {estateNames(person)}.
          </>
        ) : (
          "They can't open any estate through this company now."
        )}{" "}
        What they did stays in each estate's history.
      </p>
      {isAdmin && (
        <p>
          <strong>{fullName} is an admin, so check who they added.</strong> Those people stay until
          you remove them.
        </p>
      )}
      <p>A home or another role they have in an estate stays. Only that estate can end it.</p>
    </ConfirmDialog>
  );
}
