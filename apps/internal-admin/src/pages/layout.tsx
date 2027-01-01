import { brand } from "@vento-estates/config/brand";
import { type StaffPermission, staffCan } from "@vento-estates/domain";
import { AppShell, ButtonLink, Loaded, type NavItem, Page, SignOut } from "@vento-estates/ui-web";
import { Outlet } from "react-router";
import { useMay, useMe, useMeQuery } from "../data.ts";
import { paths } from "../paths.ts";
import { staffRoleNames } from "../words.ts";

const sections: (NavItem & { needs: StaffPermission })[] = [
  { to: paths.estates, label: "Estates", needs: "accounts.view" },
  { to: paths.companies, label: "Companies", needs: "accounts.view" },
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
      account={
        <>
          {me && (
            <span className="shell-person">
              <span title={me.fullName}>{me.fullName}</span>
              <span>{staffRoleNames[me.role]}</span>
            </span>
          )}
          <SignOut />
        </>
      }
    >
      <Loaded query={query} asPage>
        {(person) => <Outlet context={person} />}
      </Loaded>
    </AppShell>
  );
}

/** Saves a wasted form. The server still refuses anything this person can't do. */
export function Needs({ permission }: { permission: StaffPermission }) {
  const me = useMe();
  if (useMay(permission)) return <Outlet context={me} />;
  return (
    <Page
      title="You can't open this"
      intro={`Your role, ${staffRoleNames[me.role]}, doesn't include this page. Ask an admin if you need it.`}
    >
      <div className="actions">
        <ButtonLink look="secondary" to={paths.estates}>
          Go to estates
        </ButtonLink>
      </div>
    </Page>
  );
}
