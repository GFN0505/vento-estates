/** A value that screens can watch with `useSyncExternalStore`. */
export function createStore<T>(first: T) {
  let value = first;
  const watchers = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) {
      value = next;
      for (const changed of watchers) changed();
    },
    subscribe(changed: () => void) {
      watchers.add(changed);
      return () => void watchers.delete(changed);
    },
  };
}
