import { useQueryClient } from "@tanstack/react-query";
import type {
  ChangeTrialBody,
  CorrectContactNameBody,
  EstateAccount,
  EstateAccountAnswer,
  SwitchElectricityBody,
} from "@vento-estates/contracts";
import { lagosDate, type TrialReason, tidyText, trialReasons } from "@vento-estates/domain";
import {
  api,
  Badge,
  Button,
  ConfirmDialog,
  DateField,
  describeTrialEnd,
  Field,
  FormProblem,
  Loaded,
  messageOf,
  Page,
  problemOf,
  RadioGroup,
  showDay,
  trialReasonNames,
  useChange,
  useDialogs,
} from "@vento-estates/ui-web";
import { useState } from "react";
import { useParams } from "react-router";
import { estatePath, keys, useEstateAccount, useMay } from "../data.ts";
import { paths } from "../paths.ts";
import { managementNames } from "../words.ts";

export function EstatePage() {
  const { estateId = "" } = useParams();
  const query = useEstateAccount(estateId);
  return (
    <Page title={query.data?.name ?? "Estate"} back={{ to: paths.estates, label: "Estates" }}>
      <Loaded query={query}>{(estate) => <EstateDetails estate={estate} />}</Loaded>
    </Page>
  );
}

function EstateDetails({ estate }: { estate: EstateAccount }) {
  const canEdit = useMay("accounts.edit");
  const client = useQueryClient();
  const { dialog, banner, open, close, clear, say } = useDialogs<"trial" | "name">();
  const show = (latest: EstateAccount) => client.setQueryData(keys.estate(estate.id), latest);
  const electricity = useChange((on: boolean) =>
    api.post<EstateAccountAnswer>(`${estatePath(estate.id)}/electricity`, {
      on,
    } satisfies SwitchElectricityBody),
  );
  // Kept here, so closing the dialog doesn't forget a try that may have worked.
  const rename = useChange((body: CorrectContactNameBody) =>
    api.patch<void>(`${estatePath(estate.id)}/contact-name`, body),
  );
  const { switchedOn, isOn } = estate.electricity;
  return (
    <>
      {banner}
      <dl className="facts">
        <div>
          <dt>State</dt>
          <dd>{estate.state}</dd>
        </div>
        <div>
          <dt>Managed by</dt>
          <dd>{managementNames[estate.managementType]}</dd>
        </div>
      </dl>

      <section className="section" aria-labelledby="trial">
        <h2 id="trial">Trial</h2>
        <p>
          {describeTrialEnd(estate.trial.endsOn)}. It started on {showDay(estate.trial.startsOn)}.
        </p>
        <p className="quiet-text">Nothing happens when a trial ends yet.</p>
        {canEdit && (
          <div className="actions">
            <Button look="secondary" onClick={() => open("trial")}>
              Change trial end
            </Button>
          </div>
        )}
      </section>

      <section className="section" aria-labelledby="electricity">
        <h2 id="electricity">
          Electricity <Badge tone={isOn ? "good" : "plain"}>{isOn ? "On" : "Off"}</Badge>
        </h2>
        {switchedOn && !isOn && (
          <p>
            This estate's switch is on. Electricity stays off until an admin turns on the master
            switch.
          </p>
        )}
        <p className="quiet-text">Residents see no change from this switch yet.</p>
        <FormProblem error={electricity.error} />
        {canEdit && (
          <div className="actions">
            <Button
              look="secondary"
              busy={electricity.busy}
              onClick={() => {
                clear();
                electricity.send(!switchedOn, ({ estate: latest }) => {
                  show(latest);
                  say(
                    `This estate's electricity switch is ${latest.electricity.switchedOn ? "on" : "off"}.`,
                  );
                });
              }}
            >
              {switchedOn ? "Turn off for this estate" : "Turn on for this estate"}
            </Button>
          </div>
        )}
      </section>

      {canEdit && (
        <section className="section" aria-labelledby="contact">
          <h2 id="contact">Estate owner contact</h2>
          <p className="quiet-text">
            For privacy, we don't show the contact's name here. To correct a spelling, ask the
            estate for the name as it shows there now. Their phone number can't be changed yet.
          </p>
          <div className="actions">
            <Button look="secondary" onClick={() => open("name")}>
              Correct contact's name
            </Button>
          </div>
        </section>
      )}

      {dialog === "trial" && <TrialDialog estate={estate} onSaved={show} onClose={close} />}
      {dialog === "name" && (
        <ContactNameDialog
          rename={rename}
          onClose={(notice) => {
            rename.reset();
            close(notice);
          }}
        />
      )}
    </>
  );
}

