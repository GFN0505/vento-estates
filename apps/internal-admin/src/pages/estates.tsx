import {
  ButtonLink,
  count,
  describeTrialEnd,
  EmptyState,
  Field,
  Loaded,
  matchesSearch,
  Page,
  StackedList,
  StackedRow,
} from "@vento-estates/ui-web";
import { useState } from "react";
import { useEstates, useMay } from "../data.ts";
import { paths } from "../paths.ts";

export function Estates() {
  const canEdit = useMay("accounts.edit");
  const query = useEstates();
  const [search, setSearch] = useState("");
  const add = canEdit ? <ButtonLink to={paths.addEstate}>Set up estate</ButtonLink> : undefined;
  return (
    <Page title="Estates" action={query.data?.length ? add : undefined}>
      <Loaded query={query}>
        {(estates) => {
          if (estates.length === 0) {
            return (
              <EmptyState title="No estates yet" action={add}>
                {canEdit
                  ? "Set one up with its name and the phone number of its owner contact."
                  : "Operations or an admin sets them up."}
              </EmptyState>
            );
          }
          const shown = estates.filter(({ name, state }) =>
            matchesSearch(`${name} ${state}`, search),
          );
          const all = count(estates.length, "estate", "estates");
          return (
            <>
              <Field
                label="Find an estate"
                type="search"
                hint="Type a name or a state."
                autoComplete="off"
                value={search}
                onValue={setSearch}
              />
              <p className="quiet-text" role="status">
                {search.trim() ? `${shown.length.toLocaleString("en-NG")} of ${all}` : all}
              </p>
              {shown.length > 0 ? (
                <StackedList label="Estates">
                  {shown.map(({ id, name, state, trial }) => (
                    <StackedRow key={id} to={paths.estate(id)} title={name}>
                      <span>{state}</span>
                      <span>{describeTrialEnd(trial.endsOn)}</span>
                    </StackedRow>
                  ))}
                </StackedList>
              ) : (
                <EmptyState title="No estates match">
                  Check the spelling, or try part of the name.
                </EmptyState>
              )}
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}
