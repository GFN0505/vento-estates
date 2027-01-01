import { useQuery } from "@tanstack/react-query";
import type { EstateAnswer } from "@vento-living/contracts";
import { can, type Permission } from "@vento-living/domain";
import {
  AppShell,
  api,
  ButtonLink,
  Loaded,
  type NavItem,
  Page,
  SignOut,
} from "@vento-living/ui-web";
import { Outlet, useLocation, useParams } from "react-router";
import { useEstate } from "../estate.ts";
import { pathsOf } from "../paths.ts";

export function EstateLayout() {
  const { estateId = "" } = useParams();
  const query = useQuery({
    queryKey: [estateId, "estate"],
    queryFn: async () => (await api.get<EstateAnswer>("/estate", estateId)).estate,
  });
  const estate = query.data;
  const paths = pathsOf(estateId);
  const { pathname } = useLocation();
  // These open from Overview and have no section of their own.
  const isUnderOverview = [paths.company, paths.reviewAccess, paths.homesToCheck].some((path) =>
    `${pathname}/`.startsWith(`${path}/`),
  );
  const sections: (NavItem & { needs: Permission })[] = [
    {
      to: paths.overview,
      label: "Overview",
      end: true,
      isOpen: isUnderOverview,
      needs: "homes.view",
    },
    { to: paths.homes, label: "Homes", needs: "homes.view" },
    { to: paths.people, label: "People", needs: "people.view" },
    { to: paths.history, label: "History", needs: "audit.view" },
  ];
  return (
    <AppShell
      context={estate?.name}
      nav={estate ? sections.filter(({ needs }) => can(estate.roles, needs)) : []}
      account={<SignOut />}
    >
      <Loaded query={query} asPage>
        {(open) => <Outlet key={open.id} context={{ ...open, id: estateId }} />}
      </Loaded>
    </AppShell>
  );
}

/** Saves a wasted form. The server still refuses anything this person can't do. */
export function Needs({ permission }: { permission: Permission }) {
  const estate = useEstate();
  if (can(estate.roles, permission)) return <Outlet context={estate} />;
  return (
    <Page
      title="You can't open this"
      intro="Your role in this estate doesn't include this page. Ask the estate manager if you need it."
    >
      <div className="actions">
        <ButtonLink look="secondary" to={pathsOf(estate.id).overview}>
          Go to {estate.name}
        </ButtonLink>
      </div>
    </Page>
  );
}
