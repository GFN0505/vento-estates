import type { Colours } from "@vento-living/config/colours";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "./text.tsx";
import { radius, space, touch, useColours } from "./theme.ts";

type Look = "primary" | "secondary" | "danger" | "quiet" | "quietDanger";

/** Quiet buttons look like links. The danger ones are for ending something. */
const textColours: Record<Look, keyof Colours> = {
  primary: "onAction",
  secondary: "ink",
  danger: "onDanger",
  quiet: "link",
  quietDanger: "danger",
};

/** For what can't be used now. */
export const faded = { opacity: 0.65 } as const;

/** While `busy`, it shows progress and ignores taps. */
export function Button({
  look = "primary",
  busy = false,
  busyLabel = "Saving…",
  spokenBusyLabel = busyLabel,
  disabled = false,
  label,
  spokenLabel,
  onPress,
}: {
  look?: Look;
  busy?: boolean;
  busyLabel?: string;
  spokenBusyLabel?: string;
  disabled?: boolean;
  label: string;
  /** For a screen reader, when the label alone doesn't say what it is about. */
  spokenLabel?: string;
  onPress: () => void;
}) {
  const colours = useColours();
  const isPlain = look === "quiet" || look === "quietDanger";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={busy ? spokenBusyLabel : (spokenLabel ?? label)}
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
        look === "danger" && {
          backgroundColor: pressed ? colours.dangerDeep : colours.danger,
          borderColor: "transparent",
        },
        look === "secondary" && {
          backgroundColor: pressed ? colours.quiet : colours.surface,
          borderColor: colours.controlLine,
        },
        ((disabled && !busy) || (isPlain && pressed)) && faded,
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

/** Quiet buttons under each other. Each is 48 high already, so they need no more space between. */
export const QuietButtons = ({ children }: { children: ReactNode }) => <View>{children}</View>;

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
  label: { textAlign: "center" },
  underlined: { textDecorationLine: "underline" },
});
