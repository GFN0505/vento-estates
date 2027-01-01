import { useMutation } from "@tanstack/react-query";
import type {
  AppointCompanyBody,
  CheckCompanyBody,
  CompanyAnswer,
  CompanyFound,
} from "@vento-estates/contracts";
import { normaliseCompanyCode, showCompanyCode } from "@vento-estates/domain";
import {
  api,
  Button,
  ButtonLink,
  Field,
  Form,
  FormProblem,
  Loaded,
  listNames,
  Notice,
  Page,
  problemOf,
  showDate,
} from "@vento-estates/ui-web";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { unclearMessage, useAppointment } from "../appointment.ts";
import { useAppointedCompany, useEstate, usePaths, usePeople } from "../estate.ts";

type Current = CompanyAnswer["current"];
/** `wasHere`: they typed the code of the company that already manages the estate. */
type Found = CompanyFound["company"] & { code: string; wasHere: boolean };

/**
 * The code, then the company's name to confirm. Confirming has its own place in the browser's
 * history, so Back returns to the code. A reload starts again.
 */
export function ChangeCompany() {
  const paths = usePaths();
  const navigate = useNavigate();
  const { state } = useLocation();
  const query = useAppointedCompany();
  const [code, setCode] = useState("");
  const [found, setFound] = useState<Found>();
  const appoint = useAppointment<AppointCompanyBody>(
    "/estate/company",
    (now, { currentId }) => now !== null && now.id !== currentId && now.companyId === found?.id,
  );
  // Until it is clear what was saved, Back can't lead to another code.
  const isConfirming = state?.confirming === found?.id || appoint.isUnclear || appoint.busy;
  if (!found || !isConfirming) {
    return (
      <EnterCode
        current={query.data}
        code={code}
        setCode={setCode}
        onFound={(company) => {
          appoint.reset();
          setFound(company);
          navigate(paths.changeCompany, { state: { confirming: company.id } });
        }}
      />
    );
  }
  const problem = problemOf(appoint.error)?.code;
  const isHere =
    found.wasHere ||
    problem === "already_appointed" ||
    (problem === "changed" && query.data?.companyId === found.id);
  if (isHere && !appoint.busy) return <AlreadyHere name={found.name} since={query.data?.since} />;
  const done = () =>
    navigate(paths.reviewAccess, {
      replace: true,
      state: {
        notice: `${found.name} now manages this estate. Its admin chooses who can open it. Now check who still has a role here.`,
      },
    });
  return (
    <Page title="Check the company" intro="Nothing has changed yet.">
      <Loaded query={query}>
        {(current) => (
          <Confirm
            found={found}
            current={current}
            appoint={appoint}
            onSave={() =>
              appoint.isUnclear
                ? appoint.look(done)
                : appoint.save(
                    { code: found.code, companyId: found.id, currentId: current?.id ?? null },
                    done,
                  )
            }
          />
        )}
      </Loaded>
    </Page>
  );
}

function EnterCode({
  current,
  code,
  setCode,
  onFound,
}: {
  current: Current | undefined;
  code: string;
  setCode: (code: string) => void;
  onFound: (found: Found) => void;
}) {
  const { id } = useEstate();
  const paths = usePaths();
  const [checked, setChecked] = useState(false);
  const check = useMutation({
    mutationFn: (body: CheckCompanyBody) =>
      api.post<CompanyFound>("/estate/company/check", body, id),
  });
  const saved = normaliseCompanyCode(code);
  const problem = problemOf(check.error);
  const isWrong = problem?.code === "company_not_found" && check.variables?.code === saved;
  return (
    <Page
      title={current ? `Replace ${current.name}` : "Appoint a company"}
      back={{ to: paths.company, label: "Management company" }}
      intro="You'll see the company's name before anything changes."
    >
      <Form
        onSubmit={() => {
          setChecked(true);
          if (!saved || check.isPending) return;
          check.mutate(
            { code: saved },
            {
              onSuccess: ({ company }) =>
                onFound({ ...company, code: saved, wasHere: company.id === current?.companyId }),
            },
          );
        }}
      >
        <Field
          label="Company code"
          hint="Ask the company itself for it. It has 8 letters and numbers, like ABCD-2345."
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={30}
          value={code}
          onValue={setCode}
          error={
            checked && !saved
              ? "Enter the 8-character code, like ABCD-2345. It never has I, O, 0 or 1."
              : isWrong
                ? problem.message
                : undefined
          }
        />
        {problem?.code === "unreachable" ? (
          <Notice tone="danger">
            We couldn't check the code. Nothing has changed. Check your internet, then try again.
          </Notice>
        ) : (
          problem?.code !== "company_not_found" && <FormProblem error={check.error} />
        )}
        <div className="actions">
          <Button type="submit" busy={check.isPending} busyLabel="Checking…">
            Find company
          </Button>
          <ButtonLink look="secondary" to={paths.company}>
            Cancel
          </ButtonLink>
        </div>
      </Form>
    </Page>
  );
}

