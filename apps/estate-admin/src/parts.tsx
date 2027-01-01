import { brand } from "@vento-estates/config/brand";
import { type EstateRole, normalisePhone } from "@vento-estates/domain";
import {
  Button,
  ConfirmDialog,
  ErrorState,
  Field,
  Loading,
  Notice,
  PageHeader,
} from "@vento-estates/ui-web";
import { type ComponentProps, type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { api, messageOf, problemOf } from "./api.ts";
import { useChange } from "./estate.ts";

export function Page({
  children,
  ...header
}: ComponentProps<typeof PageHeader> & { children: ReactNode }) {
  return (
    <>
      <title>{`${header.title} · ${brand.displayName}`}</title>
      <PageHeader {...header} />
      {children}
    </>
  );
}

/** Loading, failed, or the data. If only a refresh failed, what we had stays with a warning. */
export function Loaded<T>({
  query,
  children,
}: {
  query: { data: T | undefined; error: unknown; refetch: () => unknown };
  children: (data: T) => ReactNode;
}) {
  const problem = problemOf(query.error);
  const final = problem?.code === "not_found" || problem?.code === "not_allowed";
  if (problem && (final || query.data === undefined)) {
    return (
      <ErrorState
        {...(problem.code === "not_found" ? { title: "We couldn't find this" } : {})}
        {...(problem.code === "not_allowed" ? { title: "You can't open this" } : {})}
        message={
          problem.code === "not_found"
            ? "It may have moved, or the link may be wrong."
            : problem.message
        }
        onRetry={final ? undefined : () => query.refetch()}
      />
    );
  }
  if (query.data === undefined) return <Loading />;
  return (
    <>
      {problem && (
        <Notice tone="warning">
          These details may be out of date. {problem.message}{" "}
          <Button look="quiet" onClick={() => query.refetch()}>
            Try again
          </Button>
        </Notice>
      )}
      {children(query.data)}
    </>
  );
}

export function FormProblem({ error }: { error: unknown }) {
  const message = messageOf(error);
  return message ? <Notice tone="danger">{message}</Notice> : null;
}

/**
 * A message the last screen left for this one, such as "Ada Obi was added." It is taken out of
 * the browser's history once read, so it doesn't come back on reload or Back.
 */
export function usePassedNotice(): string | undefined {
  const { state, pathname } = useLocation();
  const navigate = useNavigate();
  const [notice] = useState(() => {
    const passed = state && typeof state === "object" && "notice" in state ? state.notice : null;
    return typeof passed === "string" ? passed : undefined;
  });
  useEffect(() => {
    if (state) navigate(pathname, { replace: true, state: null, preventScrollReset: true });
  }, [state, pathname, navigate]);
  return notice;
}

/** One open dialog and the message about the last change. A new change clears the old message. */
export function useDialogs<Dialog>() {
  const passed = usePassedNotice();
  const [notice, setNotice] = useState<{ tone: "good" | "warning"; text: string } | undefined>(
    passed ? { tone: "good", text: passed } : undefined,
  );
  const [dialog, setDialog] = useState<Dialog>();
  return {
    dialog,
    banner: notice && <Notice tone={notice.tone}>{notice.text}</Notice>,
    clear: () => setNotice(undefined),
    say: (text: string) => setNotice({ tone: "good", text }),
    open(next: Dialog) {
      setNotice(undefined);
      setDialog(next);
    },
    close(saved?: string) {
      setDialog(undefined);
      if (saved) setNotice({ tone: "good", text: saved });
    },
    closeAsGone() {
      setDialog(undefined);
      setNotice({
        tone: "warning",
        text: "Someone else already changed this. Here are the latest details.",
      });
    },
  };
}

/** Closes a dialog when someone else's change left it nothing to act on. */
export function useGone(error: unknown, isGone: boolean, closeAsGone: () => void) {
  const close = useEffectEvent(closeAsGone);
  const gone = isGone && problemOf(error)?.code === "changed";
  useEffect(() => {
    if (gone) close();
  }, [gone]);
}

export const phoneError = (phone: string) =>
  normalisePhone(phone) ? undefined : "Enter a full phone number, such as 0803 123 4567.";

/** The number is saved here under another name. It catches a mistyped number. */
export function SamePersonDialog({
  typedName,
  saved,
  busy,
  onConfirm,
  onClose,
}: {
  typedName: string;
  saved: { fullName: string };
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <ConfirmDialog
      title={`This number belongs to ${saved.fullName}. Add them?`}
      look="primary"
      confirmLabel={`Add ${saved.fullName}`}
      cancelLabel="Change the details"
      busy={busy}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p>
        You typed {typedName}. If that is someone else, go back and check the phone number. Nothing
        has been saved yet.
      </p>
    </ConfirmDialog>
  );
}

/**
 * Whether to offer a name correction, as far as this page can tell. Nobody can correct their own
 * name, and a manager can't correct the contact, managers or committee. The server also knows
 * who held a role before, and refuses those.
 */
export function mayCorrectName(
  mine: readonly EstateRole[],
  theirs: readonly EstateRole[],
): boolean {
  if (mine.includes("principal")) return !theirs.includes("principal");
  return (
    mine.includes("manager") &&
    !theirs.some((role) => role === "principal" || role === "manager" || role === "committee")
  );
}

/**
 * Phone numbers can't be changed, because a new number would hand over access. Pass the latest
 * `person`, so a second try after someone else's correction sends the name now on screen.
 */
export function CorrectNameDialog({
  person,
  onClose,
}: {
  person: { personId: string; fullName: string };
  onClose: (notice?: string) => void;
}) {
  const [fullName, setFullName] = useState(person.fullName);
  const [missing, setMissing] = useState(false);
  const { busy, error, send } = useChange((name: string, estateId) =>
    api.patch(
      `/estate/people/${person.personId}`,
      { fullName: name, previousName: person.fullName },
      estateId,
    ),
  );
  return (
    <ConfirmDialog
      title={`Correct the name of ${person.fullName}`}
      look="primary"
      confirmLabel="Save name"
      busy={busy}
      error={
        problemOf(error)?.code === "not_allowed"
          ? "You can't correct this name. Nobody can correct their own, and only the estate owner contact can correct someone who is or was a manager or committee member."
          : messageOf(error)
      }
      onConfirm={() => {
        const name = fullName.trim();
        setMissing(!name);
        if (name) send(name, () => onClose(`Name saved as ${name}.`));
      }}
      onClose={() => onClose()}
    >
      <Field
        label="Full name"
        hint="To change a phone number, end this person's access and add the new number."
        value={fullName}
        onValue={setFullName}
        maxLength={120}
        autoComplete="off"
        error={missing ? "Enter a name." : undefined}
      />
    </ConfirmDialog>
  );
}
