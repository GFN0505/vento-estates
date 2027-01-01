import type { HomeToCheck } from "@vento-living/contracts";
import { can } from "@vento-living/domain";
import {
  Badge,
  Button,
  ButtonLink,
  count,
  EmptyState,
  FormProblem,
  Loaded,
  Notice,
  Page,
  problemOf,
  returnFocus,
  StackedList,
  StackedRow,
  showDay,
  useDialogs,
} from "@vento-living/ui-web";
import { type Ref, useEffect, useRef, useState } from "react";
import { useEstate, useHomesToCheck, usePaths, usePeople } from "../estate.ts";
import { rolesOf } from "../parts.tsx";
import { describeLink, inHouseholds, whyCheck } from "../words.ts";

/** What the server takes in one go. */
const mostAtOnce = 50;

const groups = [
  {
    group: "one_by_one",
    title: "Check one by one",
    intro: "Someone here used to have a role in the estate, or added themselves.",
  },
  {
    group: "recent",
    title: "Check these next",
    intro: "Added or checked in the 90 days before the person who did it stopped managing.",
  },
  {
    group: "other",
    title: "Other homes",
    intro: "Added or checked by someone who has since stopped managing.",
  },
] as const;

export function HomesToCheckPage() {
  const paths = usePaths();
  const { query, ticks, setTick, canShowMore, isShort, showMore, check } = useHomesToCheck();
  const { banner, clear, say } = useDialogs<never>();
  /** The home being checked alone, or null for the ticked ones. */
  const [alone, setAlone] = useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  // "Show more" goes once every home is here, so focus moves to the first one it brought.
  const newRow = useRef<HTMLLIElement>(null);
  const [firstNew, setFirstNew] = useState<number>();
  const waiting = useRef(false);
  const shown = query.data?.homes.length ?? 0;
  useEffect(() => {
    if (!waiting.current || canShowMore || firstNew === undefined || shown <= firstNew) return;
    waiting.current = false;
    newRow.current?.focus();
  }, [shown, canShowMore, firstNew]);

  const send = (homes: HomeToCheck[], isAlone: boolean) => {
    clear();
    setAlone(isAlone ? (homes[0]?.homeId ?? null) : null);
    returnFocus(document.activeElement);
    check.send(
      homes.map(({ homeId, seen }) => ({ homeId, seen })),
      () =>
        say(
          homes.length === 1
            ? `${homes[0]?.label} is checked.`
            : `${count(homes.length, "home", "homes")} checked.`,
        ),
    );
  };

  return (
    <Page
      title="Homes to check"
      back={{ to: paths.overview, label: "Overview" }}
      intro="Check that everyone listed really lives in the home or owns it. These homes keep working until someone ends their access."
    >
      {banner}
      <FormProblem error={check.error} message={problemWords(check.error)} />
      <Loaded query={{ ...query, error: isShort && query.data ? null : query.error }}>
        {({ total, homes }) => {
          if (total === 0) {
            return (
              <EmptyState title="No homes to check">
                Homes show here when the person who added or checked them stops managing, or when
                someone living there loses a role.
              </EmptyState>
            );
          }
          const canTick = ({ group, mayCheck }: HomeToCheck) => mayCheck && group !== "one_by_one";
          const ticked = homes.filter((home) => canTick(home) && ticks[home.homeId] === home.seen);
          const isFull = ticked.length >= mostAtOnce;
          return (
            <>
              <p role="status">{count(total, "home", "homes")} to check</p>
              <WrongPerson />
              <div className="with-bar">
                {groups.map(({ group, title, intro }) => {
                  const inGroup = homes.filter((home) => home.group === group);
                  if (inGroup.length === 0) return null;
                  return (
                    <section key={group} className="section" aria-labelledby={group}>
                      <h2 id={group}>{title}</h2>
                      <p>
                        {intro}
                        {inGroup.some(canTick) && ` Tick up to ${mostAtOnce} at a time.`}
                      </p>
                      <StackedList label={title}>
                        {inGroup.map((home) => {
                          const isTicked = ticked.includes(home);
                          return (
                            <HomeRow
                              key={home.homeId}
                              home={home}
                              rowRef={homes.indexOf(home) === firstNew ? newRow : undefined}
                              hasChanged={
                                canTick(home) && ticks[home.homeId] !== undefined && !isTicked
                              }
                              tick={
                                canTick(home)
                                  ? {
                                      checked: isTicked,
                                      disabled: isFull && !isTicked,
                                      onTick: (on) =>
                                        setTick(home.homeId, on ? home.seen : undefined),
                                    }
                                  : undefined
                              }
                              isSaving={check.busy && alone === home.homeId}
                              isWaiting={check.busy && alone !== home.homeId}
                              onCheck={() => send([home], true)}
                            />
                          );
                        })}
                      </StackedList>
                    </section>
                  );
                })}
                {isShort && !isLoadingMore && <FormProblem error={query.error} />}
                {canShowMore && (
                  <div className="actions">
                    <Button
                      look="secondary"
                      busy={isLoadingMore}
                      busyLabel="Loading…"
                      onClick={async () => {
                        waiting.current = true;
                        setFirstNew(homes.length);
                        setIsLoadingMore(true);
                        await showMore();
                        setIsLoadingMore(false);
                      }}
                    >
                      Show more
                    </Button>
                  </div>
                )}
                {!canShowMore && homes.length < total && (
                  <p>Check some of these to see the rest.</p>
                )}
                {ticked.length > 0 && (
                  <div className="bar">
                    {isFull && (
                      <p>
                        {mostAtOnce} is the most at a time. Mark these as checked, then tick more.
                      </p>
                    )}
                    <Button
                      busy={check.busy && alone === null}
                      disabled={check.busy && alone !== null}
                      onClick={() => send(ticked, false)}
                    >
                      Mark {count(ticked.length, "home", "homes")} as checked
                    </Button>
                  </div>
                )}
              </div>
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}

function problemWords(error: unknown): string | undefined {
  const code = problemOf(error)?.code;
  if (code === "changed") {
    return "Something changed first, so nothing was saved. This is the latest list. Homes that changed are no longer ticked, so look at them again.";
  }
  if (code === "unreachable") {
    return "We lost the connection, so we can't tell if this was saved. Once the list below is up to date, any home still on it isn't checked.";
  }
  return undefined;
}

/** Only a manager can end someone's access to a home, so the contact is told who to ask. */
function WrongPerson() {
  const { roles } = useEstate();
  const paths = usePaths();
  const people = usePeople().data;
  if (can(roles, "homes.edit")) {
    return <p>If someone shouldn't be there, open the home and move them out.</p>;
  }
  const hasManager = people?.some((person) => rolesOf(person).includes("manager"));
  if (hasManager !== false) {
    return <p>If someone shouldn't be there, ask a manager to move them out.</p>;
  }
  return (
    <Notice>
      If someone shouldn't be there, only a manager can move them out, and this estate has no
      manager.{" "}
      <ButtonLink look="quiet" to={paths.people}>
        See people and roles
      </ButtonLink>
    </Notice>
  );
}

function HomeRow({
  home,
  tick,
  hasChanged,
  isSaving,
  isWaiting,
  onCheck,
  rowRef,
}: {
  home: HomeToCheck;
  tick: { checked: boolean; disabled: boolean; onTick: (on: boolean) => void } | undefined;
  /** It was ticked, and is different now. */
  hasChanged: boolean;
  isSaving: boolean;
  /** Something else is being saved. */
  isWaiting: boolean;
  onCheck: () => void;
  rowRef: Ref<HTMLLIElement> | undefined;
}) {
  const paths = usePaths();
  const { homeId, label, people, mayCheck } = home;
  const forHome = <span className="visually-hidden"> {label}</span>;
  return (
    <StackedRow
      ref={rowRef}
      title={label}
      tick={tick}
      badges={hasChanged && <Badge tone="warning">Changed, look again</Badge>}
      actions={
        <>
          {mayCheck && !tick && (
            <Button look="secondary" busy={isSaving} disabled={isWaiting} onClick={onCheck}>
              Mark as checked
              {forHome}
            </Button>
          )}
          <ButtonLink look="quiet" to={paths.home(homeId)}>
            Open home
            {forHome}
          </ButtonLink>
        </>
      }
    >
      <ul className="row-people" aria-label={`People at ${label}`}>
        {inHouseholds(people).map((person) => (
          <li key={person.id} className="row-member">
            <span>
              <span className="row-person">{person.fullName}</span>{" "}
              {person.lastDay && <Badge tone="warning">Last day {showDay(person.lastDay)}</Badge>}
            </span>
            <span>{describeLink(person, people)}</span>
            {whyCheck(person).map((why) => (
              <span key={why}>{why}</span>
            ))}
          </li>
        ))}
      </ul>
      {!mayCheck && (
        <p>This is your home. Ask the estate owner contact or another manager to check it.</p>
      )}
    </StackedRow>
  );
}
