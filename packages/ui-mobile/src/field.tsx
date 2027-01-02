import { type ComponentProps, type Ref, useRef, useState } from "react";
import {
  StyleSheet,
  TextInput,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from "react-native";
import { AppText } from "./text.tsx";
import { radius, space, touch, useColours } from "./theme.ts";

export type FieldRef = TextInputInstance;

/**
 * What is typed in a field. `latest()` is right even when a tap comes before the screen has caught up
 * with the last letter, so check and send that one.
 */
export function useTyped() {
  const [text, show] = useState("");
  const latest = useRef("");
  const set = (next: string) => {
    latest.current = next;
    show(next);
  };
  return { text, set, latest: () => latest.current };
}

/**
 * The phone keeps the text, and `value` is only what it starts with. A screen that sends each letter
 * back can be late when the phone is slow, and then digits change places. For a fresh start, give it
 * a new `key`.
 */
export function Field({
  value,
  label,
  hint,
  error,
  ref,
  onFocus,
  onBlur,
  ...rest
}: Omit<ComponentProps<typeof TextInput>, "style" | "ref"> & {
  label: string;
  hint?: string;
  error?: string | undefined;
  ref?: Ref<FieldRef>;
}) {
  const colours = useColours();
  const { fontScale } = useWindowDimensions();
  const [first] = useState(value);
  const [isFocused, setFocused] = useState(false);
  const line = isFocused ? 2 : 1;
  return (
    <View style={styles.field}>
      {/* Read out with the field itself, so not again here. */}
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <AppText look="strong">{label}</AppText>
        {hint && (
          <AppText look="small" colour="inkQuiet">
            {hint}
          </AppText>
        )}
      </View>
      <TextInput
        // Otherwise a field with a problem loses focus again after the keyboard's own button.
        submitBehavior="submit"
        {...rest}
        defaultValue={first}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        ref={ref}
        accessibilityLabel={label}
        accessibilityHint={[error, hint].filter(Boolean).join(" ")}
        placeholderTextColor={colours.inkQuiet}
        selectionColor={colours.brand}
        style={[
          styles.input,
          {
            // Also makes it measure its text again when the phone's text size changes.
            minHeight: Math.max(touch, lineHeight * fontScale + 2 * space.s),
            color: colours.ink,
            backgroundColor: colours.surface,
            borderColor: error ? colours.danger : isFocused ? colours.brand : colours.controlLine,
            // The thicker line takes its room from the space inside, so nothing moves.
            borderWidth: line,
            paddingHorizontal: space.m - line,
            paddingVertical: space.s - line,
          },
        ]}
      />
      {error && (
        <AppText look="small" colour="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      )}
    </View>
  );
}

/** A Nigerian number, or one from elsewhere with a "+". */
export const PhoneField = (props: ComponentProps<typeof Field>) => (
  <Field keyboardType="phone-pad" autoComplete="off" maxLength={30} {...props} />
);

/** Of one line at the normal text size. */
const lineHeight = 24;

const styles = StyleSheet.create({
  field: { gap: space.s },
  input: {
    borderRadius: radius,
    fontSize: 18,
  },
});
