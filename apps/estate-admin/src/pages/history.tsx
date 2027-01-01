import type { HistoryEntry } from "@vento-estates/contracts";
import { Page, PagedChanges } from "@vento-estates/ui-web";
import { useEstate } from "../estate.ts";
import { describeEntry } from "../words.ts";

export function History() {
  const { id } = useEstate();
  return (
    <Page title="History" intro="Every change to this estate. Nothing here can be edited.">
      <PagedChanges<HistoryEntry>
        queryKey={[id, "history"]}
        path="/estate/audit"
        estateId={id}
        describe={describeEntry}
        who={({ actorName }) => actorName ?? "Platform staff"}
      />
    </Page>
  );
}
