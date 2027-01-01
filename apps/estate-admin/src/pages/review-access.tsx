import type { ReviewedRole } from "@vento-living/contracts";
import {
  Badge,
  Button,
  ButtonLink,
  EmptyState,
  Loaded,
  Notice,
  Page,
  StackedList,
  StackedRow,
  showDate,
  showPhone,
  useDialogs,
} from "@vento-living/ui-web";
import { useAccessReview, useAppointedCompany, usePaths, usePeople } from "../estate.ts";
import { EndRolesDialog, HomesToCheckLink } from "../parts.tsx";
import { roleNames } from "../words.ts";

export function ReviewAccess() {
  const paths = usePaths();
  const query = useAccessReview();
  const company = useAppointedCompany().data;
  const holders = usePeople().data;
  const hasChosen = holders?.some((person) => person.company);
  const { dialog, banner, open, close, closeAsGone } = useDialogs<ReviewedRole>();
  const holder = holders?.find(({ id }) => id === dialog?.personId);
  return (
    <Page
      title="Review access"
      back={{ to: paths.company, label: "Management company" }}
      intro="Check everyone who has a role here, and end any that should stop. Each role stays until someone ends it."
    >
      {banner}
      {company && hasChosen === false && (
        <Notice tone="warning">
          Ask {company.name} to choose someone. Until then, nobody from the company can open the
          estate.
        </Notice>
      )}
      <Loaded query={query}>
        {({ roles }) => (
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
              {company && hasChosen && (
                <p className="quiet-text">
                  {company.name} chooses its own people, so they're under Management company.
                </p>
              )}
            </section>
            <section className="section" aria-labelledby="homes">
              <h2 id="homes">People with a home</h2>
              <p>Ending a role doesn't end a home, which still opens the estate for them.</p>
              <HomesToCheckLink />
            </section>
            <div className="actions">
              <ButtonLink look="secondary" to={paths.overview}>
                Done
              </ButtonLink>
            </div>
            {dialog && (
              <EndRolesDialog
                fullName={dialog.fullName}
                company={holder?.company?.name}
                homes={holder?.homes}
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