function TrialDialog({
  estate,
  onSaved,
  onClose,
}: {
  estate: EstateAccount;
  onSaved: (latest: EstateAccount) => void;
  onClose: (notice?: string) => void;
}) {
  const [endsOn, setEndsOn] = useState("");
  const [reason, setReason] = useState<TrialReason>();
  const [checked, setChecked] = useState(false);
  const { busy, error, send } = useChange((body: ChangeTrialBody) =>
    api.patch<EstateAccountAnswer>(`${estatePath(estate.id)}/trial`, body),
  );
  const today = lagosDate(new Date());
  const dateProblem = !endsOn
    ? "Choose the new last day."
    : endsOn < today
      ? "Choose today or a later day."
      : endsOn === estate.trial.endsOn
        ? "That's already the last day. Choose another."
        : undefined;
  return (
    <ConfirmDialog
      title="Change trial end"
      look="primary"
      confirmLabel="Save trial end"
      busy={busy}
      error={messageOf(error)}
      onConfirm={() => {
        setChecked(true);
        if (dateProblem || !reason) return;
        send({ endsOn, previousEndsOn: estate.trial.endsOn, reason }, ({ estate: latest }) => {
          onSaved(latest);
          onClose(`The trial's last day is now ${showDay(latest.trial.endsOn)}.`);
        });
      }}
      onClose={() => onClose()}
    >
      <p>
        The last day is {showDay(estate.trial.endsOn)} now. The estate sees this change and the
        reason in its history.
      </p>
      <DateField
        label="New last day"
        min={today}
        value={endsOn}
        onValue={setEndsOn}
        error={checked ? dateProblem : undefined}
      />
      <RadioGroup
        legend="Reason"
        options={trialReasons.map((value) => ({ value, label: trialReasonNames[value] }))}
        value={reason}
        onValue={setReason}
        error={checked && !reason ? "Choose a reason." : undefined}
      />
    </ConfirmDialog>
  );
}

/** What to say when the server refuses the name we gave as the present one. */
const nameDiffers = (maybeSaved: boolean) =>
  maybeSaved
    ? "Your first try may have worked, because we never got its answer. Ask the estate which name it shows now before you try again."
    : "Nothing was changed, because that isn't the contact's name as the estate sees it. Ask them to read it from People and roles, then try again.";

function ContactNameDialog({
  rename: { busy, error, send, maybeSaved },
  onClose,
}: {
  rename: ReturnType<typeof useChange<CorrectContactNameBody, void>>;
  onClose: (notice?: string) => void;
}) {
  const [previousName, setPreviousName] = useState("");
  const [fullName, setFullName] = useState("");
  const [checked, setChecked] = useState(false);
  const before = tidyText(previousName);
  const after = tidyText(fullName);
  const nameProblem = !after
    ? "Enter the correct name."
    : after === before
      ? "That's the same as the name now. Enter the correct one."
      : undefined;
  return (
    <ConfirmDialog
      title="Correct contact's name"
      look="primary"
      confirmLabel="Save name"
      busy={busy}
      error={problemOf(error)?.code === "name_differs" ? nameDiffers(maybeSaved) : messageOf(error)}
      onConfirm={() => {
        setChecked(true);
        if (!before || nameProblem) return;
        send({ previousName: before, fullName: after }, () =>
          onClose(`The contact's name is now ${after}.`),
        );
      }}
      onClose={() => onClose()}
    >
      <Field
        label="Name as the estate sees it now"
        hint="Type it exactly, including capitals."
        autoComplete="off"
        // The server tidies it before counting, and a pasted name can hold invisible characters.
        maxLength={400}
        value={previousName}
        onValue={setPreviousName}
        error={checked && !before ? "Enter the name as it is now." : undefined}
      />
      <Field
        label="Correct full name"
        autoComplete="off"
        autoCapitalize="words"
        maxLength={120}
        value={fullName}
        onValue={setFullName}
        error={checked ? nameProblem : undefined}
      />
    </ConfirmDialog>
  );
}
