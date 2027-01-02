import { createStore } from "./store.ts";

export type Loaded<T> = {
  data: T | undefined;
  loadedAt: Date | undefined;
  /** Why the last try failed. What was loaded before stays in `data`. */
  error: unknown;
  isLoading: boolean;
};

/** Keeps the latest answer to one question in memory. Older answers that come late are ignored. */
export function createLoader<T>(load: () => Promise<T>) {
  const store = createStore<Loaded<T>>({
    data: undefined,
    loadedAt: undefined,
    error: undefined,
    isLoading: false,
  });
  let latest = 0;
  let running: Promise<boolean> = Promise.resolve(false);

  const show = (data: T) =>
    store.set({ data, loadedAt: new Date(), error: undefined, isLoading: false });

  return {
    get: store.get,
    subscribe: store.subscribe,
    /** True once something loaded after this call is here. */
    reload(): Promise<boolean> {
      const mine = ++latest;
      store.set({ ...store.get(), isLoading: true });
      running = load().then(
        (data) => {
          if (mine !== latest) return running;
          show(data);
          return true;
        },
        (error: unknown) => {
          if (mine !== latest) return running;
          store.set({ ...store.get(), error, isLoading: false });
          return false;
        },
      );
      return running;
    },
    /** The answer to a change, which is newer than anything still loading. */
    replace(data: T) {
      latest++;
      running = Promise.resolve(true);
      show(data);
    },
  };
}
export type Loader<T> = ReturnType<typeof createLoader<T>>;
