import { brand } from "@vento-living/config/brand";
import { type ComponentProps, type ReactNode, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { messageOf, problemOf } from "./api.ts";
import { AppShell, PageHeader } from "./app-shell.tsx";
import { Button } from "./button.tsx";
import { EmptyState, ErrorState, Loading, Notice } from "./states.tsx";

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
  asPage = false,
  failedTitle = "We couldn't load this",
  children,
}: {
  query: { data: T | undefined; error: unknown; refetch: () => unknown };
  /** When there is no page heading yet, so a failure brings its own. */
  asPage?: boolean;
  /** Where several things load on one page, say which one failed. */
  failedTitle?: string;
  children: (data: T) => ReactNode;
}) {
  const problem = problemOf(query.error);
  const final = problem?.code === "not_found" || problem?.code === "not_allowed";
  if (problem && (final || query.data === undefined)) {
    const title =
      problem.code === "not_found"
        ? "We couldn't find this"
        : problem.code === "not_allowed"
          ? "You can't open this"
          : failedTitle;
    const message =
      problem.code === "not_found"
        ? "It may have moved, or the link may be wrong."
        : problem.message;
    const onRetry = final ? undefined : () => query.refetch();
    if (!asPage) return <ErrorState title={title} message={message} onRetry={onRetry} />;
    return (
      <Page title={title} intro={message}>
        {onRetry && (
          <div className="actions">
            <Button look="secondary" onClick={onRetry}>
              Try again
            </Button>
          </div>
        )}
      </Page>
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

/** What went wrong. `message` replaces the usual words where this screen can say it better. */
export function FormProblem({
  error,
  message: better,
}: {
  error: unknown;
  message?: string | undefined;
}) {
  const message = messageOf(error) && (better ?? messageOf(error));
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

/** Shown when a screen breaks. Nothing about the fault is shown or sent. */
export function Crashed() {
  return (
    <AppShell>
      <EmptyState
        title="Something went wrong on this page"
        action={<Button onClick={() => window.location.reload()}>Load the page again</Button>}
      >
        Anything you already saved is safe.
      </EmptyState>
    </AppShell>
  );
}
