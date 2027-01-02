import { type Api, type Connection, createApi } from "./request.ts";
import { createStore } from "./store.ts";

/** Small values kept in the phone's secure storage. */
export type Saved = {
  read: (key: string) => Promise<string | null>;
  write: (key: string, value: string) => Promise<void>;
  remove: (key: string) => Promise<void>;
};

export type SessionState =
  | { status: "loading" }
  | { status: "signed_out"; notice: string | undefined }
  /** `saved` is for this person only: nothing is written for them after they sign out. */
  | { status: "signed_in"; api: Api; saved: Saved };

const tokenKey = "session";

/**
 * Who is signed in on this phone. `alsoClear` names everything else the app saves, so that nothing
 * is left for the next person.
 */
export function createSession({
  saved,
  alsoClear,
  ...connection
}: Connection & { saved: Saved; alsoClear: readonly string[] }) {
  const store = createStore<SessionState>({ status: "loading" });
  let current: string | undefined;

  /** One at a time, so clearing up after one person can't delete what the next one saves. */
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = (work: () => Promise<unknown>) => {
    queue = queue.then(work).catch(() => {});
    return queue;
  };
  /** In the same queue, so a slow write can't land after the phone was cleared. */
  const savedFor = (token: string): Saved => {
    const change = (work: () => Promise<void>) =>
      inTurn(async () => {
        if (token === current) await work();
      }).then(() => {});
    return {
      read: saved.read,
      write: (key, value) => change(() => saved.write(key, value)),
      remove: (key) => change(() => saved.remove(key)),
    };
  };
  // If it can't be deleted, an empty value is as good.
  const empty = (key: string) =>
    saved.remove(key).catch(() => saved.write(key, "").catch(() => {}));
  const clear = () => {
    // Without waiting its turn, so nothing that is stuck can keep the token on the phone.
    const tokenGone = empty(tokenKey);
    return inTurn(async () => {
      await tokenGone;
      for (const key of alsoClear) await empty(key);
    });
  };

  const open = (token: string) => {
    current = token;
    const onSignedOut = () => end(token, "You've been signed out. Sign in to carry on.");
    store.set({
      status: "signed_in",
      api: createApi(connection, { token, onSignedOut }),
      saved: savedFor(token),
    });
  };
  /** A late answer about an older session must not end the one that is open now. */
  const end = (token: string, notice?: string) => {
    if (token !== current) return;
    current = undefined;
    store.set({ status: "signed_out", notice });
    void clear();
  };

  return {
    get: store.get,
    subscribe: store.subscribe,
    /** For signing in. It has no token. */
    guest: createApi(connection),
    async start() {
      const token = await saved.read(tokenKey).catch(() => null);
      if (store.get().status !== "loading") return;
      if (token) open(token);
      else store.set({ status: "signed_out", notice: undefined });
    },
    async signIn(token: string) {
      await clear();
      // If it can't be saved, they are signed in until the app closes.
      await inTurn(() => saved.write(tokenKey, token));
      open(token);
    },
    /** Clears the phone first. The server is told if it can be reached. */
    signOut() {
      const state = store.get();
      if (state.status !== "signed_in" || !current) return;
      end(current);
      state.api.post<void>("/auth/sign-out").catch(() => {});
    },
  };
}
export type SessionStore = ReturnType<typeof createSession>;
