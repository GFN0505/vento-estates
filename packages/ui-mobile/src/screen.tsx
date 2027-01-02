import { type ReactNode, useEffect, useRef } from "react";
import {
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { faded } from "./button.tsx";
import { Icon } from "./icon.tsx";
import { Logo } from "./logo.tsx";
import { type Message, Notice } from "./states.tsx";
import { AppText } from "./text.tsx";
import { space, touch, useColours } from "./theme.ts";

/** A page that scrolls, with its title, and stays above the keyboard. */
export function Screen({
  title,
  intro,
  back,
  refresh,
  message,
  messageAction,
  children,
}: {
  title: string;
  intro?: string | undefined;
  /** The logo is shown when there is nothing to go back to. */
  back?: { label: string; onPress: () => void; disabled?: boolean };
  /** Pulling down loads the latest. */
  refresh?: { isLoading: boolean; onRefresh: () => void };
  /** What just happened. It is at the top, and a new one scrolls there. */
  message?: Message | undefined;
  messageAction?: ReactNode;
  children: ReactNode;
}) {
  const colours = useColours();
  const scroll = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    if (message) scroll.current?.scrollTo({ y: 0 });
  }, [message]);
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colours.paper }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.page}
          refreshControl={
            refresh && (
              <RefreshControl
                refreshing={refresh.isLoading}
                onRefresh={refresh.onRefresh}
                colors={[colours.action]}
                tintColor={colours.brand}
              />
            )
          }
        >
          {back ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Back to ${back.label}`}
              accessibilityState={{ disabled: back.disabled ?? false }}
              disabled={back.disabled}
              onPress={back.onPress}
              style={[styles.back, back.disabled && faded]}
            >
              <Icon name="back" colour={colours.link} />
              <AppText look="strong" colour="link" style={styles.shrink}>
                {back.label}
              </AppText>
            </Pressable>
          ) : (
            <Logo />
          )}
          <View style={styles.heading}>
            <AppText look="title">{title}</AppText>
            {intro && <AppText colour="inkQuiet">{intro}</AppText>}
          </View>
          {message && <Notice {...message} action={messageAction} />}
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { flexGrow: 1, gap: space.l, padding: space.l, paddingBottom: space.xxl },
  heading: { gap: space.xs },
  back: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    minHeight: touch,
    gap: space.xs,
  },
  shrink: { flexShrink: 1 },
});
