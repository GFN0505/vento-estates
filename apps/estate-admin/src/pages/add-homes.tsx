import type { AddHomesBody, HomesAdded } from "@vento-estates/contracts";
import { Button, ButtonLink, Notice, TextArea } from "@vento-estates/ui-web";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api, problemOf } from "../api.ts";
import { useChange, usePaths } from "../estate.ts";
import { FormProblem, Page } from "../parts.tsx";
import { count } from "../words.ts";

const mostHomes = 500;
const longestName = 60;

function check(labels: string[]): string | undefined {
  if (labels.length === 0) return "Enter at least one home.";
  if (labels.length > mostHomes) {
    return `Add ${mostHomes} homes or fewer at a time. You have ${labels.length.toLocaleString("en-NG")}.`;
  }
  const long = labels.find((label) => label.length > longestName);
  return long && `Use ${longestName} letters or fewer for each home. This one is too long: ${long}`;
}

export function AddHomes() {
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState<string>();
  const navigate = useNavigate();
  const paths = usePaths();
  const { busy, error, send } = useChange((labels: string[], estateId) =>
    api.post<HomesAdded>("/estate/homes", { labels } satisfies AddHomesBody, estateId),
  );
  const labels = text
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter(Boolean);
  const problem = problemOf(error);
  return (
    <Page
      title="Add homes"
      back={{ to: paths.homes, label: "Homes" }}
      intro="Type or paste one home on each line, the way people in the estate say it."
    >
      <form
        className="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const mistake = check(labels);
          setWrong(mistake);
          if (mistake) return;
          send(labels, ({ homes }) =>
            navigate(paths.homes, {
              state: { notice: `${count(homes.length, "home", "homes")} added.` },
            }),
          );
        }}
      >
        <TextArea
          label="Home names"
          hint="For example: Block A, Flat 2"
          rows={10}
          autoCapitalize="words"
          spellCheck={false}
          value={text}
          onValue={setText}
          error={wrong}
        />
        {problem?.code === "duplicate_homes" ? (
          <Notice tone="danger" title="Nothing was saved. Fix these names, then add them again.">
            <Names title="On your list more than once" names={problem.details.repeated} />
            <Names title="Already in the estate" names={problem.details.existing} />
          </Notice>
        ) : problem?.code === "too_large" ? (
          <Notice tone="danger" title="This list is too long to send at once.">
            Nothing was saved. Add the first half now, then the rest.
          </Notice>
        ) : (
          <FormProblem error={error} />
        )}
        <div className="actions">
          <Button type="submit" busy={busy}>
            {labels.length > 0 ? `Add ${count(labels.length, "home", "homes")}` : "Add homes"}
          </Button>
          <ButtonLink look="secondary" to={paths.homes}>
            Cancel
          </ButtonLink>
        </div>
      </form>
    </Page>
  );
}

function Names({ title, names }: { title: string; names: string[] }) {
  if (names.length === 0) return null;
  return (
    <>
      <p>{title}:</p>
      <ul className="names">
        {names.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </>
  );
}
