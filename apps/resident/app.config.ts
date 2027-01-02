import { brand } from "@vento-living/config/brand";
import type { ExpoConfig } from "expo/config";

/** Can change until the first store release, and never after it. */
const id = "com.ventoliving.resident";

const config: ExpoConfig = {
  name: brand.displayName,
  slug: "resident",
  version: "0.0.0",
  ios: { bundleIdentifier: id },
  android: { package: id },
  platforms: ["ios", "android"],
  plugins: ["expo-router"],
};

export default config;
