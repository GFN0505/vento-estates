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
  WhenLoaded,
} from "@vento-living/ui-mobile";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useHome } from "../homes-provider.tsx";
import type { OpenHome } from "../open-home.ts";
import { Card, WithHome } from "../parts.tsx";

export default function AddHouseholdMember() {
  return <WithHome>{(open) => <AddScreen open={open} />}</WithHome>;
}

function AddScreen({ open }: { open: OpenHome }) {
  const router = useRouter();
  const { loaded, reload, message } = useHome(open);
  const retry = () => void reload();
  return (
    <Screen
      title="Add household member"
      intro="We don't text people when you add them, so let them know yourself."
      back={{ label: "My home", onPress: () => router.back() }}
      message={message}
    >
      <WhenLoaded loaded={loaded} problemTitle="We couldn't load your home" onRetry={retry}>
        {(home) =>
          home.canManage ? (
            <AddForm open={open} home={home} />
          ) : (
            <State
              title="You can't add anyone now"
              message="Only an owner or tenant who lives here can add people. Nothing was saved."
            />
          )
        }
      </WhenLoaded>
    </Screen>
  );
}

function AddForm({ open, home }: { open: OpenHome; home: MyHome }) {
  const router = useRouter();
  const { loaded, reload, add, openForm, closeForm, saving, message, lost, seePeople } =
    useHome(open);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [isChecked, setChecked] = useState(false);
  const nameField = useRef<FieldRef>(null);
  const phoneField = useRef<FieldRef>(null);

  useEffect(() => {
    openForm();
    return closeForm;
  }, [openForm, closeForm]);
  const isAdded = message?.tone === "good";
  useEffect(() => {
    if (isAdded) router.back();
  }, [isAdded, router]);

  const name = tidyText(fullName);
  const nameProblem = name ? undefined : "Enter a name.";
  const phoneProblem = phoneError(phone);
  const submit = () => {
    setChecked(true);
    if (nameProblem) return nameField.current?.focus();
    const number = normalisePhone(phone);
    if (!number) return phoneField.current?.focus();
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
        value={fullName}
        onChangeText={setFullName}
        returnKeyType="next"
        onSubmitEditing={() => phoneField.current?.focus()}
        editable={!saving}
        error={isChecked ? nameProblem : undefined}
      />
      <PhoneField
        ref={phoneField}
        label="Phone number"
        hint="They sign in with this number. Check it with them, because one wrong digit lets a stranger in."
        value={phone}
        onChangeText={setPhone}
        editable={!saving}
        error={isChecked ? phoneProblem : undefined}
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
          <AppText key={id}>{mine?.phone ? `${name}, ${showPhone(mine.phone)}` : name}</AppText>
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({ people: { gap: space.m } });
