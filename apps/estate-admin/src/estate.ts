import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Home, HomeAnswer, HomeList, MyEstate, RoleHolders } from "@vento-estates/contracts";
import { useRef } from "react";
import { useOutletContext } from "react-router";
import { ApiFailure, api } from "./api.ts";
import { pathsOf } from "./paths.ts";

/** The open estate. The server decides what it holds and what this person can do in it. */
export const useEstate = () => useOutletContext<MyEstate>();

export const usePaths = () => pathsOf(useEstate().id);

export function useHomes(enabled = true) {
  const { id } = useEstate();
  return useQuery({
    queryKey: [id, "homes"],
    queryFn: async () => (await api.get<HomeList>("/estate/homes", id)).homes,
    enabled,
  });
}

const homeKey = (estateId: string, homeId: string) => [estateId, "home", homeId];

export function useHome(homeId: string) {
  const { id } = useEstate();
  return useQuery({
    queryKey: homeKey(id, homeId),
    queryFn: async () =>
      (await api.get<HomeAnswer>(`/estate/homes/${encodeURIComponent(homeId)}`, id)).home,
  });
}

export function usePeople(enabled = true) {
  const { id } = useEstate();
  return useQuery({
    queryKey: [id, "people"],
    queryFn: async () => (await api.get<RoleHolders>("/estate/people", id)).people,
    enabled,
  });
}

/**
 * Saves one change at a time, so a double tap sends one request. Afterwards every screen of this
 * estate loads the latest. `done` runs only if the screen is still open.
 */
export function useChange<Input, Answer>(
  change: (input: Input, estateId: string) => Promise<Answer>,
) {
  const { id } = useEstate();
  const client = useQueryClient();
  const sending = useRef(false);
  const mutation = useMutation({
    mutationFn: (input: Input) => change(input, id),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: [id] });
    },
    onError: async (error) => {
      const code = error instanceof ApiFailure ? error.problem.code : undefined;
      if (code === "offline" || code === "signed_out" || code === "no_estate_access") return;
      const latest = client.invalidateQueries({ queryKey: [id] });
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
    send(input: Input, done?: (answer: Answer) => unknown) {
      if (sending.current) return;
      sending.current = true;
      mutation.mutate(input, { onSuccess: (answer) => done?.(answer) });
    },
  };
}

/**
 * A change to one home. The answer is the new home, so it shows at once, but only after `done`:
 * someone who just left the home would otherwise close the screen that is finishing the work.
 */
export function useHomeChange<Input>(
  homeId: string,
  change: (input: Input, path: string, estateId: string) => Promise<HomeAnswer>,
) {
  const client = useQueryClient();
  const { id } = useEstate();
  const { send, ...rest } = useChange((input: Input, estateId) =>
    change(input, `/estate/homes/${encodeURIComponent(homeId)}`, estateId),
  );
  return {
    ...rest,
    send: (input: Input, done?: (home: Home) => unknown) =>
      send(input, async ({ home }) => {
        await done?.(home);
        client.setQueryData<Home>(homeKey(id, homeId), home);
      }),
  };
}
