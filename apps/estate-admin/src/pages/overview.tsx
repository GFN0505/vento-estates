import { can, canGiveRole } from "@vento-living/domain";
import {
  ButtonLink,
  count,
  describeTrialEnd,
  EmptyState,
  Loaded,
  listNames,
  Page,
  StackedList,
  StackedRow,
} from "@vento-living/ui-web";
import { useAppointedCompany, useEstate, useHomes, usePaths, usePeople } from "../estate.ts";
import { HomesToCheckLink, rolesOf } from "../parts.tsx";
import { roleNames } from "../words.ts";

export function Overview() {
  const estate = useEstate();
  if (can(estate.roles, "homes.view")) return <EstateOverview />;
  return (
    <Page title={estate.name}>
      <EmptyState
        title="Nothing for you here yet"
        action={
          <ButtonLink look="secondary" to="/estates">
            Choose another estate
          </ButtonLink>
        }
      >
        You're linked to this estate, but there's nothing for you to do on this site yet.
      </EmptyState>
    </Page>
  );
}

function EstateOverview() {
  const { name, roles, trialEndsOn } = useEstate();
  const homes = useHomes();
  const people = usePeople();
  const canAppoint = can(roles, "company.manage");
  const company = useAppointedCompany(canAppoint);
  const paths = usePaths();
  return (
    <Page title={name} intro={`Your role: ${listNames(roles.map((role) => roleNames[role]))}`}>
      <Loaded query={homes}>
        {(all) => {
          const open = all.filter(({ archivedAt }) => !archivedAt);
          const empty = open.filter(({ owner, tenant }) => !owner && !tenant).length;
          if (open.length === 0) return <NoHomes />;
          return (
            <>
              <StackedList label="Homes">
                <StackedRow to={paths.homes} title={count(open.length, "home", "homes")}>
                  {empty === 0
                    ? "Every home has an owner or tenant"
                    : `${empty.toLocaleString("en-NG")} with no owner or tenant`}
                </StackedRow>
              </StackedList>
              {can(roles, "homes.check") && <HomesToCheckLink />}
            </>
          );
        }}
      </Loaded>
      <Loaded query={people}>
        {(all) => {
          const managed = all.some((person) => rolesOf(person).includes("manager"));
          if (!managed && canGiveRole(roles, "manager")) {
            // Whether a company is appointed decides what to say. Its own part is loading below.
            if (company.data === undefined) return null;
            if (company.data === null) {
              return (
                <EmptyState
                  title="This estate has no manager"
                  action={<ButtonLink to={paths.addRole}>Add a manager</ButtonLink>}
                >
                  A manager looks after the homes and who lives in them. You can give yourself this
                  role, or appoint a management company below.
                </EmptyState>
              );
            }
          }
          const hasChosen = all.some((person) => person.company);
          return (
            <>
              {company.data && !hasChosen && (
                <EmptyState title={`${company.data.name} hasn't chosen anyone yet`}>
                  Ask the company's admin to choose who opens this estate.
                  {!managed && " Until then, it has no manager."}
                </EmptyState>
              )}
              <StackedList label="People">
                <StackedRow to={paths.people} title={count(all.length, "person", "people")}>
                  Helping to run this estate
                </StackedRow>
              </StackedList>
            </>
          );
        }}
      </Loaded>
      {canAppoint && (
        <Loaded query={company}>
          {(current) => (
            <StackedList label="Management company and access">
              <StackedRow to={paths.company} title="Management company">
                {current ? current.name : "None appointed"}
              </StackedRow>
              <StackedRow to={paths.reviewAccess} title="Review access">
                Check who still has a role here
              </StackedRow>
            </StackedList>
          )}
        </Loaded>
      )}
      {trialEndsOn && (
        <StackedList label="Trial">
          <StackedRow title={describeTrialEnd(trialEndsOn)}>
            Nothing changes when it ends, for now.
          </StackedRow>
        </StackedList>
      )}
      <div className="actions">
        <ButtonLink look="quiet" to="/estates">
          Choose another estate
        </ButtonLink>
      </div>
    </Page>
  );
}

function NoHomes() {
  const paths = usePaths();
  const { roles } = useEstate();
  if (!can(roles, "homes.edit")) {
    return <EmptyState title="No homes yet">The estate manager adds them.</EmptyState>;
  }
  return (
    <EmptyState
      title="Start with your homes"
      action={<ButtonLink to={paths.addHomes}>Add homes</ButtonLink>}
    >
      Paste the names of your flats and houses. You can add owners and tenants afterwards.
    </EmptyState>
  );
}
