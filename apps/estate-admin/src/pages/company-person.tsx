import type {
  CompanyPerson,
  CompanyPersonAnswer,
  GiveCompanyAccessBody,
} from "@vento-living/contracts";
import {
  api,
  Badge,
  Button,
  ButtonLink,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  FormProblem,
  Loaded,
  messageOf,
  Page,
  problemOf,
  StackedList,
  StackedRow,
  showPhone,
  useDialogs,
  useGone,
} from "@vento-living/ui-web";
import { useState } from "react";
import { useParams } from "react-router";
import { useCompany, useCompanyChange, useCompanyPaths, useCompanyPeople } from "../company.ts";

export function CompanyPersonPage() {
  const { memberId } = useParams();
  const paths = useCompanyPaths();
  const query = useCompanyPeople();
  const person = query.data?.find(({ id }) => id === memberId);
  return (
    <Page
      title={person ? `Estates for ${person.fullName}` : "Choose estates"}
      back={{ to: paths.people, label: "People" }}
      intro={person && showPhone(person.phone)}
    >
      <Loaded query={query}>
        {() =>
          person ? (
            <PersonEstates person={person} />
          ) : (
            <ErrorState
              title="This person isn't in your company now"
              message="Another admin may have removed them. Go back to see the latest list."
            />
          )
        }
      </Loaded>
    </Page>
  );
}

type Access = CompanyPerson["estates"][number];

function PersonEstates({ person }: { person: CompanyPerson }) {
  const { company, estates } = useCompany();
  const paths = useCompanyPaths();
  const { dialog, banner, open, close, closeAsGone, clear, say } = useDialogs<Access>();
  const [giving, setGiving] = useState<string>();
  const give = useCompanyChange((body: GiveCompanyAccessBody, path, place) =>
    api.post<CompanyPersonAnswer>(`${path}/people/${person.id}/estates`, body, place),
  );
  const { fullName, isSelf } = person;
  const isMissing = problemOf(give.error)?.code === "not_found";
  return (
    <>
      {banner}
      <FormProblem
        error={give.error}
        message={
          isMissing
            ? `Nothing was saved. That estate no longer uses ${company.name}, or ${fullName} was removed.`
            : undefined
        }
      />
      {estates.length === 0 ? (
        <EmptyState
          title="No estates yet"
          action={
            <ButtonLink look="secondary" to={paths.estates}>
              See your company code
            </ButtonLink>
          }
        >
          Once an estate appoints {company.name}, you can choose who opens it.
        </EmptyState>
      ) : (
        <>
          <p>
            {isSelf ? "You act" : `${fullName} acts`} as the estate manager in each estate you
            choose. That estate sees {isSelf ? "your" : "their"} name and {company.name}.
          </p>
          <StackedList label={`Estates for ${fullName}`}>
            {estates.map(({ id, name }) => {
              const access = person.estates.find(({ estateId }) => estateId === id);
              return (
                <StackedRow
                  key={id}
                  title={name}
                  badges={access && <Badge tone="good">Can open</Badge>}
                  actions={
                    access ? (
                      <Button
                        look="quiet"
                        onClick={() => {
                          give.reset();
                          open(access);
                        }}
                      >
                        End access
                        <span className="visually-hidden"> to {name}</span>
                      </Button>
                    ) : (
                      <Button
                        look="secondary"
                        busy={give.busy && giving === id}
                        onClick={() => {
                          if (give.busy) return;
                          clear();
                          setGiving(id);
                          give.send({ estateId: id }, () =>
                            say(`${isSelf ? "You" : fullName} can now open ${name}.`),
                          );
                        }}
                      >
                        Give access
                        <span className="visually-hidden"> to {name}</span>
                      </Button>
                    )
                  }
                />
              );
            })}
          </StackedList>
          <div className="actions">
            <ButtonLink look="secondary" to={paths.people}>
              Done
            </ButtonLink>
          </div>
        </>
      )}
      {dialog && (
        <EndAccessDialog
          person={person}
          access={dialog}
          isGone={!person.estates.some(({ accessId }) => accessId === dialog.accessId)}
          onClose={close}
          onGone={closeAsGone}
        />
      )}
    </>
  );
}

function EndAccessDialog({
  person: { fullName, isSelf },
  access,
  isGone,
  onClose,
  onGone,
}: {
  person: CompanyPerson;
  access: Access;
  isGone: boolean;
  onClose: (notice?: string) => void;
  onGone: () => void;
}) {
  const { busy, error, send } = useCompanyChange((_: null, path, place) =>
    api.delete(`${path}/access/${access.accessId}`, place),
  );
  useGone(error, isGone, onGone);
  return (
    <ConfirmDialog
      title={`End ${isSelf ? "your" : `${fullName}'s`} access to ${access.name}?`}
      confirmLabel="End access"
      busy={busy}
      error={messageOf(error)}
      onConfirm={() =>
        send(null, () =>
          onClose(`${isSelf ? "You" : fullName} can't open ${access.name} as a manager any more.`),
        )
      }
      onClose={() => onClose()}
    >
      <p>
        {isSelf ? "You lose" : "They lose"} it straight away. You can give it again later. Any home
        or other role {isSelf ? "you have" : "they have"} there stays.
      </p>
    </ConfirmDialog>
  );
}
