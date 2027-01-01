import type { EndOccupancyBody, Home, HomeAnswer, HomePerson } from "@vento-estates/contracts";
import { lagosDate } from "@vento-estates/domain";
import {
  Button,
  ButtonLink,
  ConfirmDialog,
  DateField,
  ErrorState,
  Form,
  Notice,
  RadioGroup,
} from "@vento-estates/ui-web";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { api, messageOf } from "../api.ts";
import { useHome, useHomeChange, usePaths } from "../estate.ts";
import { FormProblem, Loaded, Page } from "../parts.tsx";
import { describeLink, listNames, livesElsewhere, showDay } from "../words.ts";

export function MoveOut() {
  const { homeId = "", occupancyId = "" } = useParams();
  const paths = usePaths();
  const query = useHome(homeId);
  const person = query.data?.current.find(({ id }) => id === occupancyId);
  return (
    <Page
      title={
        !person
          ? "Move out"
          : livesElsewhere(person)
            ? `End ${person.fullName}'s ownership`
            : `Move out ${person.fullName}`
      }
      back={{ to: paths.home(homeId), label: query.data?.label ?? "Home" }}
      intro={person && query.data ? describeLink(person, query.data.current) : undefined}
    >
      <Loaded query={query}>
        {(home) =>
          person ? (
            <MoveOutForm home={home} person={person} />
          ) : (
            <ErrorState
              title="Nothing to end"
              message="This person no longer has access to this home. Go back to see its latest details."
            />
          )
        }
      </Loaded>
    </Page>
  );
}

function MoveOutForm({ home, person }: { home: Home; person: HomePerson }) {
  const navigate = useNavigate();
  const paths = usePaths();
  const ownLastDay = person.endsWithMain ? null : person.lastDay;
  const [when, setWhen] = useState<"now" | "day" | undefined>(ownLastDay ? "day" : undefined);
  const [lastDay, setLastDay] = useState<string>(ownLastDay ?? "");
  const [checked, setChecked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { busy, error, send, reset } = useHomeChange(
    home.id,
    (day: string | null, path, estateId) =>
      api.post<HomeAnswer>(
        `${path}/occupancies/${person.id}/end`,
        { version: home.version, lastDay: day } satisfies EndOccupancyBody,
        estateId,
      ),
  );
  const elsewhere = livesElsewhere(person);
  const endNow = elsewhere ? "End ownership now" : "End access now";
  const today = lagosDate(new Date());
  const dayError = !lastDay
    ? "Choose their last day."
    : lastDay < today
      ? "Choose today or a later day."
      : undefined;
  const main = home.current.find(({ id }) => id === person.underId);
  const household = home.current.filter(({ underId }) => underId === person.id);
  const names = listNames(household.map(({ fullName }) => fullName));
  const back = (notice: string) =>
    navigate(paths.home(home.id), { state: { notice }, flushSync: true });
  return (
    <Form
      onSubmit={() => {
        setChecked(true);
        if (when === "now") {
          reset();
          setConfirming(true);
        } else if (when === "day" && !dayError) {
          // The answer may hold an earlier day than the one chosen, if their main person leaves first.
          send(lastDay, ({ current }) => {
            const saved = current.find(({ id }) => id === person.id)?.lastDay ?? lastDay;
            const why = saved === lastDay ? "" : `, because ${main?.fullName} leaves then`;
            back(`${person.fullName}'s last day is ${showDay(saved)}${why}.`);
          });
        }
      }}
    >
      {household.length > 0 && (
        <Notice tone="warning" title="Their household stops too">
          {names} can't keep access after {person.fullName} leaves. Anyone with an earlier last day
          keeps that day.
        </Notice>
      )}
      {person.kind === "owner" && person.livesHere && (
        <Notice tone="warning" title="This also ends their ownership record here">
          If they still own this home, go back and choose "Change to lives elsewhere".
        </Notice>
      )}
      <RadioGroup
        legend={elsewhere ? "When does their ownership end?" : "When does their access stop?"}
        options={[
          { value: "now", label: "Now", hint: "You can't undo this, but you can add them again." },
          {
            value: "day",
            label: "At the end of a day you choose",
            hint: "You can cancel this until then.",
          },
        ]}
        value={when}
        onValue={setWhen}
        error={
          checked && !when
            ? elsewhere
              ? "Choose when their ownership ends."
              : "Choose when their access stops."
            : undefined
        }
      />
      {when === "day" && (
        <DateField
          label="Last day"
          hint={`Access stops at midnight, Lagos time, when this day ends.${
            main?.lastDay
              ? ` It can't last past ${main.fullName}'s last day, ${showDay(main.lastDay)}.`
              : ""
          }`}
          min={today}
          value={lastDay}
          onValue={setLastDay}
          error={checked ? dayError : undefined}
        />
      )}
      {!confirming && <FormProblem error={error} />}
      <div className="actions">
        <Button type="submit" look={when === "now" ? "danger" : "primary"} busy={busy}>
          {when === "now" ? endNow : "Save last day"}
        </Button>
        <ButtonLink look="secondary" to={paths.home(home.id)}>
          Go back
        </ButtonLink>
      </div>
      {confirming && (
        <ConfirmDialog
          title={`End ${person.fullName}'s ${elsewhere ? "ownership of" : "access to"} ${home.label}?`}
          confirmLabel={endNow}
          busy={busy}
          error={messageOf(error)}
          onConfirm={() =>
            send(null, () =>
              back(`${person.fullName}'s ${elsewhere ? "ownership" : "access"} has ended.`),
            )
          }
          onClose={() => setConfirming(false)}
        >
          <p>
            {person.kind === "owner" && "They stop being the owner here. "}
            Access stops straight away
            {household.length > 0 && (
              <>
                , and <strong>also for {names}</strong>
              </>
            )}
            . Their history stays.
          </p>
        </ConfirmDialog>
      )}
    </Form>
  );
}
