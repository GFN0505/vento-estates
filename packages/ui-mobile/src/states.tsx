import { type ReactNode, useEffect } from "react";
import { AccessibilityInfo, ActivityIndicator, Platform, StyleSheet, View } from "react-native";
import { Button } from "./button.tsx";
import { Icon } from "./icon.tsx";
import type { Loaded } from "./loader.ts";
import { useOnline } from "./online.ts";
import { messageOf } from "./request.ts";
import { AppText } from "./text.tsx";
import { radius, space, useColours } from "./theme.ts";
import { showTime } from "./words.ts";

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <View accessible accessibilityLabel={label} style={styles.loading}>
      <ActivityIndicator color={useColours().brand} />
      <AppText colour="inkQuiet">{label}</AppText>
    </View>
  );
}

/** For nothing to show, and for something that couldn't be shown. */
export function State({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <View style={styles.state}>
      <AppText look="heading">{title}</AppText>
      <AppText accessibilityLiveRegion="polite">{message}</AppText>
      {action}
    </View>
  );
}

const tones = {
  info: { icon: "inkQuiet", tint: "surface", line: "line" },
  good: { icon: "good", tint: "goodTint", line: "goodLine" },
  warning: { icon: "warning", tint: "warningTint", line: "warningLine" },
  danger: { icon: "danger", tint: "dangerTint", line: "dangerLine" },
} as const;

export type Message = { tone: keyof typeof tones; text: string };

/** Read out when it appears and when its words change. */
export function Notice({
  tone = "info",
  text,
  action,
}: {
  tone?: keyof typeof tones;
  text: string;
  action?: ReactNode;
}) {
  const colours = useColours();
  const { icon, tint, line } = tones[tone];
  useEffect(() => {
    // Android does it by itself, from `accessibilityLiveRegion`.
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
  return (
    <View style={[styles.notice, { backgroundColor: colours[tint], borderColor: colours[line] }]}>
      <Icon name={icon === "inkQuiet" ? "info" : icon} colour={colours[icon]} />
      <View style={styles.noticeText}>
        <AppText accessibilityLiveRegion={tone === "danger" ? "assertive" : "polite"}>
          {text}
        </AppText>
        {action}
      </View>
    </View>
  );
}

/** Says when what is on the screen may be old: without internet, or after a failed load. */
export function Freshness({
  loaded: { data, loadedAt, error, isLoading },
  onRetry,
}: {
  loaded: Loaded<unknown>;
  onRetry: () => void;
}) {
  const online = useOnline();
  const updated = loadedAt && data !== undefined ? ` Last updated ${showTime(loadedAt)}.` : "";
  if (!online) return <Notice tone="warning" text={`You're offline.${updated}`} />;
  if (!error || data === undefined) return null;
  return (
    <Notice
      tone="warning"
      text={`${messageOf(error)}${updated}`}
      action={<Retry busy={isLoading} onRetry={onRetry} />}
    />
  );
}

/** What was loaded, or why it isn't here. */
export function WhenLoaded<T>({
  loaded: { data, error, isLoading },
  problemTitle,
  onRetry,
  children,
}: {
  loaded: Loaded<T>;
  problemTitle: string;
  onRetry: () => void;
  children: (data: T) => ReactNode;
}) {
  if (data !== undefined) return children(data);
  if (!error) return <Loading />;
  return (
    <State
      title={problemTitle}
      message={messageOf(error)}
      action={<Retry busy={isLoading} onRetry={onRetry} />}
    />
  );
}

export const Retry = ({ busy, onRetry }: { busy: boolean; onRetry: () => void }) => (
  <Button look="secondary" label="Try again" busy={busy} busyLabel="Loading…" onPress={onRetry} />
);

/** For when nobody can tell if a change was saved. */
export const CheckNow = ({ busy, onCheck }: { busy: boolean; onCheck: () => void }) => (
  <Button look="secondary" label="Check now" busy={busy} busyLabel="Checking…" onPress={onCheck} />
);

const styles = StyleSheet.create({
  loading: { flexDirection: "row", alignItems: "center", gap: space.m, paddingVertical: space.xl },
  state: { gap: space.m, paddingVertical: space.l },
  notice: {
    flexDirection: "row",
    gap: space.m,
    padding: space.m,
    borderWidth: 1,
    borderRadius: radius,
  },
  noticeText: { flex: 1, gap: space.m },
});
