import { brand } from "@vento-living/config/brand";
import { normalisePhone } from "@vento-living/domain";
import { StyleSheet, Text, View } from "react-native";

/** Proves that the app can use our shared packages. The sign-in screen replaces it. */
export default function Index() {
  return (
    <View style={styles.page}>
      <Text accessibilityRole="header" style={styles.name}>
        {brand.displayName}
      </Text>
      <Text>{normalisePhone("0803 123 4567")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  name: { fontSize: 24, fontWeight: "600" },
});
