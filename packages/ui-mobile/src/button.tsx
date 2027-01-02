import type { Colours } from "@vento-living/config/colours";
import { Pressable, StyleSheet } from "react-native";
import { AppText } from "./text.tsx";
import { radius, space, touch, useColours } from "./theme.ts";

type Look = "primary" | "secondary" | "quiet" | "danger";

/** Quiet buttons look like links. `danger` is a quiet one for ending something. */
const textColours: Record<Look, keyof Colours> = {
  primary: "onAction",
  secondary: "ink",
  quiet: "link",
  danger: "danger",
};

/** While `busy`, it shows progress and ignores taps. */
export function Button({
  look = "primary",
  busy = false,
  busyLabel = "Saving…",
  disabled = false,
  label,
  spokenLabel,
  onPress,
}: {
  look?: Look;
  busy?: boolean;
  busyLabel?: string;
  disabled?: boolean;
  label: string;
  /** For a screen reader, when the label alone doesn't say what it is about. */
  spokenLabel?: string;
  onPress: () => void;
}) {
  const colours = useColours();
  const isPlain = look === "quiet" || look === "danger";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={busy ? busyLabel : (spokenLabel ?? label)}
      accessibilityState={{ busy, disabled: busy || disabled }}
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        isPlain && styles.plain,
        look === "primary" && {
          backgroundColor: pressed ? colours.actionDeep : colours.action,
          borderColor: "transparent",
        },
        look === "secondary" && {
          backgroundColor: pressed ? colours.quiet : colours.surface,
          borderColor: colours.controlLine,
        },
        (busy || disabled || (isPlain && pressed)) && styles.faded,
      ]}
    >
      <AppText
        look="strong"
        colour={textColours[look]}
        style={[styles.label, isPlain && styles.underlined]}
      >
        {busy ? busyLabel : label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: touch,
    justifyContent: "center",
    paddingHorizontal: space.l,
    paddingVertical: space.s,
    borderWidth: 1,
    borderRadius: radius,
  },
  plain: { alignSelf: "flex-start", paddingHorizontal: 0, borderWidth: 0 },
  faded: { opacity: 0.65 },
  label: { textAlign: "center" },
  underlined: { textDecorationLine: "underline" },
});
