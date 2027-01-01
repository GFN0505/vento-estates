import { brand } from "@vento-estates/config/brand";
import { AppShell, Button, ButtonLink, EmptyState } from "@vento-estates/ui-web";

export function NotFound() {
  return (
    <AppShell brand={brand.displayName}>
      <EmptyState
        title="We couldn't find that page"
        action={<ButtonLink to="/estates">Go to your estates</ButtonLink>}
      >
        The link may be wrong or out of date.
      </EmptyState>
    </AppShell>
  );
}

/** Shown when a screen breaks. Nothing about the fault is shown or sent. */
export function Crashed() {
  return (
    <AppShell brand={brand.displayName}>
      <EmptyState
        title="Something went wrong on this page"
        action={<Button onClick={() => window.location.reload()}>Load the page again</Button>}
      >
        Anything you already saved is safe.
      </EmptyState>
    </AppShell>
  );
}
