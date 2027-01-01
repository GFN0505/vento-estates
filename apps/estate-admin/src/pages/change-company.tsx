import { useMutation } from "@tanstack/react-query";
import type {
  AppointCompanyBody,
  CheckCompanyBody,
  CompanyAnswer,
  CompanyFound,
} from "@vento-living/contracts";
import { normaliseCompanyCode, showCompanyCode } from "@vento-living/domain";
import {
  api,
  Button,
  ButtonLink,
  Field,
  Form,
  FormProblem,
  Loaded,
  Notice,
  Page,
  problemOf,
  showDate,
} from "@vento-living/ui-web";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { unclearMessage, useAppointment } from "../appointment.ts";
import { useAppointedCompany, useEstate, usePaths } from "../estate.ts";
import { KeepsAccess, LosesAccess, useLeaving } from "../leaving.tsx";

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
        query={query}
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
        notice: `${found.name} now manages this estate. Check who still has a role here.`,
      },
    });
  return (
    <Page
      title="Check the company"
      intro={appoint.isUnclear ? undefined : "Nothing has changed yet."}
    >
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
  query,
  code,
  setCode,
  onFound,
}: {
  query: ReturnType<typeof useAppointedCompany>;
  code: string;
  setCode: (code: string) => void;
  onFound: (found: Found) => void;
}) {
  const { id } = useEstate();
  const current = query.data;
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
      title={
        current === undefined
          ? "Appoint or replace a company"
          : current
            ? `Replace ${current.name}`
            : "Appoint a company"
      }
      back={{ to: paths.company, label: "Management company" }}
      intro="You'll see the company's name before anything changes."
    >
      <Loaded query={query}>
        {() => (
          <Form
            onSubmit={() => {
              setChecked(true);
              if (!saved || check.isPending) return;
              check.mutate(
                { code: saved },
                {
                  onSuccess: ({ company }) =>
                    onFound({
                      ...company,
                      code: saved,
                      wasHere: company.id === current?.companyId,
                    }),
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
                We couldn't check the code. Nothing has changed. Check your internet, then try
                again.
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
        )}
      </Loaded>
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
  const leaving = useLeaving();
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
          <h2 id="loses">Loses access straight away</h2>
          <LosesAccess company={current.name} {...leaving} />
        </section>
      )}
      {current && (
        <section className="section" aria-labelledby="stays">
          <h2 id="stays">Stays until you end it</h2>
          <KeepsAccess company={current.name} {...leaving} />
        </section>
      )}
      {!current && (
        <section className="section" aria-labelledby="stays">
          <h2 id="stays">Nobody loses access</h2>
          <p>Everyone with a role here keeps it until you end it. You'll check them next.</p>
        </section>
      )}
      <section className="section" aria-labelledby="next">
        <h2 id="next">What {found.name} can do</h2>
        <p>
          Its admin chooses who can open this estate as a manager. They'll see all its homes, people
          and history. Nobody from {found.name} can open it until they're chosen.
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
