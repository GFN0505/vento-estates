import { brand } from "@vento-estates/config/brand";
import { AppShell, Button, ButtonLink, EmptyState } from "@vento-estates/ui-web";
import { Page } from "../parts.tsx";

/** For an address inside an estate, where the header and sections are already showing. */
export function NotFoundHere() {
  return (
    <Page title="We couldn't find that page" intro="The link may be wrong or out of date.">
      <div className="actions">
        <ButtonLink to="/estates">Go to your estates</ButtonLink>
      </div>
    </Page>
  );
}

export function NotFound() {
  return (
    <AppShell brand={brand.displayName}>
      <NotFoundHere />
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
