import type {
  ArchiveHomeBody,
  CancelEndBody,
  Home,
  HomeAnswer,
  HomePerson,
  LivesHereBody,
  RenameHomeBody,
} from "@vento-estates/contracts";
import { can } from "@vento-estates/domain";
import {
  Badge,
  Button,
  ButtonLink,
  ConfirmDialog,
  EmptyState,
  Field,
  Notice,
  StackedList,
  StackedRow,
} from "@vento-estates/ui-web";
import { type ReactNode, useState } from "react";
import { useParams } from "react-router";
import { api, messageOf, problemOf } from "../api.ts";
import { useEstate, useHome, useHomeChange, usePaths, usePeople } from "../estate.ts";
import {
  CorrectNameDialog,
  FormProblem,
  Loaded,
  mayCorrectName,
  Page,
  useDialogs,
  useGone,
} from "../parts.tsx";
import { describeLink, listNames, livesElsewhere, showDate, showDay, showPhone } from "../words.ts";

export function HomePage() {
  const { homeId = "" } = useParams();
  const query = useHome(homeId);
  return (
    <Page title={query.data?.label ?? "Home"} back={{ to: usePaths().homes, label: "Homes" }}>
      <Loaded query={query}>{(home) => <HomeDetails home={home} />}</Loaded>
    </Page>
  );
}

type Dialog = { kind: "rename" | "archive" } | { kind: "name" | "livesHere"; person: HomePerson };

/** Each owner or tenant, then the household under them. */
function inHouseholds(people: HomePerson[]): HomePerson[] {
  const mains = people.filter(({ kind }) => kind !== "household");
  return mains
    .sort((a, b) => a.kind.localeCompare(b.kind))
    .flatMap((main) => [main, ...people.filter(({ underId }) => underId === main.id)]);
}

function HomeDetails({ home }: { home: Home }) {
  const { roles } = useEstate();
  const canEdit = can(roles, "homes.edit") && !home.archivedAt;
  const holders = usePeople(can(roles, "people.edit")).data;
  const canCorrect = ({ personId }: HomePerson) =>
    holders !== undefined &&
    mayCorrectName(
      roles,
      holders.find(({ id }) => id === personId)?.roles.map((r) => r.role) ?? [],
    );
  const paths = usePaths();
  const { dialog, banner, open, close, closeAsGone, clear, say } = useDialogs<Dialog>();
  const cancelEnd = useHomeChange(home.id, (person: HomePerson, path, estateId) =>
    api.post<HomeAnswer>(
      `${path}/occupancies/${person.id}/cancel-end`,
      { version: home.version } satisfies CancelEndBody,
      estateId,
    ),
  );
  const everyone = [...home.current, ...home.past];
  /** The latest copy, or the one first opened if they have just left. */
  const latest = (person: HomePerson) =>
    home.current.find(({ id }) => id === person.id) ??
    everyone.find(({ personId }) => personId === person.personId) ??
    person;

  const actionsFor = (person: HomePerson): ReactNode => (
    <>
      {canEdit && person.lastDay && !person.endsWithMain && (
        <Button
          look="quiet"
          busy={cancelEnd.busy}
          onClick={() => {
            clear();
            cancelEnd.send(person, () =>
              say(
                livesElsewhere(person)
                  ? `${person.fullName} stays the owner.`
                  : `${person.fullName} is no longer moving out.`,
              ),
            );
          }}
        >
          {livesElsewhere(person) ? "Keep as owner" : "Cancel move-out"}
        </Button>
      )}
      {canEdit && (
        <ButtonLink look="quiet" to={paths.moveOut(home.id, person.id)}>
          {person.lastDay && !person.endsWithMain
            ? "Change last day"
            : livesElsewhere(person)
              ? "End ownership"
              : "Move out"}
        </ButtonLink>
      )}
      {canEdit && person.kind === "owner" && !person.lastDay && (
        <Button look="quiet" onClick={() => open({ kind: "livesHere", person })}>
          {person.livesHere ? "Change to lives elsewhere" : "Change to lives here"}
        </Button>
      )}
      {canCorrect(person) && (
        <Button look="quiet" onClick={() => open({ kind: "name", person })}>
          Correct name
        </Button>
      )}
    </>
  );

  return (
    <>
      {home.archivedAt && (
        <Notice>
          This home was archived on {showDate(home.archivedAt)}. Its history stays here.
        </Notice>
      )}
      {banner}
      {problemOf(cancelEnd.error)?.code === "ends_with_main" ? (
        <Notice tone="danger">
          Nothing was changed. This person still stops when the person they live with moves out. To
          keep them here, cancel that person's move-out first.
        </Notice>
      ) : (
        <FormProblem error={cancelEnd.error} />
      )}

      <section className="section" aria-labelledby="current-people">
        <div className="section-title">
          <h2 id="current-people">People now</h2>
          {canEdit && home.current.length > 0 && (
            <ButtonLink to={paths.addPerson(home.id)}>Add person</ButtonLink>
          )}
        </div>
        {home.current.length > 0 ? (
          <StackedList label="People now">
            {inHouseholds(home.current).map((person) => (
              <StackedRow
                key={person.id}
                title={person.fullName}
                badges={
                  person.lastDay && <Badge tone="warning">Last day {showDay(person.lastDay)}</Badge>
                }
                actions={canEdit || canCorrect(person) ? actionsFor(person) : undefined}
              >
                <span>{describeLink(person, home.current)}</span>
                {person.phone && <span>{showPhone(person.phone)}</span>}
                <span>Since {showDate(person.startsAt)}</span>
              </StackedRow>
            ))}
          </StackedList>
        ) : (
          <EmptyState
            title="Nobody is here now"
            action={
              canEdit ? (
                <ButtonLink to={paths.addPerson(home.id)}>Add person</ButtonLink>
              ) : undefined
            }
          >
            {home.archivedAt ? undefined : "Add the owner or the main tenant first."}
          </EmptyState>
        )}
      </section>

      {home.past.length > 0 && (
        <section className="section" aria-labelledby="past-people">
          <h2 id="past-people">Past people</h2>
          <StackedList label="Past people">
            {home.past.map((person) => (
              <StackedRow key={person.id} title={person.fullName}>
                <span>{describeLink(person, everyone)}</span>
                <span>
                  {showDate(person.startsAt)} to{" "}
                  {person.lastDay
                    ? showDay(person.lastDay)
                    : person.endsAt && showDate(person.endsAt)}
                </span>
              </StackedRow>
            ))}
          </StackedList>
        </section>
      )}

      {canEdit && (
        <section className="section" aria-labelledby="this-home">
          <h2 id="this-home">This home</h2>
          <div className="actions">
            <Button look="secondary" onClick={() => open({ kind: "rename" })}>
              Rename home
            </Button>
            {home.current.length === 0 && (
              <Button look="secondary" onClick={() => open({ kind: "archive" })}>
                Archive home
              </Button>
            )}
          </div>
          {home.current.length > 0 && (
            <p className="quiet-text">You can archive this home once nobody is in it.</p>
          )}
        </section>
      )}

      {dialog?.kind === "rename" && (
        <RenameDialog home={home} onClose={close} onGone={closeAsGone} />
      )}
      {dialog?.kind === "archive" && (
        <ArchiveDialog home={home} onClose={close} onGone={closeAsGone} />
      )}
      {dialog?.kind === "name" && (
        <CorrectNameDialog person={latest(dialog.person)} onClose={close} />
      )}
      {dialog?.kind === "livesHere" && (
        <LivesHereDialog home={home} person={dialog.person} onClose={close} onGone={closeAsGone} />
      )}
    </>
  );
}

