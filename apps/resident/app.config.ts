import { brand } from "@vento-living/config/brand";
import type { ExpoConfig } from "expo/config";

const config: ExpoConfig = {
  name: brand.displayName,
  slug: "resident",
  version: "0.0.0",
  platforms: ["ios", "android"],
  plugins: ["expo-router"],
};

export default config;
