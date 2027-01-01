import { useQuery } from "@tanstack/react-query";
import { brand } from "@vento-estates/config/brand";
import type { MyEstates } from "@vento-estates/contracts";
import {
  AppShell,
  api,
  EmptyState,
  Loaded,
  listNames,
  Notice,
  Page,
  SignOut,
  StackedList,
  StackedRow,
  usePassedNotice,
} from "@vento-estates/ui-web";
import { companyPathsOf, pathsOf } from "../paths.ts";
import { roleNames } from "../words.ts";

export function ChooseEstate() {
  const notice = usePassedNotice();
  const query = useQuery({
    queryKey: ["me", "estates"],
    queryFn: () => api.get<MyEstates>("/me/estates"),
  });
  return (
    <AppShell brand={brand.displayName} account={<SignOut />}>
      <Page title="Choose estate">
        {notice && <Notice tone="warning">{notice}</Notice>}
        <Loaded query={query}>
          {({ estates, companies }) => (
            <>
              {estates.length > 0 ? (
                <StackedList label="Your estates">
                  {estates.map(({ id, name, roles }) => (
                    <StackedRow key={id} to={pathsOf(id).overview} title={name}>
                      {roles.length > 0
                        ? listNames(roles.map((role) => roleNames[role]))
                        : "Resident"}
                    </StackedRow>
                  ))}
                </StackedList>
              ) : companies.length > 0 ? (
                <p className="quiet-text">
                  You can't open any estates yet. Open your company to see its estates and choose
                  who can open each one.
                </p>
              ) : (
                <EmptyState title="No estates yet">
                  Your phone number isn't linked to an estate now. Ask your estate manager to add
                  you with the number you signed in with.
                </EmptyState>
              )}
              {companies.length > 0 && (
                <section className="section" aria-labelledby="companies">
                  <h2 id="companies">
                    {companies.length === 1 ? "Your company" : "Your companies"}
                  </h2>
                  <StackedList label="Your companies">
                    {companies.map(({ id, name }) => (
                      <StackedRow key={id} to={companyPathsOf(id).estates} title={name}>
                        Company admin
                      </StackedRow>
                    ))}
                  </StackedList>
                </section>
              )}
            </>
          )}
        </Loaded>
      </Page>
    </AppShell>
  );
}
