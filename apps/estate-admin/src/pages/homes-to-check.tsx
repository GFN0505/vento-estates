import type { HomeToCheck } from "@vento-living/contracts";
import { can } from "@vento-living/domain";
import {
  Badge,
  BottomBar,
  Button,
  ButtonLink,
  ConfirmDialog,
  count,
  EmptyState,
  Loaded,
  lower,
  Notice,
  Page,
  problemOf,
  StackedList,
  StackedRow,
  showDay,
  useOnline,
} from "@vento-living/ui-web";
import {
  type ComponentProps,
  type ReactNode,
  type Ref,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useEstate, useHomesToCheck, usePaths, usePeople } from "../estate.ts";
import { rolesOf } from "../parts.tsx";
import {
  describeLink,
  describeStandsBehind,
  inHouseholds,
  linkedToHomes,
  sameForEveryone,
  whyCheck,
} from "../words.ts";

type Message = { tone: "good" | "warning" | "danger"; text: string };

/** What the server takes in one go. */
const mostAtOnce = 50;

const groups = [
  {
    group: "one_by_one",
    title: "Check one by one",
    intro:
      "Someone here had a role in the estate before, or added themselves. Being listed doesn't mean anything is wrong.",
  },
  {
    group: "recent",
    title: "Recently added or checked",
    intro:
      "The manager who added or last checked someone here stopped managing within 90 days of doing it.",
  },
  {
    group: "other",
    title: "Other homes",
    intro:
      "The manager who added or last checked someone here has since stopped managing, or we don't know who added them.",
  },
] as const;

const idsOf = (homes: readonly HomeToCheck[]) => homes.map(({ homeId }) => homeId);

/** The first home still listed after the first of `done`, or else the last one before it. */
function nextHome(order: string[], done: string[], listed: string[]): string | undefined {
  const start = order.findIndex((id) => done.includes(id));
  const isLeft = (id: string) => listed.includes(id) && !done.includes(id);
  return order.slice(start + 1).find(isLeft) ?? order.slice(0, Math.max(start, 0)).findLast(isLeft);
}

