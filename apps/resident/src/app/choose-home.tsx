import type { MyHomes } from "@vento-living/contracts";
import {
  AppText,
  Button,
  Freshness,
  Notice,
  Retry,
  Screen,
  State,
  space,
  useSession,
  WhenLoaded,
} from "@vento-living/ui-mobile";
import { StyleSheet, View } from "react-native";
import { useHomes } from "../homes-provider.tsx";
import type { Place } from "../open-home.ts";
import { RowButton } from "../parts.tsx";
import { describeLink } from "../words.ts";

export default function ChooseHome() {
  const { signOut } = useSession();
  const { list, notice, reload, choose } = useHomes();
  const retry = () => void reload();
  return (
    <Screen
      title={list.data?.homes.length ? "Choose home" : "Your home"}
      refresh={{ isLoading: list.isLoading && list.data !== undefined, onRefresh: retry }}
    >
      {notice && <Notice tone="warning" text={notice} />}
      {list.data && <Freshness loaded={list} onRetry={retry} />}
      <WhenLoaded loaded={list} problemTitle="We couldn't load your homes" onRetry={retry}>
        {({ homes, incomplete }) => (
          <>
            {incomplete && (
              <Notice
                tone="warning"
                text="Some of your homes couldn't be loaded. You still have them."
                action={<Retry busy={list.isLoading} onRetry={retry} />}
              />
            )}
            {homes.length === 0 && !incomplete && (
              <State
                title="No home is linked to your number"
                message="Ask your estate's manager, or the person you live with, to add the number you signed in with."
                action={
                  <Button
                    look="secondary"
                    label="Check again"
                    busy={list.isLoading}
                    busyLabel="Checking…"
                    onPress={retry}
                  />
                }
              />
            )}
            {byEstate(homes).map(({ estateId, estateName, homes }) => (
              <View key={estateId} style={styles.estate}>
                <AppText look="heading">{estateName}</AppText>
                {homes.map((home) => (
                  <RowButton
                    key={home.homeId}
                    title={home.label}
                    detail={describeLink(home)}
                    onPress={() => choose(home)}
                  />
                ))}
              </View>
            ))}
          </>
        )}
      </WhenLoaded>
      <Button look="quiet" label="Sign out" onPress={signOut} />
    </Screen>
  );
}

/** The server sends each estate's homes together. Two estates can have the same name. */
function byEstate(homes: MyHomes["homes"]) {
  const estates = new Map<string, { estateId: string; estateName: string; homes: Place[] }>();
  for (const home of homes) {
    const { estateId, estateName } = home;
    const estate = estates.get(estateId) ?? { estateId, estateName, homes: [] };
    estate.homes.push(home);
    estates.set(estateId, estate);
  }
  return [...estates.values()];
}

const styles = StyleSheet.create({ estate: { gap: space.m } });
