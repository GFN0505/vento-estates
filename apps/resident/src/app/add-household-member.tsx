import type { MyHome } from "@vento-living/contracts";
import { normalisePhone, tidyText } from "@vento-living/domain";
import {
  AppText,
  Button,
  Field,
  type FieldRef,
  Freshness,
  PhoneField,
  phoneError,
  Screen,
  State,
  showPhone,
  space,
  useTyped,
  WhenLoaded,
} from "@vento-living/ui-mobile";
import { Stack, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { BackHandler, StyleSheet, View } from "react-native";
import { useHome } from "../homes-provider.tsx";
import type { OpenHome } from "../open-home.ts";
import { Card, WithHome } from "../parts.tsx";

export default function AddHouseholdMember() {
  return <WithHome>{(open) => <AddScreen open={open} />}</WithHome>;
}

function AddScreen({ open }: { open: OpenHome }) {
  const router = useRouter();
  const { loaded, reload, message, saving, openForm, closeForm } = useHome(open);
  // Here and not in the form, which goes away if they can't add anyone any more.
  useEffect(() => {
    openForm();
    return closeForm;
  }, [openForm, closeForm]);
  const isSaving = saving !== undefined;
  // Going back now would lose what was typed if it is refused. It can't last: requests time out.
  useEffect(() => {
    if (!isSaving) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => back.remove();
  }, [isSaving]);
  const retry = () => void reload();
  return (
    <Screen
      title="Add household member"
      intro="We don't text people when you add them, so let them know yourself."
      back={{ label: "My home", onPress: () => router.back(), disabled: isSaving }}
      message={message}
    >
      {/* The same for the swipe on an iPhone. */}
      <Stack.Screen options={{ gestureEnabled: !isSaving }} />
      <WhenLoaded loaded={loaded} problemTitle="We couldn't load your home" onRetry={retry}>
        {(home) =>
          home.canManage ? (
            <AddForm open={open} home={home} />
          ) : (
            <State
              title="You can't add anyone now"
              message="Only an owner or tenant who lives here can add people."
            />
          )
        }
      </WhenLoaded>
    </Screen>
  );
}

function AddForm({ open, home }: { open: OpenHome; home: MyHome }) {
  const router = useRouter();
  const { loaded, reload, add, clearMessage, saving, message, lost, seePeople, isAdded } =
    useHome(open);
  const fullName = useTyped();
  const phone = useTyped();
  const [isChecked, setChecked] = useState(false);
  const nameField = useRef<FieldRef>(null);
  const phoneField = useRef<FieldRef>(null);

  useEffect(() => {
    if (isAdded) router.back();
  }, [isAdded, router]);

  const submit = () => {
    setChecked(true);
    clearMessage();
    const name = tidyText(fullName.latest());
    if (!name) return nameField.current?.focus();
    const number = normalisePhone(phone.latest());
    if (!number || phoneError(phone.latest())) return phoneField.current?.focus();
    void add({ fullName: name, phone: number, shownPhone: showPhone(number) });
  };
  return (
    <>
      {!message && <Freshness loaded={loaded} onRetry={() => void reload()} />}
      {seePeople && <WhoIsHere home={home} />}
      <Field
        ref={nameField}
        label="Full name"
        autoComplete="off"
        autoCapitalize="words"
        maxLength={120}
        autoCorrect={false}
        spellCheck={false}
        value={fullName.text}
        onChangeText={fullName.set}
        returnKeyType="next"
        onSubmitEditing={() => phoneField.current?.focus()}
        editable={!saving}
        error={isChecked && !tidyText(fullName.text) ? "Enter a name." : undefined}
      />
      <PhoneField
        ref={phoneField}
        label="Phone number"
        hint="They sign in with this number. Check it with them, because one wrong digit lets a stranger in."
        value={phone.text}
        onChangeText={phone.set}
        // The tick closes the keyboard, so the button shows. It doesn't send.
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
        editable={!saving}
        error={isChecked ? phoneError(phone.text) : undefined}
      />
      {lost ? (
        // No second try until we have looked. With a corrected number it would add another person.
        <Button
          label="Check who is in my home"
          busy={loaded.isLoading || saving !== undefined}
          busyLabel="Checking…"
          onPress={() => void reload()}
        />
      ) : (
        <Button
          label="Add household member"
          busy={saving !== undefined}
          busyLabel="Adding…"
          onPress={submit}
        />
      )}
    </>
  );
}

function WhoIsHere({ home }: { home: MyHome }) {
  return (
    <View style={styles.people}>
      <AppText look="heading">In your home now</AppText>
      <Card>
        {home.people.length === 0 && <AppText>Only you.</AppText>}
        {home.people.map(({ id, name, mine }) => (
          // Two pieces of text, so a name in Arabic can't turn the number round.
          <View key={id} accessible>
            <AppText>{name}</AppText>
            {mine?.phone && <AppText colour="inkQuiet">{showPhone(mine.phone)}</AppText>}
          </View>
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({ people: { gap: space.m } });
