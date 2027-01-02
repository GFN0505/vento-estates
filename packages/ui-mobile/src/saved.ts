import * as SecureStore from "expo-secure-store";
import type { Saved } from "./session-store.ts";

/**
 * Never copied to another phone. An iPhone can read it only while it is unlocked. Android has no such
 * rule here: there it is encrypted with a key that never leaves the phone.
 */
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const saved: Saved = {
  read: (key) => SecureStore.getItemAsync(key, options),
  write: (key, value) => SecureStore.setItemAsync(key, value, options),
  remove: (key) => SecureStore.deleteItemAsync(key, options),
};
