import { type QueryKey, useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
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
  // The button goes once the last page is here, so focus moves to the first row it brought.
  const [firstNew, setFirstNew] = useState<number>();
  const newRow = useRef<HTMLLIElement>(null);
  const waiting = useRef(false);
  const total = query.data?.pages.reduce((sum, { entries }) => sum + entries.length, 0) ?? 0;
  useEffect(() => {
    if (!waiting.current || hasNextPage || firstNew === undefined || total <= firstNew) return;
    waiting.current = false;
    newRow.current?.focus();
  }, [total, hasNextPage, firstNew]);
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
              {entries.map((entry, index) => (
                <StackedRow
                  key={entry.id}
                  title={describe(entry)}
                  ref={index === firstNew ? newRow : undefined}
                >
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
                  onClick={() => {
                    waiting.current = true;
                    setFirstNew(entries.length);
                    query.fetchNextPage();
                  }}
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
