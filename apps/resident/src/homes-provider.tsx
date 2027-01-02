import { useOnReturn, useSession } from "@vento-living/ui-mobile";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import { createHomes, type Homes } from "./homes.ts";
import type { OpenHome } from "./open-home.ts";

const HomesContext = createContext<Homes | undefined>(undefined);

/** Loads the latest whenever the person comes back to the app or gets internet again. */
export function HomesProvider({ children }: { children: ReactNode }) {
  const { state } = useSession();
  // The same object for as long as one person is signed in.
  const signedIn = state.status === "signed_in" ? state : undefined;
  const homes = useMemo(() => signedIn && createHomes(signedIn.api, signedIn.saved), [signedIn]);
  useEffect(() => {
    void homes?.start();
    return () => homes?.stop();
  }, [homes]);
  useOnReturn(() => {
    void homes?.chosen.get().home?.reload();
    // Even with a home open, because someone may have been given another.
    void homes?.reload();
  });
  return <HomesContext value={homes}>{children}</HomesContext>;
}

const nothing = { subscribe: () => () => {}, get: () => undefined };

/** The home that is open, if there is one. */
export function useOpenHome(): OpenHome | undefined {
  const { subscribe, get } = useContext(HomesContext)?.chosen ?? nothing;
  return useSyncExternalStore(subscribe, get)?.home;
}

export function useHomes() {
  const homes = useContext(HomesContext);
  if (!homes) throw new Error("Nobody is signed in");
  return {
    ...homes,
    list: useSyncExternalStore(homes.list.subscribe, homes.list.get),
    notice: useSyncExternalStore(homes.chosen.subscribe, homes.chosen.get).notice,
    seen: useSyncExternalStore(homes.seen.subscribe, homes.seen.get),
  };
}

/** For screens that only show while a home is open. */
export function useHome(open: OpenHome) {
  return {
    ...open,
    loaded: useSyncExternalStore(open.home.subscribe, open.home.get),
    ...useSyncExternalStore(open.status.subscribe, open.status.get),
  };
}
