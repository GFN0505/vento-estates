import { SessionProvider, useColours, useSession } from "@vento-living/ui-mobile";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar, useColorScheme } from "react-native";
import { HomesProvider, useOpenHome } from "../homes-provider.tsx";
import { session } from "../session.ts";

export default function Layout() {
  const isDark = useColorScheme() === "dark";
  return (
    <ThemeProvider value={isDark ? DarkTheme : DefaultTheme}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
      <SessionProvider session={session}>
        <HomesProvider>
          <Screens />
        </HomesProvider>
      </SessionProvider>
    </ThemeProvider>
  );
}

/** Each of the three groups closes the others, so signing out or losing a home closes its screens. */
function Screens() {
  const { paper } = useColours();
  const { status } = useSession().state;
  const hasHome = useOpenHome() !== undefined;
  if (status === "loading") return null;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: paper } }}>
      <Stack.Protected guard={status === "signed_in" && hasHome}>
        <Stack.Screen name="index" />
        <Stack.Screen name="my-home" />
        <Stack.Screen name="add-household-member" />
      </Stack.Protected>
      <Stack.Protected guard={status === "signed_in" && !hasHome}>
        <Stack.Screen name="choose-home" />
      </Stack.Protected>
      <Stack.Protected guard={status === "signed_out"}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}
