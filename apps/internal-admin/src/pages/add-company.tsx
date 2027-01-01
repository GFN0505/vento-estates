import type { AddCompanyBody, CompanyAccountAnswer } from "@vento-estates/contracts";
import { normalisePhone, showCompanyCode } from "@vento-estates/domain";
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
  showPhone,
  useChange,
} from "@vento-estates/ui-web";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { paths } from "../paths.ts";

type Typed = { name: string; fullName: string; phone: string };

/** What to send, or undefined while something is missing or wrong. */
function toBody(id: string, typed: Typed): AddCompanyBody | undefined {
  const name = typed.name.trim();
  const fullName = typed.fullName.trim();
  const phone = normalisePhone(typed.phone);
  return name && fullName && phone ? { id, name, admin: { fullName, phone } } : undefined;
}

/** The form, then a review with its own place in the browser's history, like Set up estate. */
export function AddCompany() {
  // Made once for this form, so sending it again after a lost answer can't make a second company.
  const [id] = useState(() => crypto.randomUUID());
  const [typed, setTyped] = useState<Typed>({ name: "", fullName: "", phone: "" });
  const { state } = useLocation();
  const navigate = useNavigate();
  // The admin's number in each try that got no answer. One of those tries may have been saved.
  const [triedPhones, setTriedPhones] = useState<string[]>([]);
  const add = useChange(async (body: AddCompanyBody) => {
    try {
      return await api.post<CompanyAccountAnswer>("/companies", body);
    } catch (error) {
      if (problemOf(error)?.code === "unreachable") {
        setTriedPhones((before) => [...new Set([...before, body.admin.phone])]);
      }
      throw error;
    }
  });
  const body = toBody(id, typed);
  if (problemOf(add.error)?.code === "already_set_up") {
    const [phone, ...others] = triedPhones;
    return <AlreadySaved phone={others.length === 0 ? phone : undefined} />;
  }
  if (body && state?.reviewing === id) {
    return (
      <Review
        body={body}
        busy={add.busy}
        error={add.error}
        maybeSaved={add.maybeSaved}
        onSave={() =>
          add.send(body, ({ company }) =>
            navigate(paths.companies, {
              replace: true,
              state: {
                notice: `${company.name} is added. Its code is ${showCompanyCode(company.code)}. We don't text its admin, so tell ${body.admin.fullName} they can sign in to the estate site with their phone number. Ask them to add a second admin.`,
              },
            }),
          )
        }
      />
    );
  }
  return (
    <Details
      typed={typed}
      onType={(change) => setTyped((before) => ({ ...before, ...change }))}
      onReview={() => body && navigate(paths.addCompany, { state: { reviewing: id } })}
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
  return (
    <Page
      title="Add company"
      back={{ to: paths.companies, label: "Companies" }}
      intro="You'll check everything before it's saved."
    >
      <Form
        onSubmit={() => {
          setChecked(true);
          onReview();
        }}
      >
        <Field
          label="Company name"
          hint="Estates see this name when they appoint it."
          autoComplete="off"
          autoCapitalize="words"
          maxLength={120}
          value={typed.name}
          onValue={(name) => onType({ name })}
          error={checked && !typed.name.trim() ? "Enter the company's name." : undefined}
        />
        <Field
          label="First company admin's full name"
          hint="They add the company's other people, and choose which estates each one opens."
          autoComplete="off"
          autoCapitalize="words"
          maxLength={120}
          value={typed.fullName}
          onValue={(fullName) => onType({ fullName })}
          error={checked && !typed.fullName.trim() ? "Enter the admin's name." : undefined}
        />
        <PhoneField
          label="First company admin's phone number"
          hint="They sign in with this number."
          value={typed.phone}
          onValue={(phone) => onType({ phone })}
          error={checked ? phoneError(typed.phone) : undefined}
        />
        <div className="actions">
          <Button type="submit">Check the details</Button>
          <ButtonLink look="secondary" to={paths.companies}>
            Cancel
          </ButtonLink>
        </div>
      </Form>
    </Page>
  );
}

/**
 * An earlier try was saved. What is typed here now may differ from it, so it isn't shown. `phone`
 * is the saved number, only when it came from a try made here.
 */
function AlreadySaved({ phone }: { phone: string | undefined }) {
  return (
    <Page title="This company is already saved">
      <p>
        {phone ? (
          <>
            It was saved with the admin's number <strong>{showPhone(phone)}</strong>. Any later
            changes were not saved.
          </>
        ) : (
          "It was saved earlier, and its details may differ from what you typed here."
        )}{" "}
        If the admin's number was wrong when it was saved, block that number under Blocked numbers,
        then add the company again. Don't give out the first company's code.
      </p>
      <div className="actions">
        <ButtonLink to={paths.companies}>See companies</ButtonLink>
        <ButtonLink look="secondary" to={paths.blockedNumbers}>
          Go to Blocked numbers
        </ButtonLink>
      </div>
    </Page>
  );
}

function Review({
  body: { name, admin },
  busy,
  error,
  maybeSaved,
  onSave,
}: {
  body: AddCompanyBody;
  busy: boolean;
  error: unknown;
  maybeSaved: boolean;
  onSave: () => void;
}) {
  const navigate = useNavigate();
  const code = problemOf(error)?.code;
  /** Until a try gets a clear answer, changing anything could hide what was saved. */
  const isUnclear = maybeSaved && (!code || code === "unreachable" || code === "offline");
  return (
    <Page title="Check the details" intro={maybeSaved ? undefined : "Nothing is saved yet."}>
      <Form onSubmit={onSave}>
        <section className="section" aria-labelledby="admin-number">
          <h2 id="admin-number">{admin.fullName}'s phone number</h2>
          <p className="big-number">{showPhone(admin.phone)}</p>
          <Notice tone="warning">
            Ask {admin.fullName} to confirm this number. Whoever has it can open every estate that
            appoints {name}. After you save, we can't change it or add another admin.
          </Notice>
        </section>
        <dl className="facts">
          <div>
            <dt>Company name</dt>
            <dd>{name}</dd>
          </div>
          <div>
            <dt>First company admin</dt>
            <dd>{admin.fullName}</dd>
          </div>
        </dl>
        {isUnclear && code ? (
          <Notice tone="danger">
            We lost the connection, so we can't tell if this was saved. Check your internet, then
            add it again with the same details. You won't get two companies.
          </Notice>
        ) : (
          <FormProblem error={error} />
        )}
        <div className="actions">
          <Button type="submit" busy={busy}>
            Add company
          </Button>
          {!isUnclear && (
            <Button look="secondary" disabled={busy} onClick={() => navigate(-1)}>
              Change the details
            </Button>
          )}
        </div>
      </Form>
    </Page>
  );
}