type DialogProps = { home: Home; onClose: (notice?: string) => void; onGone: () => void };

function RenameDialog({ home, onClose, onGone }: DialogProps) {
  const [label, setLabel] = useState(home.label);
  const [missing, setMissing] = useState(false);
  const { busy, error, send } = useHomeChange(home.id, (name: string, path, estateId) =>
    api.patch<HomeAnswer>(
      path,
      { version: home.version, label: name } satisfies RenameHomeBody,
      estateId,
    ),
  );
  useGone(error, home.archivedAt !== null, onGone);
  return (
    <ConfirmDialog
      title={`Rename ${home.label}`}
      look="primary"
      confirmLabel="Save name"
      busy={busy}
      error={messageOf(error)}
      onConfirm={() => {
        const name = label.trim();
        setMissing(!name);
        if (name) send(name, (renamed) => onClose(`This home is now called ${renamed.label}.`));
      }}
      onClose={() => onClose()}
    >
      <Field
        label="Home name"
        value={label}
        onValue={setLabel}
        maxLength={60}
        autoComplete="off"
        error={missing ? "Enter a home name." : undefined}
      />
    </ConfirmDialog>
  );
}

function ArchiveDialog({ home, onClose, onGone }: DialogProps) {
  const { busy, error, send } = useHomeChange(home.id, (_: null, path, estateId) =>
    api.post<HomeAnswer>(
      `${path}/archive`,
      { version: home.version } satisfies ArchiveHomeBody,
      estateId,
    ),
  );
  useGone(error, home.archivedAt !== null, onGone);
  return (
    <ConfirmDialog
      title={`Archive ${home.label}?`}
      confirmLabel="Archive home"
      busy={busy}
      error={messageOf(error)}
      onConfirm={() => send(null, () => onClose("Home archived."))}
      onClose={() => onClose()}
    >
      <p>
        It leaves your list of homes and nobody can be added to it. Its history stays. You can't
        undo this, but you can use the name again for a new home.
      </p>
    </ConfirmDialog>
  );
}

function LivesHereDialog({ home, person, onClose, onGone }: DialogProps & { person: HomePerson }) {
  const livesHere = !person.livesHere;
  const household = home.current.filter(({ underId }) => underId === person.id);
  const names = listNames(household.map(({ fullName }) => fullName));
  const { busy, error, send } = useHomeChange(home.id, (_: null, path, estateId) =>
    api.post<HomeAnswer>(
      `${path}/occupancies/${person.id}/lives-here`,
      { version: home.version, livesHere } satisfies LivesHereBody,
      estateId,
    ),
  );
  useGone(error, !home.current.some(({ id }) => id === person.id), onGone);
  return (
    <ConfirmDialog
      title={
        livesHere
          ? `${person.fullName} now lives at ${home.label}?`
          : `${person.fullName} no longer lives at ${home.label}?`
      }
      look={household.length > 0 ? "danger" : "primary"}
      confirmLabel={
        household.length > 0
          ? "Save and end household access"
          : livesHere
            ? "Save: lives here"
            : "Save: lives elsewhere"
      }
      busy={busy}
      error={messageOf(error)}
      onConfirm={() =>
        send(null, () =>
          onClose(
            livesHere
              ? `${person.fullName} now lives here.`
              : `${person.fullName} now lives elsewhere and is still the owner.`,
          ),
        )
      }
      onClose={() => onClose()}
    >
      <p>
        {person.fullName} stays the owner.
        {livesHere && " You can then add household members under them."}
      </p>
      {household.length > 0 && (
        <p>
          <strong>This also ends access now for {names}</strong>, because they live here as{" "}
          {person.fullName}'s household. Their history stays.
        </p>
      )}
    </ConfirmDialog>
  );
}
