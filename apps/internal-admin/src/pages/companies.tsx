import { showCompanyCode } from "@vento-estates/domain";
import {
  Banner,
  ButtonLink,
  count,
  EmptyState,
  Field,
  Loaded,
  matchesSearch,
  Page,
  StackedList,
  StackedRow,
  usePassedNotice,
} from "@vento-estates/ui-web";
import { useMemo, useState } from "react";
import { useCompanies, useMay } from "../data.ts";
import { paths } from "../paths.ts";
import { showMoment } from "../words.ts";

export function Companies() {
  const canEdit = useMay("accounts.edit");
  const query = useCompanies();
  const passed = usePassedNotice();
  const notice = useMemo(() => passed && ({ tone: "good", text: passed } as const), [passed]);
  const [search, setSearch] = useState("");
  const add = canEdit ? <ButtonLink to={paths.addCompany}>Add company</ButtonLink> : undefined;
  return (
    <Page
      title="Companies"
      intro="Management companies and the code each one gives to its estates."
      action={query.data?.length ? add : undefined}
    >
      {notice && <Banner message={notice} />}
      <Loaded query={query}>
        {(companies) => {
          if (companies.length === 0) {
            return (
              <EmptyState title="No companies yet" action={add}>
                {canEdit
                  ? "Add one with its name and the phone number of its first admin."
                  : "Operations or an admin adds them."}
              </EmptyState>
            );
          }
          const shown = companies.filter(({ name, code }) =>
            matchesSearch(`${name} ${showCompanyCode(code)} ${code}`, search),
          );
          const all = count(companies.length, "company", "companies");
          return (
            <>
              <Field
                label="Find a company"
                type="search"
                hint="Type a name or a code."
                autoComplete="off"
                value={search}
                onValue={setSearch}
              />
              <p className="quiet-text" role="status">
                {search.trim() ? `${shown.length.toLocaleString("en-NG")} of ${all}` : all}
              </p>
              {shown.length > 0 ? (
                <StackedList label="Companies">
                  {shown.map(({ id, name, code, createdAt }) => (
                    <StackedRow key={id} title={name}>
                      <span>Code {showCompanyCode(code)}</span>
                      <span>Added on {showMoment(createdAt)}</span>
                    </StackedRow>
                  ))}
                </StackedList>
              ) : (
                <EmptyState title="No companies match">
                  Check the spelling, or try part of the name.
                </EmptyState>
              )}
              <p className="quiet-text">
                We can't see a company's people or estates, or add another admin to it. Its own
                admins do that.
              </p>
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}
