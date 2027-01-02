import { type Colours, colours } from "@vento-living/config/colours";
import { useColorScheme } from "react-native";

/** Follows the phone's light or dark setting. */
export const useColours = (): Colours =>
  useColorScheme() === "dark" ? colours.dark : colours.light;

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 32 } as const;
export const radius = 10;
/** The least height of anything to tap. */
export const touch = 48;
