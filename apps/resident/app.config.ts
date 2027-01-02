import { brand } from "@vento-living/config/brand";
import type { ExpoConfig } from "expo/config";
import { AndroidConfig, withAndroidManifest } from "expo/config-plugins";

/** Can change until the first store release, and never after it. */
const id = "com.ventoliving.resident";

const config: ExpoConfig = {
  name: brand.displayName,
  slug: "resident",
  version: "0.0.0",
  /** Links open the app and nothing more for now: see `src/app/+native-intent.ts`. */
  scheme: "ventoliving",
  /** Without this, iPhones show light mode only. */
  ios: { bundleIdentifier: id, userInterfaceStyle: "automatic" },
  android: {
    package: id,
    // The session token is on the phone. It must not leave in a backup.
    allowBackup: false,
    // Libraries ask for these, and nothing here uses them.
    blockedPermissions: [
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.VIBRATE",
      "android.permission.SYSTEM_ALERT_WINDOW",
      "android.permission.ACCESS_WIFI_STATE",
      "android.permission.USE_BIOMETRIC",
      "android.permission.USE_FINGERPRINT",
    ],
  },
  platforms: ["ios", "android"],
  plugins: [
    ["expo-router", { sitemap: false }],
    ["expo-secure-store", { faceIDPermission: false }],
  ],
};

/**
 * Android closes and opens the screen again when one of these changes, unless the app says it can
 * handle the change itself. React Native leaves these out, so a new text size lost what was typed.
 */
const handledByTheApp = [
  "fontScale",
  "fontWeightAdjustment",
  "density",
  "locale",
  "layoutDirection",
  "navigation",
  "touchscreen",
];

export default withAndroidManifest(config, (made) => {
  const { $: activity } = AndroidConfig.Manifest.getMainActivityOrThrow(made.modResults);
  const already = activity["android:configChanges"]?.split("|") ?? [];
  // Another app could otherwise put its own screen on top of ours, in our place in the recent apps.
  activity["android:taskAffinity"] = "";
  activity["android:configChanges"] = [...new Set([...already, ...handledByTheApp])].join("|");
  return made;
});
