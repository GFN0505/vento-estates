import type { CompanyAnswer, EndCompanyBody } from "@vento-estates/contracts";
import {
  Button,
  ButtonLink,
  ConfirmDialog,
  EmptyState,
  Loaded,
  messageOf,
  Page,
  StackedList,
  StackedRow,
  showDate,
  useDialogs,
  useGone,
} from "@vento-estates/ui-web";
import { useNavigate } from "react-router";
import { unclearMessage, useAppointment } from "../appointment.ts";
import { useAppointedCompany, usePaths, usePeople } from "../estate.ts";

type Appointed = NonNullable<CompanyAnswer["current"]>;

export function ManagementCompany() {
  const paths = usePaths();
  const query = useAppointedCompany();
  const { dialog, banner, open, close, closeAsGone } = useDialogs<Appointed>();
  return (
    <Page
      title="Management company"
      back={{ to: paths.overview, label: "Overview" }}
      intro="The company that runs this estate for you, if you use one. You can replace it or end it here."
    >
      {banner}
      <Loaded query={query}>
        {(current) => (
          <>
            {current ? (
              <AppointedCompany current={current} onEnd={() => open(current)} />
            ) : (
              <EmptyState
                title="No company is appointed"
                action={<ButtonLink to={paths.changeCompany}>Appoint a company</ButtonLink>}
              >
                If a company runs this estate, ask it for its code. Once you appoint it, its admin
                chooses who can open the estate.
              </EmptyState>
            )}
            {dialog && (
              <EndDialog
                ending={dialog}
                isGone={current?.id !== dialog.id}
                onClose={close}
                onGone={closeAsGone}
              />
            )}
          </>
        )}
      </Loaded>
      <StackedList label="Access">
        <StackedRow to={paths.reviewAccess} title="Review access">
          Check who still has a role here
        </StackedRow>
      </StackedList>
    </Page>
  );
}

function AppointedCompany({ current, onEnd }: { current: Appointed; onEnd: () => void }) {
  const paths = usePaths();
  const people = usePeople();
  return (
    <>
      <StackedList label="Company now">
        <StackedRow title={current.name}>Since {showDate(current.since)}</StackedRow>
      </StackedList>
      <section className="section" aria-labelledby="chosen">
        <h2 id="chosen">People it has chosen</h2>
        <Loaded query={people}>
          {(all) => {
            const chosen = all.filter(({ company }) => company);
            return chosen.length > 0 ? (
              <>
                <StackedList label="People it has chosen">
                  {chosen.map(({ id, fullName }) => (
                    <StackedRow key={id} title={fullName}>
                      Estate manager
                    </StackedRow>
                  ))}
                </StackedList>
                <p className="quiet-text">
                  To stop one of them, ask the company. To stop all of them, replace the company or
                  end its appointment.
                </p>
              </>
            ) : (
              <EmptyState title="Nobody yet">
                Ask the company's admin to choose who can open this estate.
              </EmptyState>
            );
          }}
        </Loaded>
      </section>
      <div className="actions">
        <ButtonLink to={paths.changeCompany}>Replace company</ButtonLink>
        <Button look="secondary" onClick={onEnd}>
          End appointment
        </Button>
      </div>
    </>
  );
}

function EndDialog({
  ending,
  isGone,
  onClose,
  onGone,
}: {
  ending: Appointed;
  isGone: boolean;
  onClose: () => void;
  onGone: () => void;
}) {
  const navigate = useNavigate();
  const paths = usePaths();
  const { busy, error, isUnclear, save, look } = useAppointment<EndCompanyBody>(
    "/estate/company/end",
    (now) => now === null,
  );
  useGone(error, isGone, onGone);
  const done = () =>
    navigate(paths.reviewAccess, {
      state: {
        notice: `${ending.name} no longer manages this estate. Check who still has a role here.`,
      },
    });
  return (
    <ConfirmDialog
      title={`End the appointment of ${ending.name}?`}
      confirmLabel={isUnclear ? "Check what was saved" : "End appointment"}
      look={isUnclear ? "primary" : "danger"}
      busy={busy}
      error={isUnclear ? unclearMessage : messageOf(error)}
      onConfirm={() => (isUnclear ? look(done) : save({ currentId: ending.id }, done))}
      onClose={onClose}
    >
      <p>
        <strong>Everyone {ending.name} chose loses access to this estate at once.</strong> History
        stays.
      </p>
      <p>
        Guards, staff and anyone else with their own role here stay until you end them. You'll check
        them next.
      </p>
      <p>Unless someone here has the manager role, the estate will have no manager.</p>
    </ConfirmDialog>
  );
}
