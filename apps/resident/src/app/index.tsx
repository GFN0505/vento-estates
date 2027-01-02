import {
  Button,
  Freshness,
  Notice,
  QuietButtons,
  Screen,
  showDay,
  useSession,
  WhenLoaded,
} from "@vento-living/ui-mobile";
import { useRouter } from "expo-router";
import { useHome, useHomes } from "../homes-provider.tsx";
import type { OpenHome } from "../open-home.ts";
import { EstateAdded, RowButton, WithHome } from "../parts.tsx";
import { describeHousehold } from "../words.ts";

export default function Home() {
  return <WithHome>{(open) => <HomeScreen open={open} />}</WithHome>;
}

function HomeScreen({ open }: { open: OpenHome }) {
  const router = useRouter();
  const { signOut } = useSession();
  const { list, chooseAnother } = useHomes();
  const { place, loaded, reload } = useHome(open);
  const retry = () => void reload();
  const hasOthers = list.data && (list.data.homes.length > 1 || list.data.incomplete);
  return (
    <Screen
      title={loaded.data?.label ?? place.label}
      intro={place.estateName}
      refresh={{ isLoading: loaded.isLoading && loaded.data !== undefined, onRefresh: retry }}
    >
      {loaded.data && <Freshness loaded={loaded} onRetry={retry} />}
      <WhenLoaded loaded={loaded} problemTitle="We couldn't load your home" onRetry={retry}>
        {(home) => (
          <>
            <EstateAdded home={home} />
            {home.me.lastDay && (
              <Notice text={`Your last day at ${home.label} is ${showDay(home.me.lastDay)}.`} />
            )}
            <RowButton
              title="My home"
              detail={describeHousehold(home)}
              onPress={() => router.navigate("/my-home")}
            />
          </>
        )}
      </WhenLoaded>
      <QuietButtons>
        {hasOthers && <Button look="quiet" label="Choose another home" onPress={chooseAnother} />}
        <Button look="quiet" label="Sign out" onPress={signOut} />
      </QuietButtons>
    </Screen>
  );
}
