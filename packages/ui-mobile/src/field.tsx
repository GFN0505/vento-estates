import type { ComponentProps, Ref } from "react";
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

export function Field({
  label,
  hint,
  error,
  ref,
  ...rest
}: Omit<ComponentProps<typeof TextInput>, "style" | "ref"> & {
  label: string;
  hint?: string;
  error?: string | undefined;
  ref?: Ref<FieldRef>;
}) {
  const colours = useColours();
  const { fontScale } = useWindowDimensions();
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
            borderColor: error ? colours.danger : colours.controlLine,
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
    paddingHorizontal: space.m,
    paddingVertical: space.s,
    borderWidth: 1,
    borderRadius: radius,
    fontSize: 18,
  },
});
