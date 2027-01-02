import type { Housemate, MyHome, MyHomeAnswer, MyHomes } from "@vento-living/contracts";
import {
  type Api,
  codeOf,
  createLoader,
  createStore,
  isolate,
  type Message,
  messageOf,
} from "@vento-living/ui-mobile";

export type Place = MyHomes["homes"][number];

export type Saving =
  { what: "add" } | { what: "remove"; id: string } | { what: "gate"; id: string; on: boolean };

type Change = {
  saving: Saving;
  send: (path: string, estateId: string) => Promise<MyHomeAnswer>;
  saved?: string;
  /** Nobody can tell if it was saved, and the home couldn't be loaded. */
  unclear: string;
  /**
   * What to say about that once the home is here. `before` is the home as it was when the change
   * was sent. Nothing to say means that the screen shows enough.
   */
  settle: (now: MyHome, before: MyHome | undefined) => Message | undefined;
  /** Better words for a refusal. `now` is the latest home, if it could be loaded. */
  explain?: (code: string | undefined, now: MyHome | undefined) => string | undefined;
};

export type HomeStatus = {
  saving: Saving | undefined;
  message: Message | undefined;
  /** Nobody can tell if it was saved. Nothing else may be changed until the home is here again. */
  lost: { change: Change; before: MyHome | undefined } | undefined;
  /** What went wrong makes sense only beside the people who are in the home. */
  seePeople: boolean;
  /** Someone was added since the form was opened, so it can close. */
  isAdded: boolean;
};

/** What became of their last change when they lost the home. */
export type LastChange = "none" | "refused" | "unclear";

const isAccessLost = (error: unknown) =>
  ["no_home_access", "no_estate_access"].includes(codeOf(error) ?? "");
/** It may have been saved: no clear answer came, or the server failed half way. */
const isUnclear = new Set<string | undefined>(["unreachable", "server_error"]);
/** Nothing in the home can be different, so there is nothing to load again. */
const homeIsTheSame = new Set<string | undefined>([
  "offline",
  "busy",
  "invalid_input",
  "own_number",
  "too_many_tries",
]);
const notClear = "We didn't get a clear answer";
/** They can't manage the home any more, so the server doesn't say who is in it. */
const canSeeNobody = "You can't see who lives here any more.";

const checkFirst = "Check before you change anything else.";
const hasLeft = (name: string) => `${isolate(name)} isn't in your home any more.`;

const withNumber = (home: MyHome | undefined, phone: string) =>
  home?.people.find(({ mine }) => mine?.phone === phone);
/** They typed this number themselves, now and before, so this tells them nothing new. */
const alreadyAdded = ({ name }: Housemate) => `You already added this number as ${isolate(name)}.`;

