import { brand } from "@vento-estates/config/brand";
import { AppShell, Loaded, SignOut } from "@vento-estates/ui-web";
import { Outlet, useParams } from "react-router";
import { useCompanyQuery } from "../company.ts";
import { companyPathsOf } from "../paths.ts";

/** For a company's admins. Their own people open estates from Choose estate, like anyone else. */
export function CompanyLayout() {
  const { companyId = "" } = useParams();
  const query = useCompanyQuery(companyId);
  const paths = companyPathsOf(companyId);
  return (
    <AppShell
      brand={brand.displayName}
      context={query.data?.company.name}
      nav={
        query.data
          ? [
              { to: paths.estates, label: "Estates", end: true },
              { to: paths.people, label: "People" },
            ]
          : []
      }
      account={<SignOut />}
    >
      <Loaded query={query} asPage>
        {({ company, estates }) => (
          <Outlet key={company.id} context={{ company: { ...company, id: companyId }, estates }} />
        )}
      </Loaded>
    </AppShell>
  );
}
