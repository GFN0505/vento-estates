import { brand } from "@vento-estates/config/brand";
import { AppShell, ButtonLink, Page } from "@vento-estates/ui-web";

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
