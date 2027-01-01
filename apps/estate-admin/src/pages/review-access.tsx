import type { ReviewedRole } from "@vento-estates/contracts";
import {
  Badge,
  Button,
  EmptyState,
  Loaded,
  Page,
  StackedList,
  StackedRow,
  showDate,
  showDay,
  showPhone,
  useDialogs,
} from "@vento-estates/ui-web";
import { Link } from "react-router";
import { useAccessReview, useAppointedCompany, usePaths, usePeople } from "../estate.ts";
import { EndRolesDialog } from "../parts.tsx";
import { kindNames, roleNames } from "../words.ts";

export function ReviewAccess() {
  const paths = usePaths();
  const query = useAccessReview();
  const company = useAppointedCompany().data;
  const holders = usePeople().data;
  const { dialog, banner, open, close, closeAsGone } = useDialogs<ReviewedRole>();
  return (
    <Page
      title="Review access"
      back={{ to: paths.company, label: "Management company" }}
      intro="Check everyone who has a role here, and end any that should stop. Each role stays until someone ends it."
    >
      {banner}
      <Loaded query={query}>
        {({ roles, homes }) => (
          <>
            <section className="section" aria-labelledby="roles">
              <h2 id="roles">People with a role</h2>
              {roles.length > 0 ? (
                <StackedList label="People with a role">
                  {roles.map((held) => (
                    <StackedRow
                      key={held.id}
                      title={held.fullName}
                      badges={<Badge>{roleNames[held.role]}</Badge>}
                      actions={
                        <Button look="quiet" onClick={() => open(held)}>
                          End role
                          <span className="visually-hidden">
                            {" "}
                            for {held.fullName}: {roleNames[held.role]}
                          </span>
                        </Button>
                      }
                    >
                      <span>{showPhone(held.phone)}</span>
                      <span>
                        Since {showDate(held.since)}
                        {held.givenUnder && `, when ${held.givenUnder.name} managed the estate`}
                      </span>
                    </StackedRow>
                  ))}
                </StackedList>
              ) : (
                <EmptyState title="Nobody else has a role">
                  Managers, committee members, staff and guards will show here.
                </EmptyState>
              )}
              {company && (
                <p className="quiet-text">
                  {company.name} chooses its own people, so they're under Management company.
                </p>
              )}
            </section>
            {homes.length > 0 && (
              <section className="section" aria-labelledby="homes">
                <h2 id="homes">Former company people with a home</h2>
                <p>
                  A company chose them to manage this estate before. Their home still lets them open
                  it as a resident. Ask your manager to check that each one really lives here or
                  owns the home.
                </p>
                <StackedList label="Former company people with a home">
                  {homes.map((home) => (
                    <StackedRow
                      key={home.id}
                      title={home.fullName}
                      badges={
                        home.lastDay && (
                          <Badge tone="warning">Last day {showDay(home.lastDay)}</Badge>
                        )
                      }
                    >
                      <span>
                        {kindNames[home.kind]} at{" "}
                        <Link to={paths.home(home.homeId)}>{home.homeLabel}</Link>
                      </span>
                      <span>{showPhone(home.phone)}</span>
                      <span>Was a manager for {home.company.name}</span>
                    </StackedRow>
                  ))}
                </StackedList>
              </section>
            )}
            {dialog && (
              <EndRolesDialog
                fullName={dialog.fullName}
                company={holders?.find(({ id }) => id === dialog.personId)?.company?.name}
                ending={[dialog]}
                path={`/estate/roles/${dialog.id}`}
                isGone={!roles.some(({ id }) => id === dialog.id)}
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
