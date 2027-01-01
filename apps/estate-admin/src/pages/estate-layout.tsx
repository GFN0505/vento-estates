import { useQuery } from "@tanstack/react-query";
import { brand } from "@vento-estates/config/brand";
import type { EstateAnswer } from "@vento-estates/contracts";
import { can, type Permission } from "@vento-estates/domain";
import { AppShell, ErrorState, type NavItem } from "@vento-estates/ui-web";
import { Outlet, useParams } from "react-router";
import { api } from "../api.ts";
import { useEstate } from "../estate.ts";
import { Loaded } from "../parts.tsx";
import { pathsOf } from "../paths.ts";
import { SignOut } from "../sign-out.tsx";

export function EstateLayout() {
  const { estateId = "" } = useParams();
  const query = useQuery({
    queryKey: [estateId, "estate"],
    queryFn: async () => (await api.get<EstateAnswer>("/estate", estateId)).estate,
  });
  const estate = query.data;
  const paths = pathsOf(estateId);
  const sections: (NavItem & { needs: Permission })[] = [
    { to: paths.overview, label: "Overview", end: true, needs: "homes.view" },
    { to: paths.homes, label: "Homes", needs: "homes.view" },
    { to: paths.people, label: "People", needs: "people.view" },
    { to: paths.history, label: "History", needs: "audit.view" },
  ];
  return (
    <AppShell
      brand={brand.displayName}
      context={estate?.name}
      nav={estate ? sections.filter(({ needs }) => can(estate.roles, needs)) : []}
      account={<SignOut />}
    >
      <Loaded query={query}>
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
    <ErrorState
      title="You can't open this"
      message="Your role in this estate doesn't include this page. Ask the estate manager if you need it."
    />
  );
}
