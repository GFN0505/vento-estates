import type {
  AddOccupancyBody,
  Home,
  HomeAnswer,
  HomePerson,
  PersonInput,
} from "@vento-estates/contracts";
import type { OccupancyKind } from "@vento-estates/domain";
import { Button, ButtonLink, ErrorState, RadioGroup } from "@vento-estates/ui-web";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { api } from "../api.ts";
import { useHome, useHomeChange, usePaths } from "../estate.ts";
import { Loaded, Page } from "../parts.tsx";
import { PersonFields, usePersonForm } from "../person-form.tsx";
import { kindNames, showDay } from "../words.ts";

export function AddPerson() {
  const { homeId = "" } = useParams();
  const paths = usePaths();
  const query = useHome(homeId);
  return (
    <Page
      title="Add person"
      back={{ to: paths.home(homeId), label: query.data?.label ?? "Home" }}
      intro="We don't text people when you add them, so let them know yourself."
    >
      <Loaded query={query}>
        {(home) =>
          home.archivedAt ? (
            <ErrorState
              title="This home is archived"
              message="You can't add anyone to an archived home."
            />
          ) : (
            <AddPersonForm home={home} />
          )
        }
      </Loaded>
    </Page>
  );
}

const firstOf = (people: HomePerson[], kind: OccupancyKind) =>
  people.find((person) => person.kind === kind);

/** Why this kind can't be added now, if it can't. */
function blocked(home: Home, kind: OccupancyKind): string | undefined {
  if (kind === "household") {
    return home.current.some((person) => person.kind !== "household" && person.livesHere)
      ? undefined
      : "Add an owner or main tenant who lives here first.";
  }
  const taken = firstOf(home.current, kind);
  if (!taken) return undefined;
  return taken.lastDay
    ? `${taken.fullName}'s last day is ${showDay(taken.lastDay)}. You can add someone new after that.`
    : `${taken.fullName} is the ${kind === "owner" ? "owner" : "main tenant"} now. Move them out first.`;
}

function AddPersonForm({ home }: { home: Home }) {
  const navigate = useNavigate();
  const paths = usePaths();
  const [kind, setKind] = useState<OccupancyKind>();
  const [livesHere, setLivesHere] = useState<"yes" | "no">();
  const [chosenUnder, setUnder] = useState<string>();
  const [checked, setChecked] = useState(false);

  const mains = home.current.filter((person) => person.kind !== "household" && person.livesHere);
  // Someone else may have moved the chosen person out, or only one choice may exist.
  const under =
    mains.find(({ id }) => id === chosenUnder) ?? (mains.length === 1 ? mains[0] : undefined);
  const errors = {
    kind: !kind
      ? "Choose how this person is linked to the home."
      : blocked(home, kind) && "Choose another link. This one is taken or not possible now.",
    livesHere: kind === "owner" && !livesHere ? "Choose where the owner lives." : undefined,
    under: kind === "household" && !under ? "Choose who they live with." : undefined,
  };

  const { busy, error, send } = useHomeChange(home.id, (person: PersonInput, path, estateId) => {
    const shared = { version: home.version, person };
    const body: AddOccupancyBody =
      kind === "owner"
        ? { ...shared, kind, livesHere: livesHere === "yes" }
        : kind === "household"
          ? { ...shared, kind, underId: under?.id ?? "" }
          : { ...shared, kind: "tenant" };
    return api.post<HomeAnswer>(`${path}/occupancies`, body, estateId);
  });
  const form = usePersonForm({
    error,
    send: (person, name) =>
      send(person, () =>
        navigate(paths.home(home.id), { state: { notice: `${name} was added.` } }),
      ),
  });

  const option = (value: OccupancyKind, hint: string) => {
    const why = blocked(home, value);
    return { value, label: kindNames[value], hint: why ?? hint, disabled: why !== undefined };
  };
  return (
    <form
      className="form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setChecked(true);
        form.submit(!errors.kind && !errors.livesHere && !errors.under);
      }}
    >
      <RadioGroup
        legend="How are they linked to this home?"
        options={[
          option("owner", "Owns this home."),
          option("tenant", "Rents this home. The one person to bill."),
          option("household", "Lives with the owner or main tenant."),
        ]}
        value={kind}
        onValue={setKind}
        error={checked ? errors.kind : undefined}
      />
      {kind === "owner" && (
        <RadioGroup
          legend="Does the owner live here?"
          options={[
            { value: "yes", label: "Yes, lives here" },
            { value: "no", label: "No, lives elsewhere" },
          ]}
          value={livesHere}
          onValue={setLivesHere}
          error={checked ? errors.livesHere : undefined}
        />
      )}
      {kind === "household" && (
        <RadioGroup
          legend="Who do they live with?"
          hint="Their access never lasts longer than this person's."
          options={mains.map((main) => ({
            value: main.id,
            label: main.fullName,
            hint: kindNames[main.kind],
          }))}
          value={under?.id}
          onValue={setUnder}
          error={checked ? errors.under : undefined}
        />
      )}
      <PersonFields form={form} busy={busy} />
      <div className="actions">
        <Button type="submit" busy={busy}>
          Add person
        </Button>
        <ButtonLink look="secondary" to={paths.home(home.id)}>
          Cancel
        </ButtonLink>
      </div>
    </form>
  );
}
