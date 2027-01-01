import { ButtonLink, Page } from "@vento-estates/ui-web";
import { paths } from "../paths.ts";

export function NotFound() {
  return (
    <Page title="We couldn't find that page" intro="The link may be wrong or out of date.">
      <div className="actions">
        <ButtonLink to={paths.estates}>Go to estates</ButtonLink>
      </div>
    </Page>
  );
}