export function HomesToCheckPage() {
  const paths = usePaths();
  const isOnline = useOnline();
  const { query, latest, isLatest, ticks, setTick, canShowMore, showMore, check } =
    useHomesToCheck();
  const [message, setMessage] = useState<Message>();
  /** What was sent when the server said that one of them is linked to this person. */
  const [refusedIds, setRefusedIds] = useState<string[]>();
  /** One home as it was when the question opened, whatever the list does meanwhile. */
  const [asking, setAsking] = useState<{ home: HomeToCheck; order: string[] }>();
  const [askingProblem, setAskingProblem] = useState<string>();
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const rows = useRef(new Map<string, HTMLLIElement>());
  /** Where focus goes once the latest list is on screen. No id means the heading. */
  const focusNext = useRef<{ homeId: string | undefined }>(undefined);
  const lastSent = useRef({ order: [] as string[], ids: [] as string[] });
  // After every draw, and before anything else can notice that the focused row has gone.
  useLayoutEffect(() => {
    const next = focusNext.current;
    if (!next || asking || query.data !== latest()) return;
    focusNext.current = undefined;
    const row = next.homeId === undefined ? undefined : rows.current.get(next.homeId);
    if (!row) return document.querySelector("h1")?.focus();
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
  });

  const listedNow = () => idsOf(latest()?.homes ?? []);
  const focusAfter = (order: string[], ids: string[]) => {
    focusNext.current = { homeId: nextHome(order, ids, listedNow()) };
  };
  /** The button goes with the last tick, so focus goes to the first home it was about. */
  const onMarkGone = () => {
    if (focusNext.current) return;
    const { order, ids } = lastSent.current;
    const listed = listedNow();
    const first = ids.find((id) => listed.includes(id));
    focusNext.current = { homeId: first ?? nextHome(order, ids, listed) };
  };

  const clearMessage = () => {
    setMessage(undefined);
    setRefusedIds(undefined);
  };
  const send = (homes: HomeToCheck[], order: string[], failed: (error: unknown) => void) => {
    const ids = idsOf(homes);
    clearMessage();
    check.send(
      homes.map(({ homeId, seen }) => ({ homeId, seen })),
      () => {
        const left = latest()?.total ?? 0;
        setMessage({ tone: "good", text: describeChecked(homes, left) });
        setAsking(undefined);
        focusAfter(order, ids);
      },
      failed,
    );
  };

  const sendTicked = (homes: HomeToCheck[], order: string[]) => {
    const wasMaybeSaved = check.maybeSaved;
    lastSent.current = { order, ids: idsOf(homes) };
    send(homes, order, (error) => {
      const problem = problemOf(error);
      if (!problem) return;
      if (problem.code === "own_home") return setRefusedIds(idsOf(homes));
      const text =
        problem.code === "changed"
          ? wasMaybeSaved
            ? firstTryMayHaveWorked
            : !isLatest()
              ? changedButNotLoaded
              : "Something changed first, so nothing was saved. Homes that changed are no longer ticked, so look at them again."
          : problem.code === "unreachable"
            ? `${lostConnection} Any home still on the list isn't checked yet.`
            : problem.message;
      setMessage({ tone: "danger", text });
    });
  };

  const sendAsked = (home: HomeToCheck, order: string[]) => {
    const wasMaybeSaved = check.maybeSaved;
    const { homeId, label, seen } = home;
    setAskingProblem(undefined);
    send([home], order, (error) => {
      const problem = problemOf(error);
      if (problem?.code !== "changed") {
        setAskingProblem(
          problem?.code === "own_home"
            ? linkedToHomes([label])
            : problem?.code === "unreachable"
              ? `${lostConnection} If ${label} is still on the list, it isn't checked yet.`
              : problem?.message,
        );
        return;
      }
      const isListed = listedNow().includes(homeId);
      setAsking(undefined);
      if (isListed) {
        setTick(homeId, seen);
        focusNext.current = { homeId };
      } else focusAfter(order, [homeId]);
      setMessage({
        tone: "warning",
        text: wasMaybeSaved
          ? firstTryMayHaveWorked
          : !isLatest()
            ? changedButNotLoaded
            : isListed
              ? `${label} changed while you were looking, so it wasn't marked as checked. Look at who is there now, then try again.`
              : `${label} isn't on the list any more, so your check wasn't saved. Someone else may have checked it first.`,
      });
    });
  };

  const problem = problemOf(query.error);
  // The refusal doesn't say which, so they are named once the latest list is here.
  const linked = query.data?.homes.filter(
    ({ homeId, mayCheck }) => !mayCheck && refusedIds?.includes(homeId),
  );
  const refusal: Message | undefined = refusedIds && {
    tone: "danger",
    text: `Nothing was saved this time. ${linkedToHomes(
      linked?.length ? linked.map(({ label }) => label) : ["one of these homes"],
    )}`,
  };
  const isFinal = problem?.code === "not_found" || problem?.code === "not_allowed";
  // With a list on screen, the bar says so instead, because the top may be far away.
  const isOutOfDate = Boolean(problem && !isFinal && query.data);
  return (
    <Page
      title="Homes to check"
      back={{ to: paths.overview, label: "Overview" }}
      intro="Make sure the people in each home really live there or own it. If they do, mark the home as checked. Nobody loses access while a home is on this list."
    >
      <div className="with-bar">
        <Loaded query={{ ...query, error: isOutOfDate ? null : query.error }}>
          {({ total, homes }) => {
            if (total === 0) {
              return (
                <EmptyState title="No homes to check">
                  Homes show here when the person who added or checked them stops managing, or when
                  someone living there loses a role.
                </EmptyState>
              );
            }
            const ticked = tickedOf(homes, ticks);
            const isFull = ticked.length >= mostAtOnce;
            return (
              <>
                <p>{count(total, "home", "homes")} to check</p>
                <WrongPerson />
                {groups.map(({ group, title, intro }) => {
                  const inGroup = homes.filter((home) => home.group === group);
                  if (inGroup.length === 0) return null;
                  const limitId = `${group}-limit`;
                  return (
                    <section key={group} className="section" aria-labelledby={group}>
                      <h2 id={group}>{title}</h2>
                      <p>
                        {intro}{" "}
                        {inGroup.some(canTick) && (
                          <span id={limitId}>Tick up to {mostAtOnce} at a time.</span>
                        )}
                      </p>
                      <StackedList label={title}>
                        {inGroup.map((home) => {
                          const { homeId, seen } = home;
                          const isTicked = ticked.includes(home);
                          return (
                            <HomeRow
                              key={homeId}
                              home={home}
                              rowRef={(element) => {
                                if (element) rows.current.set(homeId, element);
                                return () => {
                                  // Another group may have drawn the same home by now.
                                  if (rows.current.get(homeId) === element) {
                                    rows.current.delete(homeId);
                                  }
                                };
                              }}
                              hasChanged={ticks[homeId] !== undefined && !isTicked}
                              tick={
                                canTick(home)
                                  ? {
                                      checked: isTicked,
                                      disabled: isFull && !isTicked,
                                      describedBy: isFull && !isTicked ? fullId : limitId,
                                      onTick: (on) => {
                                        clearMessage();
                                        setTick(homeId, on ? seen : undefined);
                                      },
                                    }
                                  : undefined
                              }
                              isWaiting={check.busy}
                              onCheck={() => {
                                clearMessage();
                                setAskingProblem(undefined);
                                setTick(homeId, undefined);
                                setAsking({ home, order: idsOf(homes) });
                              }}
                            />
                          );
                        })}
                      </StackedList>
                    </section>
                  );
                })}
                {canShowMore && (
                  <div className="actions">
                    <Button
                      look="secondary"
                      busy={isLoadingMore}
                      busyLabel="Loading…"
                      onClick={async () => {
                        clearMessage();
                        setIsLoadingMore(true);
                        await showMore();
                        const before = new Set(idsOf(homes));
                        const homeId = listedNow().find((id) => !before.has(id));
                        if (homeId) focusNext.current = { homeId };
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
              </>
            );
          }}
        </Loaded>
        <CheckBar
          message={message ?? refusal}
          isOutOfDate={isOutOfDate && !isLoadingMore && isOnline}
          isOnline={isOnline}
          onRetry={() => query.refetch()}
          ticked={tickedOf(query.data?.homes ?? [], ticks)}
          busy={check.busy && !asking}
          onMark={(homes) => sendTicked(homes, idsOf(query.data?.homes ?? []))}
          onMarkGone={onMarkGone}
        />
      </div>
      {asking && (
        <ConfirmDialog
          title={`Mark ${asking.home.label} as checked?`}
          look="primary"
          startOnCancel
          confirmLabel="Mark as checked"
          busy={check.busy}
          error={askingProblem}
          onConfirm={() => sendAsked(asking.home, asking.order)}
          onClose={() => {
            const { home, order } = asking;
            // It may have gone from the list while the question was open.
            if (!listedNow().includes(home.homeId)) focusAfter(order, [home.homeId]);
            setAsking(undefined);
          }}
        >
          <p>You're confirming that these people really live here or own this home:</p>
          <ul className="names">
            {inHouseholds(asking.home.people).map((person) => (
              <li key={person.id}>
                {person.fullName}, {lower(describeLink(person, asking.home.people))}
              </li>
            ))}
          </ul>
          <p>Nobody's access changes. History will show that you checked it.</p>
        </ConfirmDialog>
      )}
    </Page>
  );
}

const fullId = "most-at-once";
const lostConnection = "We lost the connection, so we can't tell if this was saved.";
const changedButNotLoaded =
  "Something changed first, so nothing was saved. Load the latest list, then look again.";
const firstTryMayHaveWorked =
  "Your first try may have worked. Any home still on the list isn't checked.";

const canTick = ({ group, mayCheck }: HomeToCheck) => mayCheck && group !== "one_by_one";
/** A tick counts only while the home is as it was when ticked. */
const tickedOf = (homes: readonly HomeToCheck[], ticks: Record<string, string>) =>
  homes.filter((home) => canTick(home) && ticks[home.homeId] === home.seen);

function describeChecked(homes: readonly HomeToCheck[], left: number): string {
  const [first] = homes;
  const isOne = homes.length === 1;
  const checked = isOne ? `${first?.label} is checked.` : `${homes.length} homes are checked.`;
  if (left === 0) return `${checked} No homes left to check.`;
  return `${checked} ${isOne ? count(left, "home", "homes") : left.toLocaleString("en-NG")} left.`;
}

/** What happened, and the button for the ticked homes, always in view. */
function CheckBar({
  message,
  isOutOfDate,
  isOnline,
  onRetry,
  ticked,
  busy,
  onMark,
  onMarkGone,
}: {
  message: Message | undefined;
  /** The list couldn't be loaded again. */
  isOutOfDate: boolean;
  isOnline: boolean;
  onRetry: () => void;
  ticked: HomeToCheck[];
  busy: boolean;
  onMark: (homes: HomeToCheck[]) => void;
  onMarkGone: () => void;
}) {
  const said = message && (
    <Notice tone={message.tone} isLive={false}>
      {message.text}
    </Notice>
  );
  const isGood = message?.tone === "good";
  const offline = !isOnline && (!message || isGood) && (
    <Notice tone="warning" isLive={false}>
      You're offline. Ticks stay, but nothing can be marked as checked.
    </Notice>
  );
  const old = isOutOfDate && (
    <Notice tone="warning" isLive={false}>
      This list may be out of date.{" "}
      <Button look="quiet" onClick={onRetry}>
        Try again
      </Button>
    </Notice>
  );
  const isFull = ticked.length >= mostAtOnce;
  return (
    <BottomBar
      result={
        isGood || offline ? (
          <>
            {isGood && said}
            {offline}
          </>
        ) : undefined
      }
      problem={
        (message && !isGood) || old ? (
          <>
            {!isGood && said}
            {old}
          </>
        ) : undefined
      }
      note={
        isFull && (
          <p id={fullId}>
            {mostAtOnce} is the most at a time. Mark these as checked, then tick more.
          </p>
        )
      }
    >
      {ticked.length > 0 && (
        <MarkButton busy={busy} onClick={() => onMark(ticked)} onGone={onMarkGone}>
          Mark {count(ticked.length, "home", "homes")} as checked
        </MarkButton>
      )}
    </BottomBar>
  );
}

/** Says when it goes while it has focus, which would otherwise be lost. */
function MarkButton({
  busy,
  onClick,
  onGone,
  children,
}: {
  busy: boolean;
  onClick: () => void;
  onGone: () => void;
  children: ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const gone = useEffectEvent(onGone);
  useLayoutEffect(() => {
    const element = button.current;
    return () => {
      if (element && document.activeElement === element) gone();
    };
  }, []);
  return (
    <Button ref={button} busy={busy} onClick={onClick}>
      {children}
    </Button>
  );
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
  isWaiting,
  onCheck,
  rowRef,
}: {
  home: HomeToCheck;
  tick: ComponentProps<typeof StackedRow>["tick"];
  /** It was ticked or about to be checked, and is different now. */
  hasChanged: boolean;
  /** Something else is being saved. */
  isWaiting: boolean;
  onCheck: () => void;
  rowRef: Ref<HTMLLIElement>;
}) {
  const paths = usePaths();
  const { homeId, label, people, mayCheck } = home;
  const forHome = <span className="visually-hidden"> {label}</span>;
  const everyone = sameForEveryone(people);
  return (
    <StackedRow
      ref={rowRef}
      isTall
      title={label}
      tick={tick}
      badges={hasChanged && <Badge tone="warning">Changed, look again</Badge>}
      actions={
        <>
          {mayCheck && !tick && (
            <Button look="secondary" disabled={isWaiting} onClick={onCheck}>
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
            {!everyone && <span>{describeStandsBehind(person)}</span>}
          </li>
        ))}
      </ul>
      {everyone && <p className="row-everyone">{everyone}</p>}
      {!mayCheck && <p>{linkedToHomes(["this home"])}</p>}
    </StackedRow>
  );
}
