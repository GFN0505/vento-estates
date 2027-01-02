import * as SecureStore from "expo-secure-store";
import type { Saved } from "./session-store.ts";

/** Readable only while this phone is unlocked, and never copied to another one. */
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const saved: Saved = {
  read: (key) => SecureStore.getItemAsync(key, options),
  write: (key, value) => SecureStore.setItemAsync(key, value, options),
  remove: (key) => SecureStore.deleteItemAsync(key, options),
};
