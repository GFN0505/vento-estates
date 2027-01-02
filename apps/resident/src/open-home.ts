import type { Housemate, MyHome, MyHomeAnswer, MyHomes } from "@vento-living/contracts";
import {
  type Api,
  codeOf,
  createLoader,
  createStore,
  type Message,
  messageOf,
} from "@vento-living/ui-mobile";

export type Place = MyHomes["homes"][number];

export type Saving =
  { what: "add" } | { what: "remove"; id: string } | { what: "gate"; id: string; on: boolean };

type Change = {
  saving: Saving;
  send: (path: string, estateId: string) => Promise<MyHomeAnswer>;
  /** Whether the change is there, for when its answer was lost. */
  isThere: (home: MyHome) => boolean;
  words: {
    saved?: string;
    /** The answer was lost, and we couldn't look. */
    unclear: string;
    /** The answer was lost, and the home doesn't have it. */
    notThere: string;
  };
  /** Better words for a refusal, once the latest home is here. */
  explain?: (code: string | undefined, home: MyHome | undefined) => string | undefined;
};

export type HomeStatus = {
  saving: Saving | undefined;
  message: Message | undefined;
  /** Its answer was lost. Nothing else may be changed until the home has been loaded again. */
  lost: Change | undefined;
  /** What went wrong makes sense only beside the people who are in the home. */
  seePeople: boolean;
};

const isAccessLost = (error: unknown) =>
  ["no_home_access", "no_estate_access"].includes(codeOf(error) ?? "");
/** Nothing in the home can be different, so there is nothing to load again. */
const homeIsTheSame = new Set<string | undefined>([
  "offline",
  "busy",
  "invalid_input",
  "own_number",
  "too_many_tries",
]);

/** The home on the screen: what is in it, and one change at a time. */
export function createOpenHome({
  api,
  place,
  onAccessLost,
}: {
  api: Api;
  place: Place;
  /** `maybeSaved` is true if the answer to their last change never came. */
  onAccessLost: (maybeSaved: boolean) => void;
}) {
  const path = `/estate/my-homes/${place.homeId}`;
  const status = createStore<HomeStatus>({
    saving: undefined,
    message: undefined,
    lost: undefined,
    seePeople: false,
  });
  const update = (part: Partial<HomeStatus>) => status.set({ ...status.get(), ...part });
  const ask = async (request: Promise<MyHomeAnswer>) => {
    try {
      return (await request).home;
    } catch (error) {
      if (isAccessLost(error)) onAccessLost(status.get().lost !== undefined);
      throw error;
    }
  };
  const home = createLoader(() => ask(api.get<MyHomeAnswer>(path, place.estateId)));

  /** Also settles what happened to a change whose answer was lost. */
  async function reload(): Promise<boolean> {
    const isHere = await home.reload();
    const { data } = home.get();
    const { lost } = status.get();
    if (isHere && data && lost) {
      const { saved, notThere } = lost.words;
      update(
        lost.isThere(data)
          ? { lost: undefined, message: saved ? { tone: "good", text: saved } : undefined }
          : { lost: undefined, message: { tone: "warning", text: notThere }, seePeople: true },
      );
    }
    return isHere;
  }

  async function save(change: Change) {
    const { saving, lost } = status.get();
    if (saving || lost) return;
    update({ saving: change.saving, message: undefined });
    const { words, explain } = change;
    try {
      home.replace(await ask(change.send(path, place.estateId)));
      update({ message: words.saved ? { tone: "good", text: words.saved } : undefined });
    } catch (error) {
      const code = codeOf(error);
      if (code === "signed_out" || isAccessLost(error)) return;
      if (code === "unreachable") {
        update({ lost: change });
        const isHere = await reload();
        if (!isHere) update({ message: { tone: "warning", text: words.unclear } });
        return;
      }
      if (!homeIsTheSame.has(code)) await reload();
      const better = explain?.(code, home.get().data);
      update({
        message: { tone: "danger", text: better ?? messageOf(error) },
        seePeople: status.get().seePeople || code === "already_in_home",
      });
    } finally {
      update({ saving: undefined });
    }
  }

  return {
    place,
    home,
    status,
    reload,
    /** What happened before is old news. What is still being saved keeps its message. */
    openForm() {
      const { saving, lost } = status.get();
      if (!saving && !lost) update({ message: undefined, seePeople: false });
    },
    /** A problem belongs to the form. What was saved is still worth reading. */
    closeForm() {
      const { saving, lost, message } = status.get();
      if (!saving && !lost && message?.tone !== "good") update({ message: undefined });
    },
    /** `phone` is in the standard form, as the server sends it back. */
    add: ({
      fullName,
      phone,
      shownPhone,
    }: {
      fullName: string;
      phone: string;
      shownPhone: string;
    }) =>
      save({
        saving: { what: "add" },
        send: (at, estateId) => api.post(`${at}/household`, { fullName, phone }, estateId),
        isThere: ({ people }) => people.some(({ mine }) => mine?.phone === phone),
        words: {
          saved: `${fullName} was added with ${shownPhone}. We don't text people when you add them, so let them know yourself.`,
          unclear: `We lost the connection, so we can't tell if ${fullName} was added. Check who is in your home before you add anyone.`,
          notThere: `We lost the connection, and ${fullName} isn't in your home now. See who is here, then add them again if you need to.`,
        },
        // They typed this number themselves, so this tells them nothing new.
        explain: (code, now) => {
          const known = now?.people.find(({ mine }) => mine?.phone === phone);
          return code === "already_in_home" && known
            ? `You already added this number as ${known.name}.`
            : undefined;
        },
      }),
    remove: ({ id, name }: Housemate) =>
      save({
        saving: { what: "remove", id },
        send: (at, estateId) => api.post(`${at}/household/${id}/remove`, undefined, estateId),
        isThere: ({ people }) => !people.some((person) => person.id === id),
        words: {
          saved: `${name} was removed.`,
          unclear: `We lost the connection, so we can't tell if ${name} was removed. Load your home again to check.`,
          notThere: `We lost the connection, and ${name} hasn't been removed. Try again.`,
        },
      }),
    setAnswersGate: ({ id, name }: Housemate, on: boolean) =>
      save({
        saving: { what: "gate", id, on },
        send: (at, estateId) => api.patch(`${at}/household/${id}`, { answersGate: on }, estateId),
        isThere: ({ people }) =>
          people.some((person) => person.id === id && person.mine?.answersGate === on),
        words: {
          unclear: `We lost the connection, so we can't tell if the change for ${name} was saved. Load your home again to check.`,
          notThere: `We lost the connection, and nothing changed for ${name}. Try again.`,
        },
        explain: (code, now) =>
          code === "changed" && !now?.people.some((person) => person.id === id)
            ? `${name} isn't in your home any more, so nothing was saved.`
            : undefined,
      }),
  };
}
export type OpenHome = ReturnType<typeof createOpenHome>;
