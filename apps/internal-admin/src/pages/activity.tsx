import type { ActivityEntry } from "@vento-living/contracts";
import { Page, PagedChanges } from "@vento-living/ui-web";
import { keys } from "../data.ts";
import { describeActivity, whoDidIt } from "../words.ts";

export function Activity() {
  return (
    <Page title="Activity" intro="Everything our staff have done here. Nothing can be edited.">
      <PagedChanges<ActivityEntry>
        queryKey={keys.activity}
        path="/activity"
        describe={describeActivity}
        who={whoDidIt}
      />
    </Page>
  );
}
