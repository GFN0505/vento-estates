import { useQuery } from "@tanstack/react-query";
import { brand } from "@vento-estates/config/brand";
import type { MyEstates } from "@vento-estates/contracts";
import { AppShell, EmptyState, Notice, StackedList, StackedRow } from "@vento-estates/ui-web";
import { api } from "../api.ts";
import { Loaded, Page, usePassedNotice } from "../parts.tsx";
import { pathsOf } from "../paths.ts";
import { SignOut } from "../sign-out.tsx";
import { listNames, roleNames } from "../words.ts";

export function ChooseEstate() {
  const notice = usePassedNotice();
  const query = useQuery({
    queryKey: ["me", "estates"],
    queryFn: async () => (await api.get<MyEstates>("/me/estates")).estates,
  });
  return (
    <AppShell brand={brand.displayName} account={<SignOut />}>
      <Page title="Choose estate">
        {notice && <Notice tone="warning">{notice}</Notice>}
        <Loaded query={query}>
          {(estates) =>
            estates.length === 0 ? (
              <EmptyState title="No estates yet">
                Your phone number isn't linked to an estate now. Ask your estate manager to add you
                with the number you signed in with.
              </EmptyState>
            ) : (
              <StackedList label="Your estates">
                {estates.map(({ id, name, roles }) => (
                  <StackedRow key={id} to={pathsOf(id).overview} title={name}>
                    {roles.length > 0
                      ? listNames(roles.map((role) => roleNames[role]))
                      : "Resident"}
                  </StackedRow>
                ))}
              </StackedList>
            )
          }
        </Loaded>
      </Page>
    </AppShell>
  );
}
