import { checkAddress, createSession, isOnline, saved } from "@vento-living/ui-mobile";
import { savedKeys } from "./homes.ts";

export const session = createSession({
  address: checkAddress(process.env.EXPO_PUBLIC_API_URL, __DEV__),
  isOnline,
  saved,
  alsoClear: Object.values(savedKeys),
});
