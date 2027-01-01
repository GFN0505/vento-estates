import { useQueryClient } from "@tanstack/react-query";
import type {
  ChangeTrialLengthBody,
  SettingsAnswer,
  SwitchElectricityBody,
} from "@vento-estates/contracts";
import { lagosDate } from "@vento-estates/domain";
import {
  api,
  Badge,
  Button,
  ConfirmDialog,
  DateField,
  Field,
  Loaded,
  messageOf,
  Page,
  StackedList,
  StackedRow,
  showDay,
  useChange,
  useDialogs,
} from "@vento-estates/ui-web";
import { useState } from "react";
import { keys, useMay, useSettings } from "../data.ts";
import { days } from "../words.ts";

type AllSettings = SettingsAnswer["settings"];

export function Settings() {
  const query = useSettings();
  const canEdit = useMay("settings.edit");
  return (
    <Page
      title="Settings"
      intro={canEdit ? "These apply to every estate." : "Only an admin can change these."}
    >
      <Loaded query={query}>
        {(settings) => <SettingsDetails settings={settings} canEdit={canEdit} />}
      </Loaded>
    </Page>
  );
}

function SettingsDetails({ settings, canEdit }: { settings: AllSettings; canEdit: boolean }) {
  const client = useQueryClient();
  const { dialog, banner, open, close } = useDialogs<"trial" | "turnOn" | "turnOff">();
  const show = (latest: AllSettings) => client.setQueryData(keys.settings, latest);
  const electricity = useChange((on: boolean) =>
    api.post<SettingsAnswer>("/settings/electricity", { on } satisfies SwitchElectricityBody),
  );
  const { trial } = settings;
  const isOn = settings.electricity.on;
  const switchTo = (on: boolean) => {
    electricity.send(on, ({ settings: latest }) => {
      show(latest);
      close(`The electricity master switch is ${latest.electricity.on ? "on" : "off"}.`);
    });
  };
  return (
    <>
      {banner}
      <section className="section" aria-labelledby="trial-length">
        <h2 id="trial-length">Trial length</h2>
        <StackedList label="Trial length">
          <StackedRow title={days(trial.current.days)} badges={<Badge tone="good">Now</Badge>}>
            For trials that start from {showDay(trial.current.startsOn)}
          </StackedRow>
          {trial.upcoming.map(({ id, days: length, startsOn }) => (
            <StackedRow key={id} title={days(length)} badges={<Badge>Later</Badge>}>
              For trials that start from {showDay(startsOn)}
            </StackedRow>
          ))}
        </StackedList>
        <p className="quiet-text">
          A change never moves a trial that has already started. Nothing happens when a trial ends
          yet.
        </p>
        {canEdit && (
          <div className="actions">
            <Button look="secondary" onClick={() => open("trial")}>
              Change trial length
            </Button>
          </div>
        )}
      </section>

      <section className="section" aria-labelledby="electricity">
        <h2 id="electricity">
          Electricity master switch{" "}
          <Badge tone={isOn ? "good" : "plain"}>{isOn ? "On" : "Off"}</Badge>
        </h2>
        <p>Electricity counts as on for an estate only when this and its own switch are both on.</p>
        <p className="quiet-text">Residents see no change from this switch yet.</p>
        {canEdit && (
          <div className="actions">
            <Button look="secondary" onClick={() => open(isOn ? "turnOff" : "turnOn")}>
              {isOn ? "Turn off for every estate" : "Turn on master switch"}
            </Button>
          </div>
        )}
      </section>

      {dialog === "trial" && (
        <TrialLengthDialog latestId={trial.latestId} onSaved={show} onClose={close} />
      )}
      {(dialog === "turnOn" || dialog === "turnOff") && (
        <ConfirmDialog
          title={
            dialog === "turnOff"
              ? "Turn electricity off for every estate?"
              : "Turn on the electricity master switch?"
          }
          look={dialog === "turnOff" ? "danger" : "primary"}
          confirmLabel={
            dialog === "turnOff" ? "Turn off for every estate" : "Turn on master switch"
          }
          busy={electricity.busy}
          error={messageOf(electricity.error)}
          onConfirm={() => switchTo(dialog === "turnOn")}
          onClose={() => {
            electricity.reset();
            close();
          }}
        >
          <p>
            {dialog === "turnOff"
              ? "It counts as off everywhere straight away. Each estate's own switch stays as it is, for when you turn this on again."
              : "It will count as on for every estate whose own switch is on."}
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}

function TrialLengthDialog({
  latestId,
  onSaved,
  onClose,
}: {
  latestId: string;
  onSaved: (latest: AllSettings) => void;
  onClose: (notice?: string) => void;
}) {
  const today = lagosDate(new Date());
  const [length, setLength] = useState("");
  const [startsOn, setStartsOn] = useState(today);
  const [checked, setChecked] = useState(false);
  const { busy, error, send } = useChange((body: ChangeTrialLengthBody) =>
    api.post<SettingsAnswer>("/settings/trial", body),
  );
  const number = /^\d{1,3}$/.test(length.trim()) ? Number(length) : 0;
  const isLength = number >= 1 && number <= 365;
  const dateProblem = startsOn && startsOn >= today ? undefined : "Choose today or a later day.";
  return (
    <ConfirmDialog
      title="Change trial length"
      look="primary"
      confirmLabel="Save trial length"
      busy={busy}
      error={messageOf(error)}
      onConfirm={() => {
        setChecked(true);
        if (!isLength || dateProblem) return;
        send({ days: number, startsOn, latestId }, ({ settings }) => {
          onSaved(settings);
          onClose(`Trials that start from ${showDay(startsOn)} will last ${days(number)}.`);
        });
      }}
      onClose={() => onClose()}
    >
      <p>Trials that have already started keep their last day.</p>
      <Field
        label="Number of days"
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        value={length}
        onValue={setLength}
        error={checked && !isLength ? "Enter a whole number from 1 to 365." : undefined}
      />
      <DateField
        label="For trials that start from"
        min={today}
        value={startsOn}
        onValue={setStartsOn}
        error={checked ? dateProblem : undefined}
      />
    </ConfirmDialog>
  );
}
