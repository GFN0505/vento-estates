import type { CompanyPerson } from "@vento-living/contracts";
import { showCompanyCode } from "@vento-living/domain";
import {
  Badge,
  ButtonLink,
  EmptyState,
  Loaded,
  Page,
  StackedList,
  StackedRow,
  showDate,
} from "@vento-living/ui-web";
import { useCompany, useCompanyPaths, useCompanyPeople } from "../company.ts";
import { pathsOf } from "../paths.ts";
import { nameOrCount } from "../words.ts";

export function CompanyHome() {
  const { company, estates } = useCompany();
  const paths = useCompanyPaths();
  const people = useCompanyPeople();
  return (
    <Page title="Estates" intro={`Estates that have appointed ${company.name}.`}>
      <section className="section" aria-labelledby="code">
        <h2 id="code">Your company code</h2>
        <p className="big-number">{showCompanyCode(company.code)}</p>
        <p>
          Give this to an estate's owner contact yourself, so they know it's really yours. It lets
          them appoint you. It doesn't let anyone see your people or other estates.
        </p>
      </section>
      <section className="section" aria-labelledby="appointed">
        <h2 id="appointed">Estates you manage</h2>
        {estates.length === 0 ? (
          <EmptyState title="No estates yet">
            An estate shows here once its owner contact appoints you with your code.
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
                          Can be opened by{" "}
                          {nameOrCount(
                            chosen.map(({ fullName }) => fullName),
                            "people",
                          )}
                        </span>
                      )}
                    </StackedRow>
                  );
                })}
              </StackedList>
            )}
          </Loaded>
        )}
      </section>
      {estates.length > 0 && (
        <div className="actions">
          <ButtonLink to={paths.people}>Choose people for these estates</ButtonLink>
        </div>
      )}
      <div className="actions">
        <ButtonLink look="quiet" to="/estates">
          Choose another estate
        </ButtonLink>
      </div>
    </Page>
  );
}

const canOpen = (person: CompanyPerson, estateId: string) =>
  person.estates.some((estate) => estate.estateId === estateId);
