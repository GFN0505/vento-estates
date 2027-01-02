import type { Colours } from "@vento-living/config/colours";
import type { ComponentProps } from "react";
import { StyleSheet, Text, useWindowDimensions } from "react-native";
import { useColours } from "./theme.ts";

/** All text. It grows with the phone's text size, so nothing around it may have a fixed height. */
export function AppText({
  look = "body",
  colour = "ink",
  style,
  ...rest
}: ComponentProps<typeof Text> & { look?: keyof typeof looks; colour?: keyof Colours }) {
  const { fontScale } = useWindowDimensions();
  return (
    <Text
      // React Native measures text again only when something about it changes, and a new text size
      // alone doesn't count. So it starts again as new text.
      key={fontScale}
      accessibilityRole={look === "title" || look === "heading" ? "header" : undefined}
      {...rest}
      style={[looks[look], { color: useColours()[colour] }, style]}
    />
  );
}

const looks = StyleSheet.create({
  // No line height: with one, Android cuts the tops and tails off large text.
  title: { fontSize: 26, fontWeight: "700", letterSpacing: -0.4 },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: "600" },
  strong: { fontSize: 16, lineHeight: 24, fontWeight: "600" },
  body: { fontSize: 16, lineHeight: 24, fontVariant: ["tabular-nums"] },
  small: { fontSize: 14, lineHeight: 20, fontVariant: ["tabular-nums"] },
});
