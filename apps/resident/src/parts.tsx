import type { MyHome } from "@vento-living/contracts";
import {
  AppText,
  Button,
  Icon,
  listNames,
  Notice,
  radius,
  space,
  touch,
  useColours,
} from "@vento-living/ui-mobile";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { addedByEstate } from "./homes.ts";
import { useHomes, useOpenHome } from "./homes-provider.tsx";
import type { OpenHome } from "./open-home.ts";

export function Card({ children }: { children: ReactNode }) {
  const { surface, line } = useColours();
  return (
    <View style={[styles.card, { backgroundColor: surface, borderColor: line }]}>{children}</View>
  );
}

/** A card that opens something. */
export function RowButton({
  title,
  detail,
  onPress,
}: {
  title: string;
  detail: string;
  onPress: () => void;
}) {
  const { surface, quiet, line, link } = useColours();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${detail}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        styles.row,
        { backgroundColor: pressed ? quiet : surface, borderColor: line },
      ]}
    >
      <View style={styles.grow}>
        <AppText look="strong">{title}</AppText>
        <AppText colour="inkQuiet">{detail}</AppText>
      </View>
      <Icon name="next" colour={link} />
    </Pressable>
  );
}

/** Stays until they say they have read it. */
export function EstateAdded({ home }: { home: MyHome }) {
  const { seen, markSeen } = useHomes();
  const people = addedByEstate(home, seen);
  if (people.length === 0) return null;
  return (
    <Notice
      text={`The estate added ${listNames(people.map(({ name }) => name))} to your home. If you don't know someone, tell your estate's manager.`}
      action={
        <Button
          look="secondary"
          label="Got it"
          spokenLabel="Got it, close this notice"
          onPress={() => markSeen(home.id, people)}
        />
      }
    />
  );
}

/** Shows a screen about the open home. While the home is closing, it shows nothing. */
export function WithHome({ children }: { children: (open: OpenHome) => ReactNode }) {
  const open = useOpenHome();
  return open ? children(open) : null;
}

const styles = StyleSheet.create({
  card: { gap: space.s, padding: space.l, borderWidth: 1, borderRadius: radius },
  row: { flexDirection: "row", alignItems: "center", minHeight: touch },
  grow: { flex: 1 },
});
