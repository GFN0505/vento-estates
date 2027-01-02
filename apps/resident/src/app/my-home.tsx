import type { Housemate, MyHome } from "@vento-living/contracts";
import {
  AppText,
  Button,
  Freshness,
  Retry,
  Screen,
  State,
  showPhone,
  space,
  useColours,
  WhenLoaded,
} from "@vento-living/ui-mobile";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback } from "react";
import { Alert, Pressable, StyleSheet, Switch, View } from "react-native";
import { useHome } from "../homes-provider.tsx";
import type { OpenHome } from "../open-home.ts";
import { Card, EstateAdded, WithHome } from "../parts.tsx";
import { describeLink, kindNames, lastDayLine } from "../words.ts";

export default function MyHomePage() {
  return <WithHome>{(open) => <MyHomeScreen open={open} />}</WithHome>;
}

function MyHomeScreen({ open }: { open: OpenHome }) {
  const router = useRouter();
  const { place, loaded, reload, saving, message, lost } = useHome(open);
  const retry = () => void reload();
  // Someone else may have changed it since the last screen.
  useFocusEffect(useCallback(() => void open.reload(), [open]));
  return (
    <Screen
      title="My home"
      intro={`${loaded.data?.label ?? place.label}, ${place.estateName}`}
      back={{ label: "Home", onPress: () => router.back() }}
      refresh={{
        isLoading: loaded.isLoading && loaded.data !== undefined && !saving,
        onRefresh: retry,
      }}
      message={message}
      messageAction={lost && !saving && <Retry busy={loaded.isLoading} onRetry={retry} />}
    >
      {loaded.data && !lost && <Freshness loaded={loaded} onRetry={retry} />}
      <WhenLoaded loaded={loaded} problemTitle="We couldn't load your home" onRetry={retry}>
        {(home) => (home.canManage ? <People open={open} home={home} /> : <NotYours home={home} />)}
      </WhenLoaded>
    </Screen>
  );
}

/** For a household member, and an owner who lives elsewhere. */
function NotYours({ home: { me } }: { home: MyHome }) {
  if (!me.livesHere) {
    return (
      <State
        title="You don't live here"
        message="Only the owner or tenant who lives here can see and change who does. If you live here, tell your estate's manager."
      />
    );
  }
  return (
    <>
      <State
        title="You're a household member"
        message="Only the owner or tenant you live with can see and change who lives here."
      />
      <Card>
        <AppText look="strong">Gate requests</AppText>
        <AppText>
          {me.answersGate ? "You can answer gate requests." : "You can't answer gate requests."}
        </AppText>
      </Card>
    </>
  );
}

function People({ open, home }: { open: OpenHome; home: MyHome }) {
  const router = useRouter();
  const { lost } = useHome(open);
  const mine = home.people.filter((person) => person.mine);
  const others = home.people.filter((person) => !person.mine);
  return (
    <>
      <EstateAdded home={home} />
      <Card>
        <AppText look="strong">You</AppText>
        <AppText colour="inkQuiet">{describeLink(home.me)}</AppText>
        {home.me.lastDay && <AppText>{lastDayLine(home.me.lastDay)}</AppText>}
      </Card>
      <View style={styles.section}>
        <AppText look="heading">Your household</AppText>
        {mine.length === 0 && (
          <AppText colour="inkQuiet">Nobody yet. Add the people who live with you.</AppText>
        )}
        {mine.map((person) => (
          <Member key={person.id} open={open} person={person} homeLabel={home.label} />
        ))}
        {home.placesLeft === 0 ? (
          <AppText colour="inkQuiet">
            No more people can be added to this home now. Someone who was added in the app has to be
            removed first.
          </AppText>
        ) : (
          // Not until we know who is here. A second try with a corrected number adds another person.
          !lost && (
            <Button
              label="Add household member"
              onPress={() => router.navigate("/add-household-member")}
            />
          )
        )}
      </View>
      {others.length > 0 && (
        <View style={styles.section}>
          <AppText look="heading">Also living here</AppText>
          <AppText colour="inkQuiet">You can't change these people.</AppText>
          {others.map((person) => (
            <Card key={person.id}>
              <PersonLines person={person} />
            </Card>
          ))}
        </View>
      )}
    </>
  );
}

function PersonLines({
  person: { name, kind, lastDay, mine, addedByEstate },
}: {
  person: Housemate;
}) {
  return (
    <View accessible>
      <AppText look="strong">{name}</AppText>
      {mine?.phone && <AppText>{showPhone(mine.phone)}</AppText>}
      <AppText colour="inkQuiet">
        {mine ? (addedByEstate ? "Added by the estate" : "Added by you") : kindNames[kind]}
      </AppText>
      {lastDay && <AppText>{lastDayLine(lastDay)}</AppText>}
    </View>
  );
}

/** Someone in this person's own household, whom they can change. */
function Member({
  open,
  person,
  homeLabel,
}: {
  open: OpenHome;
  person: Housemate;
  homeLabel: string;
}) {
  const colours = useColours();
  const { saving, lost, remove, setAnswersGate } = useHome(open);
  const isMine = saving !== undefined && "id" in saving && saving.id === person.id;
  const answersGate =
    isMine && saving.what === "gate" ? saving.on : (person.mine?.answersGate ?? false);
  const isLocked = saving !== undefined || lost !== undefined;
  const change = () => void setAnswersGate(person, !answersGate);
  const askToRemove = () =>
    Alert.alert(
      `Remove ${person.name}?`,
      `They lose access to ${homeLabel} straight away. You can add them again later.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Remove", style: "destructive", onPress: () => void remove(person) },
      ],
      { cancelable: true },
    );
  return (
    <Card>
      <PersonLines person={person} />
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel={`${person.name} can answer gate requests`}
        accessibilityState={{ checked: answersGate, disabled: isLocked, busy: isMine }}
        disabled={isLocked}
        onPress={change}
        style={styles.switch}
      >
        <AppText style={styles.grow}>Can answer gate requests</AppText>
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
          <Switch
            value={answersGate}
            disabled={isLocked}
            trackColor={{ false: colours.controlLine, true: colours.action }}
            thumbColor={colours.onAction}
          />
        </View>
      </Pressable>
      <Button
        look="danger"
        label="Remove"
        spokenLabel={`Remove ${person.name}`}
        busy={isMine && saving.what === "remove"}
        busyLabel="Removing…"
        disabled={isLocked}
        onPress={askToRemove}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.m },
  switch: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: 48 },
  grow: { flex: 1 },
});
