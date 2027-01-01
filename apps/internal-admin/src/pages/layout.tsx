import { brand } from "@vento-estates/config/brand";
import { type StaffPermission, staffCan } from "@vento-estates/domain";
import { AppShell, ErrorState, Loaded, type NavItem, SignOut } from "@vento-estates/ui-web";
import { Outlet } from "react-router";
import { useMay, useMe, useMeQuery } from "../data.ts";
import { paths } from "../paths.ts";
import { staffRoleNames } from "../words.ts";

const sections: (NavItem & { needs: StaffPermission })[] = [
  { to: paths.estates, label: "Estates", needs: "accounts.view" },
  { to: paths.blockedNumbers, label: "Blocked numbers", needs: "phones.block" },
  { to: paths.settings, label: "Settings", needs: "accounts.view" },
  { to: paths.staff, label: "Staff", needs: "staff.manage" },
  { to: paths.activity, label: "Activity", needs: "staff.manage" },
];

export function StaffLayout() {
  const query = useMeQuery();
  const me = query.data;
  return (
    <AppShell
      brand={brand.displayName}
      context="Internal admin"
      nav={me ? sections.filter(({ needs }) => staffCan(me.role, needs)) : []}
      account={<SignOut />}
    >
      <Loaded query={query}>{(person) => <Outlet context={person} />}</Loaded>
    </AppShell>
  );
}

/** Saves a wasted form. The server still refuses anything this person can't do. */
export function Needs({ permission }: { permission: StaffPermission }) {
  const me = useMe();
  if (useMay(permission)) return <Outlet context={me} />;
  return (
    <ErrorState
      title="You can't open this"
      message={`Your role, ${staffRoleNames[me.role]}, doesn't include this page. Ask an admin if you need it.`}
    />
  );
}