/** The home on the screen: what is in it, and one change at a time. */
export function createOpenHome({
  api,
  place,
  onAccessLost,
}: {
  api: Api;
  place: Place;
  onAccessLost: (lastChange: LastChange) => void;
}) {
  const path = `/estate/my-homes/${place.homeId}`;
  const status = createStore<HomeStatus>({
    saving: undefined,
    message: undefined,
    lost: undefined,
    seePeople: false,
    isAdded: false,
  });
  /** The server has said no to the change that `saving` still shows. */
  let isRefused = false;
  const update = (part: Partial<HomeStatus>) => status.set({ ...status.get(), ...part });
  const closeIfLost = (error: unknown, lastChange: LastChange) => {
    if (isAccessLost(error)) onAccessLost(lastChange);
  };
  const home = createLoader(async () => {
    try {
      return (await api.get<MyHomeAnswer>(path, place.estateId)).home;
    } catch (error) {
      const { saving, lost } = status.get();
      closeIfLost(error, lost || (saving && !isRefused) ? "unclear" : saving ? "refused" : "none");
      throw error;
    }
  });

  /** Also settles what happened to a change that nobody could tell was saved. */
  async function reload(): Promise<boolean> {
    const isHere = await home.reload();
    const { data } = home.get();
    const { lost } = status.get();
    if (isHere && data && lost) {
      const { change, before } = lost;
      const message = change.settle(data, before);
      const isAdd = change.saving.what === "add";
      const isGood = message?.tone === "good";
      update({ lost: undefined, message, seePeople: isAdd && !isGood, isAdded: isAdd && isGood });
    }
    return isHere;
  }

  async function save(change: Change) {
    const { saving, lost } = status.get();
    if (saving || lost) return;
    isRefused = false;
    update({ saving: change.saving, message: undefined, seePeople: false, isAdded: false });
    const before = home.get().data;
    try {
      home.replace((await change.send(path, place.estateId)).home);
      update({
        message: change.saved ? { tone: "good", text: change.saved } : undefined,
        isAdded: change.saving.what === "add",
      });
    } catch (error) {
      const code = codeOf(error);
      closeIfLost(error, "refused");
      if (code === "signed_out" || isAccessLost(error)) return;
      if (isUnclear.has(code)) {
        update({ lost: { change, before } });
        const isHere = await reload();
        if (!isHere) update({ message: { tone: "warning", text: change.unclear } });
        return;
      }
      isRefused = true;
      const isHere = homeIsTheSame.has(code) || (await reload());
      const better =
        change.explain?.(code, isHere ? home.get().data : undefined) ??
        // The server's own words say that the latest is on the screen.
        (code === "changed" && !isHere
          ? "Someone else changed this first, so nothing was saved."
          : undefined);
      update({
        message: { tone: "danger", text: better ?? messageOf(error) },
        // Not an old list, which would be wrong about who is there now.
        seePeople: isHere && code === "already_in_home",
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
      if (!saving && !lost) update({ message: undefined, seePeople: false, isAdded: false });
    },
    /** A new try starts, even if it gets no further than the form. */
    clearMessage() {
      const { saving, lost } = status.get();
      if (!saving && !lost) update({ message: undefined });
    },
    /** A problem belongs to the form. What was saved is still worth reading. */
    closeForm() {
      const { saving, lost, message } = status.get();
      if (!saving && !lost && message?.tone !== "good") update({ message: undefined });
      update({ isAdded: false });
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
    }) => {
      const saved = `${isolate(fullName)} was added with ${shownPhone}. We don't text people when you add them, so let them know yourself.`;
      return save({
        saving: { what: "add" },
        send: (at, estateId) => api.post(`${at}/household`, { fullName, phone }, estateId),
        saved,
        unclear: `${notClear}, so we can't tell if ${isolate(fullName)} was added. Check who is in your home before you add anyone.`,
        settle(now, before) {
          if (!now.canManage) {
            const text = `${notClear}, so we can't tell if ${isolate(fullName)} was added. ${canSeeNobody}`;
            return { tone: "warning", text };
          }
          const isIn = withNumber(now, phone);
          if (isIn && withNumber(before, phone))
            return { tone: "danger", text: alreadyAdded(isIn) };
          if (isIn) return { tone: "good", text: saved };
          const text = `${notClear}, but ${isolate(fullName)} isn't in your home now. See who is here, then add them again if you need to.`;
          return { tone: "warning", text };
        },
        explain(code, now) {
          if (code === "own_number") {
            return "That is your own phone number. Enter the number of the person you're adding.";
          }
          const isIn = withNumber(now, phone);
          return code === "already_in_home" && isIn ? alreadyAdded(isIn) : undefined;
        },
      });
    },
    remove: ({ id, name }: Housemate) =>
      save({
        saving: { what: "remove", id },
        send: (at, estateId) => api.post(`${at}/household/${id}/remove`, undefined, estateId),
        saved: `${isolate(name)} was removed.`,
        unclear: `${notClear}, so we can't tell if ${isolate(name)} was removed. ${checkFirst}`,
        settle({ canManage, people }) {
          if (!canManage) {
            const text = `${notClear}, so we can't tell if ${isolate(name)} was removed. ${canSeeNobody}`;
            return { tone: "warning", text };
          }
          return people.some((person) => person.id === id)
            ? {
                tone: "warning",
                text: `${notClear}, and ${isolate(name)} hasn't been removed. Try again.`,
              }
            : { tone: "good", text: `${isolate(name)} was removed.` };
        },
      }),
    setAnswersGate: ({ id, name }: Housemate, on: boolean) =>
      save({
        saving: { what: "gate", id, on },
        send: (at, estateId) => api.patch(`${at}/household/${id}`, { answersGate: on }, estateId),
        unclear: `${notClear}, so we can't tell if the change for ${isolate(name)} was saved. ${checkFirst}`,
        settle({ canManage, people }) {
          if (!canManage) {
            const text = `${notClear}, so we can't tell if the change for ${isolate(name)} was saved. ${canSeeNobody}`;
            return { tone: "warning", text };
          }
          const person = people.find((each) => each.id === id);
          if (!person) return { tone: "warning", text: hasLeft(name) };
          return person.mine?.answersGate === on
            ? undefined
            : {
                tone: "warning",
                text: `${notClear}, and nothing changed for ${isolate(name)}. Try again.`,
              };
        },
        explain: (code, now) =>
          code === "changed" && now?.canManage && !now.people.some((person) => person.id === id)
            ? `${hasLeft(name)} Nothing was saved.`
            : undefined,
      }),
  };
}
export type OpenHome = ReturnType<typeof createOpenHome>;
