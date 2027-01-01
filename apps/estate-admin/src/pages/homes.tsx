import type { HomeSummary } from "@vento-estates/contracts";
import { can } from "@vento-estates/domain";
import {
  Badge,
  ButtonLink,
  EmptyState,
  Field,
  Notice,
  StackedList,
  StackedRow,
} from "@vento-estates/ui-web";
import { useState } from "react";
import { useEstate, useHomes, usePaths } from "../estate.ts";
import { Loaded, Page, usePassedNotice } from "../parts.tsx";
import { count } from "../words.ts";

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Every word must appear in the home's name or its owner's or tenant's. */
function matches({ label, owner, tenant }: HomeSummary, search: string): boolean {
  const text = plain(`${label} ${owner ?? ""} ${tenant ?? ""}`);
  return plain(search)
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export function Homes() {
  const { roles } = useEstate();
  const canEdit = can(roles, "homes.edit");
  const paths = usePaths();
  const notice = usePassedNotice();
  const query = useHomes();
  // Kept out of the address, because people search by name.
  const [search, setSearch] = useState("");
  const add = <ButtonLink to={paths.addHomes}>Add homes</ButtonLink>;
  return (
    <Page title="Homes" action={canEdit && query.data?.length ? add : undefined}>
      {notice && <Notice tone="good">{notice}</Notice>}
      <Loaded query={query}>
        {(homes) => {
          if (homes.length === 0) {
            return (
              <EmptyState title="No homes yet" action={canEdit ? add : undefined}>
                {canEdit
                  ? "Add every flat, house or plot in the estate. You can paste them all at once."
                  : "The estate manager adds them."}
              </EmptyState>
            );
          }
          const open = homes.filter(({ archivedAt }) => !archivedAt);
          const archived = homes.filter(({ archivedAt }) => archivedAt);
          const shown = open.filter((home) => matches(home, search));
          const shownArchived = archived.filter((home) => matches(home, search));
          return (
            <>
              <Field
                label="Find a home"
                type="search"
                hint="Type a home, owner or tenant."
                autoComplete="off"
                value={search}
                onValue={setSearch}
              />
              <section className="section" aria-label="Homes in use">
                <p className="quiet-text" role="status">
                  {search.trim()
                    ? `${shown.length.toLocaleString("en-NG")} of ${count(open.length, "home", "homes")}`
                    : count(open.length, "home", "homes")}
                </p>
                {shown.length > 0 && <HomeRows label="Homes" homes={shown} />}
                {shown.length === 0 && search.trim() && (
                  <EmptyState title="No homes match">
                    Check the spelling, or try part of the name.
                  </EmptyState>
                )}
              </section>
              {shownArchived.length > 0 && (
                <details className="more" open={search.trim() ? true : undefined}>
                  <summary>Archived homes ({shownArchived.length.toLocaleString("en-NG")})</summary>
                  <HomeRows label="Archived homes" homes={shownArchived} />
                </details>
              )}
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}

function HomeRows({ label, homes }: { label: string; homes: HomeSummary[] }) {
  const paths = usePaths();
  return (
    <StackedList label={label}>
      {homes.map(({ id, label: name, owner, tenant, archivedAt }) => (
        <StackedRow
          key={id}
          to={paths.home(id)}
          title={name}
          badges={!owner && !tenant && !archivedAt ? <Badge>Empty</Badge> : undefined}
        >
          {owner && <span>Owner: {owner}</span>}
          {tenant && <span>Tenant: {tenant}</span>}
        </StackedRow>
      ))}
    </StackedList>
  );
}
