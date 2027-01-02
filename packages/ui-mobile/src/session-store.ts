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
  | { status: "signed_in"; api: Api };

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
  const clear = () =>
    inTurn(async () => {
      for (const key of [tokenKey, ...alsoClear]) {
        // If it can't be deleted, an empty value is as good.
        await saved.remove(key).catch(() => saved.write(key, "").catch(() => {}));
      }
    });

  const open = (token: string) => {
    current = token;
    const onSignedOut = () => end(token, "You've been signed out. Sign in to carry on.");
    store.set({ status: "signed_in", api: createApi(connection, { token, onSignedOut }) });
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
