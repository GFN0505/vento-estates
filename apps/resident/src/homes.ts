import type { Housemate, MyHome, MyHomes } from "@vento-living/contracts";
import { type Api, createLoader, createStore, type Saved } from "@vento-living/ui-mobile";
import { createOpenHome, type LastChange, type OpenHome, type Place } from "./open-home.ts";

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

const aboutLastChange: Record<LastChange, string> = {
  none: "",
  refused: " Your last change wasn't saved.",
  unclear: " We can't tell if your last change was saved.",
};

/**
 * Everything for one signed-in person. Made again for the next one. Nothing happens before `start`
 * or after `stop`, whatever answers still come. It can be started again, as React does in
 * development.
 */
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
  /** Goes up with each start. Work from an older one stops when it sees another number. */
  let starts = 0;
  let running: number | undefined;

  async function reload() {
    const mine = running;
    if (mine === undefined) return;
    const isHere = await list.reload();
    if (mine !== running) return;
    const { data } = list.get();
    if (!isHere || !data || !mayOpen || chosen.get().home) return;
    const place = homeToOpen(data, last);
    if (place) choose(place);
  }

  function choose(place: Place) {
    if (running === undefined) return;
    last = nameOf(place);
    saved.write(savedKeys.lastHome, last).catch(() => {});
    const home = createOpenHome({
      api,
      place,
      onAccessLost: (lastChange) => lose(home, lastChange),
    });
    chosen.set({ home, notice: undefined });
    void home.reload();
  }

  /** The server said no to this home. The others are still theirs. */
  function lose(home: OpenHome, lastChange: LastChange) {
    if (running === undefined || chosen.get().home !== home) return;
    mayOpen = false;
    last = null;
    saved.remove(savedKeys.lastHome).catch(() => {});
    const { data } = list.get();
    if (data) {
      list.replace({
        ...data,
        homes: data.homes.filter((each) => nameOf(each) !== nameOf(home.place)),
      });
    }
    chosen.set({
      home: undefined,
      notice: `You no longer have access to ${home.place.label}. If this is a mistake, ask your estate's manager.${aboutLastChange[lastChange]}`,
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
      const mine = ++starts;
      running = mine;
      const [lastHome, estateAdded] = await Promise.all(
        [savedKeys.lastHome, savedKeys.estateAdded].map((key) => saved.read(key).catch(() => null)),
      );
      if (mine !== running) return;
      last = lastHome ?? null;
      seen.set(parseSeen(estateAdded ?? null));
      await reload();
    },
    stop() {
      running = undefined;
    },
    chooseAnother() {
      if (running === undefined) return;
      mayOpen = false;
      chosen.set({ home: undefined, notice: undefined });
      void reload();
    },
    /** They have read about these people. */
    markSeen(homeId: string, people: readonly Housemate[]) {
      if (running === undefined) return;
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
