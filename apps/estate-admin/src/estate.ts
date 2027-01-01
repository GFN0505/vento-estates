import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AccessReview,
  CompanyAnswer,
  Home,
  HomeAnswer,
  HomeList,
  OpenEstate,
  RoleHolders,
} from "@vento-living/contracts";
import { api, useChange as useSharedChange } from "@vento-living/ui-web";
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
