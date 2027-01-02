import type { Housemate, MyHome } from "@vento-living/contracts";
import {
  AppText,
  Button,
  CheckNow,
  Confirm,
  Freshness,
  faded,
  isolate,
  Screen,
  State,
  showPhone,
  space,
  useColours,
  WhenLoaded,
} from "@vento-living/ui-mobile";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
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
      messageAction={lost && !saving && <CheckNow busy={loaded.isLoading} onCheck={retry} />}
    >
      {loaded.data && !lost && <Freshness loaded={loaded} onRetry={retry} />}
      <WhenLoaded loaded={loaded} problemTitle="We couldn't load your home" onRetry={retry}>
        {(home) => (home.canManage ? <People open={open} home={home} /> : <NotYours home={home} />)}
      </WhenLoaded>
    </Screen>
  );
}

/** The requests come in a later stage, so this mustn't sound as if they work now. */
const gateRequestsLater =
  "Coming later: when a visitor comes without a pass, the guard can ask your home.";

/** For a household member, and an owner who lives elsewhere. */
function NotYours({ home: { me } }: { home: MyHome }) {
  if (!me.livesHere) {
    return (
      <State
        title="You don't live here"
        message="Only the owner or tenant who lives here can see or change who lives here. If you live here, tell your estate's manager."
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
        <AppText colour="inkQuiet">{gateRequestsLater}</AppText>
      </Card>
    </>
  );
}

function People({ open, home }: { open: OpenHome; home: MyHome }) {
  const router = useRouter();
  const { lost, saving } = useHome(open);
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
        {mine.length > 0 && <AppText colour="inkQuiet">{gateRequestsLater}</AppText>}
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
              disabled={saving !== undefined}
              onPress={() => {
                // Before the form opens, or it could take old good news for its own and close.
                open.openForm();
                router.navigate("/add-household-member");
              }}
            />
          )
        )}
      </View>
      {others.length > 0 && (
        <View style={styles.section}>
          <AppText look="heading">Also living here</AppText>
          <AppText colour="inkQuiet">
            They aren't in your household, so you can't change them.
          </AppText>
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
  const [isAsking, setAsking] = useState(false);
  const isLocked = saving !== undefined || lost !== undefined;
  const change = () => void setAnswersGate(person, !answersGate);
  // Two people can have the same name.
  const number = person.mine?.phone ? ` Their number is ${showPhone(person.mine.phone)}.` : "";
  return (
    <Card>
      <PersonLines person={person} />
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel={`${person.name} can answer gate requests`}
        accessibilityState={{ checked: answersGate, disabled: isLocked, busy: isMine }}
        disabled={isLocked}
        onPress={change}
        style={[styles.switch, isLocked && !isMine && faded]}
      >
        <AppText style={styles.grow}>Can answer gate requests</AppText>
        {/* The colour alone doesn't say it to everyone. */}
        <AppText colour="inkQuiet">{answersGate ? "On" : "Off"}</AppText>
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
          <Switch
            value={answersGate}
            trackColor={{ false: colours.controlLine, true: colours.action }}
            thumbColor={colours.onAction}
          />
        </View>
      </Pressable>
      <Button
        look="quietDanger"
        label="Remove"
        spokenLabel={`Remove ${person.name}`}
        busy={isMine && saving.what === "remove"}
        busyLabel="Removing…"
        spokenBusyLabel={`Removing ${person.name}…`}
        disabled={isLocked}
        onPress={() => setAsking(true)}
      />
      {isAsking && (
        <Confirm
          title={`Remove ${isolate(person.name)}?`}
          message={`They lose access to ${homeLabel} straight away.${number} You can add them again later.`}
          action="Remove"
          onConfirm={() => void remove(person)}
          onClose={() => setAsking(false)}
        />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.m },
  switch: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: 48 },
  grow: { flex: 1 },
});
