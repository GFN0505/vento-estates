import { useQueryClient } from "@tanstack/react-query";
import type { EstateAccountAnswer, SetUpEstateBody } from "@vento-estates/contracts";
import {
  type ManagementType,
  managementTypes,
  type NigerianState,
  nigerianStates,
  normalisePhone,
} from "@vento-estates/domain";
import {
  api,
  Button,
  ButtonLink,
  Field,
  Form,
  FormProblem,
  Notice,
  Page,
  PhoneField,
  phoneError,
  problemOf,
  RadioGroup,
  Select,
  showPhone,
  useChange,
} from "@vento-estates/ui-web";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { keys } from "../data.ts";
import { paths } from "../paths.ts";
import { managementNames } from "../words.ts";

type Typed = {
  name: string;
  state: string;
  managementType: ManagementType | undefined;
  fullName: string;
  phone: string;
};

const isState = (value: string): value is NigerianState =>
  nigerianStates.some((state) => state === value);

/** What to send, or undefined while something is missing or wrong. */
function toBody(id: string, typed: Typed): SetUpEstateBody | undefined {
  const { state, managementType } = typed;
  const name = typed.name.trim();
  const fullName = typed.fullName.trim();
  const phone = normalisePhone(typed.phone);
  if (!name || !isState(state) || !managementType || !fullName || !phone) return undefined;
  return { id, name, state, managementType, contact: { fullName, phone } };
}

/**
 * The form, then a review. The review has its own place in the browser's history, so Back returns
 * to the form with everything still typed. What was typed stays in memory, not in the address,
 * and a reload starts a new form.
 */
export function SetUpEstate() {
  // Made once for this form, so sending it again after a lost answer can't make a second estate.
  const [id] = useState(() => crypto.randomUUID());
  const [typed, setTyped] = useState<Typed>({
    name: "",
    state: "",
    managementType: undefined,
    fullName: "",
    phone: "",
  });
  const { state } = useLocation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const setUp = useChange((body: SetUpEstateBody) =>
    api.post<EstateAccountAnswer>("/estates", body),
  );
  const body = toBody(id, typed);
  if (body && state?.reviewing === id) {
    return (
      <Review
        body={body}
        busy={setUp.busy}
        error={setUp.error}
        onSave={() =>
          setUp.send(body, ({ estate }) => {
            client.setQueryData(keys.estate(estate.id), estate);
            navigate(paths.estate(estate.id), {
              replace: true,
              state: {
                notice: `${estate.name} is set up. We don't text the contact, so tell ${body.contact.fullName} they can sign in to the estate site with their phone number.`,
              },
            });
          })
        }
      />
    );
  }
  return (
    <Details
      typed={typed}
      onType={(change) => setTyped((before) => ({ ...before, ...change }))}
      onReview={() => body && navigate(paths.addEstate, { state: { reviewing: id } })}
    />
  );
}

function Details({
  typed,
  onType,
  onReview,
}: {
  typed: Typed;
  onType: (change: Partial<Typed>) => void;
  onReview: () => void;
}) {
  const [checked, setChecked] = useState(false);
  const missing = (isMissing: boolean, message: string) =>
    checked && isMissing ? message : undefined;
  return (
    <Page
      title="Set up estate"
      back={{ to: paths.estates, label: "Estates" }}
      intro="You'll check everything before it's saved."
    >
      <Form
        onSubmit={() => {
          setChecked(true);
          onReview();
        }}
      >
        <Field
          label="Estate name"
          autoComplete="off"
          autoCapitalize="words"
          maxLength={120}
          value={typed.name}
          onValue={(name) => onType({ name })}
          error={missing(!typed.name.trim(), "Enter the estate's name.")}
        />
        <Select
          label="State"
          placeholder="Choose a state"
          options={nigerianStates}
          value={typed.state}
          onValue={(state) => onType({ state })}
          error={missing(!typed.state, "Choose a state.")}
        />
        <RadioGroup
          legend="Who manages the estate?"
          options={managementTypes.map((value) => ({ value, label: managementNames[value] }))}
          value={typed.managementType}
          onValue={(managementType) => onType({ managementType })}
          error={missing(!typed.managementType, "Choose who manages the estate.")}
        />
        <Field
          label="Estate owner contact's full name"
          hint="The person who can speak for the estate. They sign in first and add the manager."
          autoComplete="off"
          autoCapitalize="words"
          maxLength={120}
          value={typed.fullName}
          onValue={(fullName) => onType({ fullName })}
          error={missing(!typed.fullName.trim(), "Enter the contact's name.")}
        />
        <PhoneField
          label="Estate owner contact's phone number"
          hint="They sign in with this number."
          value={typed.phone}
          onValue={(phone) => onType({ phone })}
          error={checked ? phoneError(typed.phone) : undefined}
        />
        <div className="actions">
          <Button type="submit">Check the details</Button>
          <ButtonLink look="secondary" to={paths.estates}>
            Cancel
          </ButtonLink>
        </div>
      </Form>
    </Page>
  );
}

function Review({
  body,
  busy,
  error,
  onSave,
}: {
  body: SetUpEstateBody;
  busy: boolean;
  error: unknown;
  onSave: () => void;
}) {
  const navigate = useNavigate();
  const code = problemOf(error)?.code;
  const maybeSaved = code === "unreachable" || code === "already_set_up";
  return (
    <Page
      title="Check the details"
      intro={maybeSaved ? undefined : "Nothing is saved yet. The trial starts today."}
    >
      <Form onSubmit={onSave}>
        <section className="section" aria-labelledby="contact-number">
          <h2 id="contact-number">{body.contact.fullName}'s phone number</h2>
          <p className="big-number">{showPhone(body.contact.phone)}</p>
          <Notice tone="warning">
            Read this number back to {body.contact.fullName}. Whoever has it can open the estate,
            and it can't be changed yet.
          </Notice>
        </section>
        <dl className="facts">
          <div>
            <dt>Estate owner contact</dt>
            <dd>{body.contact.fullName}</dd>
          </div>
          <div>
            <dt>Estate name</dt>
            <dd>{body.name}</dd>
          </div>
          <div>
            <dt>State</dt>
            <dd>{body.state}</dd>
          </div>
          <div>
            <dt>Managed by</dt>
            <dd>{managementNames[body.managementType]}</dd>
          </div>
        </dl>
        {code === "unreachable" ? (
          <Notice tone="danger">
            We lost the connection, so we can't tell if this was saved. Check your internet, then
            set it up again with the same details. You won't get two estates.
          </Notice>
        ) : code === "already_set_up" ? (
          <Notice tone="danger" title="This estate was saved the first time">
            It has the details you sent then, and nothing you changed since. If that phone number
            was wrong, block it under Blocked numbers, then start again from Estates.{" "}
            <ButtonLink look="quiet" to={paths.estate(body.id)}>
              Open the estate
            </ButtonLink>
          </Notice>
        ) : (
          <FormProblem error={error} />
        )}
        <div className="actions">
          <Button type="submit" busy={busy}>
            Set up estate
          </Button>
          <Button look="secondary" disabled={busy} onClick={() => navigate(-1)}>
            Change the details
          </Button>
        </div>
      </Form>
    </Page>
  );
}