function Confirm({
  found,
  current,
  appoint: { busy, error, isUnclear },
  onSave,
}: {
  found: Found;
  current: Current;
  appoint: ReturnType<typeof useAppointment<AppointCompanyBody>>;
  onSave: () => void;
}) {
  const navigate = useNavigate();
  const people = usePeople().data;
  // The contact keeps their own access, even if the company chose them too.
  const leaving = people?.filter(
    ({ company, roles }) => company && !roles.some(({ role }) => role === "principal"),
  );
  return (
    <Form onSubmit={onSave}>
      <section className="section" aria-labelledby="company-name">
        <h2 id="company-name">{current ? "New company" : "Company to appoint"}</h2>
        <p className="big-number">{found.name}</p>
        <p className="quiet-text">Code {showCompanyCode(found.code)}</p>
        <Notice tone="warning">
          Two companies can have the same name. Go on only if {found.name} gave you this code
          itself.
        </Notice>
      </section>
      {current && (
        <section className="section" aria-labelledby="loses">
          <h2 id="loses">Loses access at once</h2>
          <p>
            {leaving?.length === 0 ? (
              `Nobody now, because ${current.name} hasn't chosen anyone else here. It can't choose people any more.`
            ) : (
              <>
                Everyone {current.name} chose
                {leaving && (
                  <>
                    : <strong>{listNames(leaving.map(({ fullName }) => fullName))}</strong>
                  </>
                )}
                .
              </>
            )}
          </p>
        </section>
      )}
      <section className="section" aria-labelledby="stays">
        <h2 id="stays">Stays until you end it</h2>
        <p>
          Guards, estate staff, committee members and managers with their own role here
          {current && `, even if ${current.name} added them`}. You'll check them next.
        </p>
      </section>
      <section className="section" aria-labelledby="next">
        <h2 id="next">What {found.name} can do</h2>
        <p>
          Its admin chooses who can open this estate as a manager. They'll see all its homes, people
          and history. Nobody can open it until they're chosen.
        </p>
      </section>
      {isUnclear ? <Notice tone="danger">{unclearMessage}</Notice> : <FormProblem error={error} />}
      <div className="actions">
        {isUnclear ? (
          <Button type="submit" busy={busy} busyLabel="Checking…">
            Check what was saved
          </Button>
        ) : (
          <>
            <Button type="submit" look={current ? "danger" : "primary"} busy={busy}>
              {current ? "Replace company" : "Appoint company"}
            </Button>
            <Button look="secondary" disabled={busy} onClick={() => navigate(-1)}>
              Change the code
            </Button>
          </>
        )}
      </div>
    </Form>
  );
}

/** An earlier try worked after all, or someone typed the code of the company already here. */
function AlreadyHere({ name, since }: { name: string; since: string | undefined }) {
  const paths = usePaths();
  return (
    <Page
      title={`${name} manages this estate now`}
      intro={`It was appointed${since ? ` on ${showDate(since)}` : " already"}, so there is nothing to change.`}
    >
      <div className="actions">
        <ButtonLink to={paths.reviewAccess}>Review access</ButtonLink>
        <ButtonLink look="secondary" to={paths.company}>
          Management company
        </ButtonLink>
      </div>
    </Page>
  );
}
