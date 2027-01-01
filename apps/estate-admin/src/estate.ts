import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AccessReview,
  CheckHomesBody,
  CompanyAnswer,
  Home,
  HomeAnswer,
  HomeList,
  HomesToCheck,
  OpenEstate,
  RoleHolders,
} from "@vento-living/contracts";
import { api, useChange as useSharedChange } from "@vento-living/ui-web";
import { useState } from "react";
import { useOutletContext } from "react-router";
import { pathsOf } from "./paths.ts";

/** The open estate. The server decides what it holds and what this person can do in it. */
export const useEstate = () => useOutletContext<OpenEstate>();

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

export const peopleKey = (estateId: string) => [estateId, "people"];

export function usePeople(enabled = true) {
  const { id } = useEstate();
  return useQuery({
    queryKey: peopleKey(id),
    queryFn: async () => (await api.get<RoleHolders>("/estate/people", id)).people,
    enabled,
  });
}

export const companyKey = (estateId: string) => [estateId, "company"];

/** The management company here now, or null. Only for the contact. */
export function useAppointedCompany(enabled = true) {
  const { id } = useEstate();
  return useQuery({
    queryKey: companyKey(id),
    queryFn: async () => (await api.get<CompanyAnswer>("/estate/company", id)).current,
    enabled,
  });
}

/** Only for the contact. */
export function useAccessReview() {
  const { id } = useEstate();
  return useQuery({
    queryKey: [id, "access-review"],
    queryFn: () => api.get<AccessReview>("/estate/access-review", id),
  });
}

const homesToCheckPath = (limit: number) => `/estate/homes-to-check?limit=${limit}`;

/** How many homes to check there are. Only for the contact and managers. */
export function useHomesToCheckCount() {
  const { id } = useEstate();
  return useQuery({
    queryKey: [id, "homes-to-check", "count"],
    queryFn: async () => (await api.get<HomesToCheck>(homesToCheckPath(0), id)).total,
  });
}

/** What the server gives at most, and how many more each tap asks for. */
const mostShown = 1_000;
const step = 100;
type CheckView = {
  limit: number;
  /** What each home showed when it was ticked, or when a check of it was refused as changed. */
  ticks: Record<string, string>;
};
const firstView: CheckView = { limit: step, ticks: {} };

/**
 * The homes to check, and what is ticked. Ticks and length are kept beside the list, so opening
 * a home and coming back loses neither. They go with the estate's other data.
 */
export function useHomesToCheck() {
  const client = useQueryClient();
  const { id } = useEstate();
  const listKey = [id, "homes-to-check", "list"];
  const viewKey = [id, "homes-to-check", "view"];
  const savedView = () => client.getQueryData<CheckView>(viewKey) ?? firstView;
  // Shown from here, because the cache tells the screen a moment late and a tick would flicker.
  const [view, setView] = useState(savedView);
  const changeView = (change: (view: CheckView) => Partial<CheckView>) => {
    const now = savedView();
    const next = { ...now, ...change(now) };
    // Nothing watches it, so it would otherwise be dropped after five minutes in a home.
    client.setQueryDefaults(viewKey, { gcTime: Number.POSITIVE_INFINITY });
    client.setQueryData(viewKey, next);
    setView(next);
  };
  const query = useQuery({
    queryKey: listKey,
    queryFn: () => api.get<HomesToCheck>(homesToCheckPath(savedView().limit), id),
  });
  const change = useChange((homes: CheckHomesBody["homes"], estateId) =>
    api.post<void>("/estate/homes-to-check/check", { homes } satisfies CheckHomesBody, estateId),
  );
  const shown = query.data?.homes.length ?? 0;
  const total = query.data?.total ?? 0;
  return {
    query,
    ticks: view.ticks,
    setTick: (homeId: string, seen: string | undefined) =>
      changeView(({ ticks: { [homeId]: _old, ...others } }) => ({
        ticks: seen === undefined ? others : { ...others, [homeId]: seen },
      })),
    canShowMore: shown < total && shown < mostShown,
    showMore() {
      // After a failure, ask for the same again.
      if (shown >= view.limit) {
        changeView(({ limit }) => ({ limit: Math.min(limit + step, mostShown) }));
      }
      return query.refetch();
    },
    /** What is known now, which the screen may show a moment later. */
    latest: () => client.getQueryData<HomesToCheck>(listKey),
    /** False when the last try to load the list failed. */
    isLatest: () => !client.getQueryState(listKey)?.error,
    check: {
      busy: change.busy,
      maybeSaved: change.maybeSaved,
      send: (homes: CheckHomesBody["homes"], done: () => void, failed: (error: unknown) => void) =>
        change.send(
          homes,
          () => {
            const checked = new Set(homes.map(({ homeId }) => homeId));
            changeView(({ ticks }) => ({
              ticks: Object.fromEntries(Object.entries(ticks).filter(([key]) => !checked.has(key))),
            }));
            // Off the screen at once, so nobody checks them twice while the new list loads.
            client.setQueryData<HomesToCheck>(
              listKey,
              (list) =>
                list && {
                  total: list.total - list.homes.filter(({ homeId }) => checked.has(homeId)).length,
                  homes: list.homes.filter(({ homeId }) => !checked.has(homeId)),
                },
            );
            done();
          },
          failed,
        ),
    },
  };
}

/** Saves one change, then every screen of this estate loads the latest. */
export function useChange<Input, Answer>(
  change: (input: Input, estateId: string) => Promise<Answer>,
) {
  const { id } = useEstate();
  return useSharedChange((input: Input) => change(input, id), [id]);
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
