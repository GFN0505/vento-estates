import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "./button.tsx";
import { AppText } from "./text.tsx";
import { radius, space, useColours } from "./theme.ts";

/** Asks before something that ends or removes. The phone's Back button means Go back too. */
export function Confirm({
  title,
  message,
  action,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  /** What the button does, such as "Remove". */
  action: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { surface, line } = useColours();
  return (
    <Modal
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.shade}>
        <View
          role="dialog"
          accessibilityViewIsModal
          accessibilityLabel={title}
          style={[styles.box, { backgroundColor: surface, borderColor: line }]}
        >
          <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
            <AppText look="heading">{title}</AppText>
            <AppText>{message}</AppText>
            <View style={styles.buttons}>
              <Button
                look="danger"
                label={action}
                onPress={() => {
                  onClose();
                  onConfirm();
                }}
              />
              <Button look="secondary" label="Go back" onPress={onClose} />
            </View>
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Dark enough to set the question apart in light and dark.
  shade: {
    flex: 1,
    justifyContent: "center",
    padding: space.l,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
  },
  box: { flexShrink: 1, borderWidth: 1, borderRadius: radius, overflow: "hidden" },
  // Scrolls when large text needs more than the screen.
  scroll: { flexGrow: 0 },
  content: { gap: space.m, padding: space.l },
  buttons: { gap: space.m, marginTop: space.s },
});
