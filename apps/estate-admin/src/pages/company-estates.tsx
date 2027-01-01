import type { CompanyPerson } from "@vento-estates/contracts";
import { showCompanyCode } from "@vento-estates/domain";
import {
  Badge,
  ButtonLink,
  EmptyState,
  Loaded,
  listNames,
  Page,
  StackedList,
  StackedRow,
  showDate,
} from "@vento-estates/ui-web";
import { useCompany, useCompanyPaths, useCompanyPeople } from "../company.ts";
import { pathsOf } from "../paths.ts";

export function CompanyHome() {
  const { company, estates } = useCompany();
  const paths = useCompanyPaths();
  const people = useCompanyPeople();
  return (
    <Page title="Company estates" intro={`Estates that have appointed ${company.name}.`}>
      {estates.length === 0 ? (
        <EmptyState title="No estates yet">
          An estate shows here once its owner contact appoints you with the code below.
        </EmptyState>
      ) : (
        <Loaded query={people}>
          {(all) => (
            <StackedList label="Company estates">
              {estates.map(({ id, name, since }) => {
                const chosen = all.filter((person) => canOpen(person, id));
                return (
                  <StackedRow
                    key={id}
                    title={name}
                    badges={chosen.length === 0 && <Badge tone="warning">Nobody chosen</Badge>}
                    actions={
                      chosen.some(({ isSelf }) => isSelf) ? (
                        <ButtonLink look="quiet" to={pathsOf(id).overview}>
                          Open estate
                          <span className="visually-hidden"> {name}</span>
                        </ButtonLink>
                      ) : undefined
                    }
                  >
                    <span>Since {showDate(since)}</span>
                    {chosen.length > 0 && (
                      <span>
                        Can be opened by {listNames(chosen.map(({ fullName }) => fullName))}
                      </span>
                    )}
                  </StackedRow>
                );
              })}
            </StackedList>
          )}
        </Loaded>
      )}
      {estates.length > 0 && (
        <div className="actions">
          <ButtonLink to={paths.people}>Choose who opens them</ButtonLink>
        </div>
      )}
      <section className="section" aria-labelledby="code">
        <h2 id="code">Your company code</h2>
        <p className="big-number">{showCompanyCode(company.code)}</p>
        <p>
          Give this to an estate's owner contact yourself, so they know it's really yours. It lets
          them appoint you. It doesn't let anyone see your people or other estates.
        </p>
      </section>
      <div className="actions">
        <ButtonLink look="quiet" to="/estates">
          Go to Choose estate
        </ButtonLink>
      </div>
    </Page>
  );
}

const canOpen = (person: CompanyPerson, estateId: string) =>
  person.estates.some((estate) => estate.estateId === estateId);
