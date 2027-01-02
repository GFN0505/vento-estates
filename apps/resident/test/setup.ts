process.env.EXPO_PUBLIC_API_URL = "https://api.example.test";

jest.mock("expo-secure-store", () => {
  const values = new Map<string, string>();
  return {
    values,
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
    getItemAsync: async (key: string) => values.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void values.set(key, value),
    deleteItemAsync: async (key: string) => void values.delete(key),
  };
});

jest.mock("expo-network", () => {
  const { useSyncExternalStore } = jest.requireActual("react");
  const watchers = new Set<() => void>();
  let state = { isConnected: true };
  return {
    setConnected(isConnected: boolean) {
      state = { isConnected };
      for (const changed of watchers) changed();
    },
    getNetworkStateAsync: async () => state,
    useNetworkState: () =>
      useSyncExternalStore(
        (changed: () => void) => {
          watchers.add(changed);
          return () => watchers.delete(changed);
        },
        () => state,
      ),
  };
});
