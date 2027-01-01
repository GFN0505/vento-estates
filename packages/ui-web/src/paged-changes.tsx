import { type QueryKey, useInfiniteQuery } from "@tanstack/react-query";
import { api } from "./api.ts";
import { Button } from "./button.tsx";
import { StackedList, StackedRow } from "./list.tsx";
import { FormProblem, Loaded } from "./page.tsx";
import { EmptyState } from "./states.tsx";
import { showDate, showTime } from "./words.ts";

/** What changed, who did it and when, newest first and a page at a time. */
export function PagedChanges<Entry extends { id: string; createdAt: string }>({
  queryKey,
  path,
  estateId,
  describe,
  who,
}: {
  queryKey: QueryKey;
  path: string;
  estateId?: string;
  describe: (entry: Entry) => string;
  who: (entry: Entry) => string;
}) {
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) =>
      api.get<{ entries: Entry[]; next: string | null }>(
        `${path}${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ""}`,
        estateId,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
  });
  const { isFetchNextPageError, isFetchingNextPage, hasNextPage } = query;
  return (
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
                <StackedRow key={entry.id} title={describe(entry)}>
                  <span>
                    {who(entry)}, {showDate(entry.createdAt)} at {showTime(entry.createdAt)}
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
  );
}
