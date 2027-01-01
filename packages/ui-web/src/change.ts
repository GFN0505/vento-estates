import { type QueryKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ApiFailure } from "./api.ts";

/**
 * Saves one change at a time, so a double tap sends one request. Afterwards every screen whose
 * data starts with `affects` loads the latest: an estate's id, or nothing for all of them.
 * `done` runs only if the screen is still open.
 */
export function useChange<Input, Answer>(
  change: (input: Input) => Promise<Answer>,
  affects: QueryKey = [],
) {
  const client = useQueryClient();
  const sending = useRef(false);
  const [maybeSaved, setMaybeSaved] = useState(false);
  const mutation = useMutation({
    mutationFn: change,
    onSuccess: () => {
      setMaybeSaved(false);
      void client.invalidateQueries({ queryKey: affects });
    },
    onError: async (error) => {
      const code = error instanceof ApiFailure ? error.problem.code : undefined;
      if (code === "unreachable") setMaybeSaved(true);
      if (code === "offline" || code === "signed_out" || code === "no_estate_access") return;
      const latest = client.invalidateQueries({ queryKey: affects });
      // Stay busy until the new version is here, or the next try would fail as well.
      if (code === "changed") await latest;
    },
    onSettled: () => {
      sending.current = false;
    },
  });
  return {
    busy: mutation.isPending,
    error: mutation.error,
    reset: mutation.reset,
    /** An earlier try got no answer, and none has worked since. It may have been saved. */
    maybeSaved,
    send(input: Input, done?: (answer: Answer) => unknown) {
      if (sending.current) return;
      sending.current = true;
      mutation.mutate(input, { onSuccess: (answer) => done?.(answer) });
    },
  };
}
