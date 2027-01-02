import type { Housemate, MyHome, MyHomes } from "@vento-living/contracts";
import { type Api, createLoader, createStore, type Saved } from "@vento-living/ui-mobile";
import { createOpenHome, type OpenHome, type Place } from "./open-home.ts";

/** With the session token, all that the app saves on the phone. */
export const savedKeys = { lastHome: "last-home", estateAdded: "estate-added" } as const;

const nameOf = ({ estateId, homeId }: Place) => `${estateId}/${homeId}`;

/** The home to open without asking, if it is clear which. */
export function homeToOpen({ homes, incomplete }: MyHomes, last: string | null) {
  // With some missing, one home may not be the only one.
  const only = homes.length === 1 && !incomplete ? homes[0] : undefined;
  return homes.find((home) => nameOf(home) === last) ?? only;
}

/** Until when the person has seen whom the estate added, for each home. */
type Seen = Record<string, string>;
function parseSeen(text: string | null): Seen {
  try {
    const value: unknown = JSON.parse(text || "{}");
    return value && typeof value === "object" ? (value as Seen) : {};
  } catch {
    return {};
  }
}

/** Everything for one signed-in person. Made again for the next one. */
export function createHomes(api: Api, saved: Saved) {
  const list = createLoader(() => api.get<MyHomes>("/me/homes"));
  const chosen = createStore<{ home: OpenHome | undefined; notice: string | undefined }>({
    home: undefined,
    notice: undefined,
  });
  /** Undefined until it has been read, so nobody is told twice. */
  const seen = createStore<Seen | undefined>(undefined);
  let last: string | null = null;
  /** Not after someone asked to choose, or lost the home they had open. */
  let mayOpen = true;

  async function reload() {
    const isHere = await list.reload();
    const { data } = list.get();
    if (!isHere || !data || !mayOpen || chosen.get().home) return;
    const place = homeToOpen(data, last);
    if (place) choose(place);
  }

  function choose(place: Place) {
    last = nameOf(place);
    saved.write(savedKeys.lastHome, last).catch(() => {});
    const home = createOpenHome({
      api,
      place,
      onAccessLost: (maybeSaved) => lose(home, maybeSaved),
    });
    chosen.set({ home, notice: undefined });
    void home.reload();
  }

  /** The server said no to this home. The others are still theirs. */
  function lose(home: OpenHome, maybeSaved: boolean) {
    if (chosen.get().home !== home) return;
    mayOpen = false;
    last = null;
    saved.remove(savedKeys.lastHome).catch(() => {});
    const { data } = list.get();
    if (data) {
      list.replace({ ...data, homes: data.homes.filter((each) => each !== home.place) });
    }
    chosen.set({
      home: undefined,
      notice: `You no longer have access to ${home.place.label}, so we closed it.${
        maybeSaved ? "" : " Nothing was saved."
      }`,
    });
    void reload();
  }

  return {
    list,
    chosen,
    seen,
    reload,
    choose,
    async start() {
      const [lastHome, estateAdded] = await Promise.all(
        [savedKeys.lastHome, savedKeys.estateAdded].map((key) => saved.read(key).catch(() => null)),
      );
      last = lastHome ?? null;
      seen.set(parseSeen(estateAdded ?? null));
      await reload();
    },
    chooseAnother() {
      mayOpen = false;
      chosen.set({ home: undefined, notice: undefined });
      void reload();
    },
    /** They have read about these people. */
    markSeen(homeId: string, people: readonly Housemate[]) {
      const latest =
        people
          .map(({ since }) => since)
          .sort()
          .at(-1) ?? "";
      const next = { ...seen.get(), [homeId]: latest };
      seen.set(next);
      saved.write(savedKeys.estateAdded, JSON.stringify(next)).catch(() => {});
    },
  };
}
export type Homes = ReturnType<typeof createHomes>;

/** People the estate added since this person last tapped "Got it". */
export const addedByEstate = ({ id, people }: MyHome, seen: Seen | undefined) =>
  seen
    ? people.filter(({ addedByEstate, since }) => addedByEstate && since > (seen[id] ?? ""))
    : [];
