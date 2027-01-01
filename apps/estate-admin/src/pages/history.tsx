import { useInfiniteQuery } from "@tanstack/react-query";
import type { HistoryPage } from "@vento-estates/contracts";
import { Button, EmptyState, StackedList, StackedRow } from "@vento-estates/ui-web";
import { api } from "../api.ts";
import { useEstate } from "../estate.ts";
import { FormProblem, Loaded, Page } from "../parts.tsx";
import { describeEntry, showDate, showTime } from "../words.ts";

export function History() {
  const { id } = useEstate();
  const query = useInfiniteQuery({
    queryKey: [id, "history"],
    queryFn: ({ pageParam }) =>
      api.get<HistoryPage>(
        `/estate/audit${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ""}`,
        id,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
  });
  const { isFetchNextPageError, isFetchingNextPage, hasNextPage } = query;
  return (
    <Page title="History" intro="Every change to this estate. Nothing here can be edited.">
      <Loaded query={{ ...query, error: isFetchNextPageError ? null : query.error }}>
        {({ pages }) => {
          const entries = pages.flatMap((page) => page.entries);
          if (entries.length === 0) {
            return <EmptyState title="No changes yet">Changes will show here.</EmptyState>;
          }
          return (
            <>
              <StackedList label="Changes, newest first">
                {entries.map((entry) => (
                  <StackedRow key={entry.id} title={describeEntry(entry)}>
                    <span>
                      {entry.actorName ?? "Platform staff"}, {showDate(entry.createdAt)} at{" "}
                      {showTime(entry.createdAt)}
                    </span>
                  </StackedRow>
                ))}
              </StackedList>
              {isFetchNextPageError && <FormProblem error={query.error} />}
              {hasNextPage && (
                <div className="actions">
                  <Button
                    look="secondary"
                    busy={isFetchingNextPage}
                    busyLabel="Loading…"
                    onClick={() => query.fetchNextPage()}
                  >
                    Show older changes
                  </Button>
                </div>
              )}
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}
