import { brand } from "@vento-living/config/brand";
import { Platform, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { space, useColours } from "./theme.ts";

/**
 * The full logo, drawn at 28. Other sizes need other line weights, so it doesn't grow with the
 * phone's text size: see docs/brand.md. A screen reader reads the name, not the two words.
 */
export function Logo() {
  const colours = useColours();
  return (
    <View
      // On Android, `accessible` also lets a keyboard focus it, which draws a grey bar behind it.
      accessible={Platform.OS === "ios"}
      screenReaderFocusable
      accessibilityRole="image"
      accessibilityLabel={brand.displayName}
      style={styles.logo}
    >
      <Svg width={28} height={28} viewBox="0 0 32 32" fill="none">
        <Path
          d="M5 7 L16 27 L27 7"
          stroke={colours.logoLine}
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Circle cx={16} cy={10} r={2.5} fill={colours.logoDot} />
      </Svg>
      <Text
        allowFontScaling={false}
        importantForAccessibility="no"
        style={[styles.word, { color: colours.ink }]}
      >
        Vento
      </Text>
      <Text
        allowFontScaling={false}
        importantForAccessibility="no"
        style={[styles.product, { color: colours.inkQuiet, borderColor: colours.controlLine }]}
      >
        LIVING
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  logo: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.s },
  word: { fontSize: 18, fontWeight: "600" },
  product: {
    paddingLeft: space.s,
    borderLeftWidth: 1,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 1.5,
  },
});
