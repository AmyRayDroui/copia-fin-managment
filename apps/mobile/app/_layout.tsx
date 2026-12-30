import {
  Heebo_400Regular,
  Heebo_700Bold,
  Heebo_800ExtraBold,
} from '@expo-google-fonts/heebo';
import {
  Nunito_400Regular,
  Nunito_700Bold,
  Nunito_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/nunito';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppText } from '../src/components/ui';
import { CLERK_PUBLISHABLE_KEY } from '../src/config';
import { DemoRoot } from '../src/demo/enabled';
import { fontFamily } from '../src/lib/theme/tokens';
import { syncReminders } from '../src/platform/notifications';
import { AppProvider, useApp } from '../src/providers/app';
import { ClerkRoot } from '../src/providers/clerk';
import { useSession } from '../src/providers/session';

void SplashScreen.preventAutoHideAsync();

/** The signed-in app (tabs) or the sign-in screen: the route guard follows the session. */
function Shell() {
  const { signedIn } = useSession();
  const { t, locale, scheme, colors } = useApp();
  useEffect(() => {
    void SplashScreen.hideAsync();
  }, []);
  // The names of someone's bills must not turn up after they signed out.
  useEffect(() => {
    if (!signedIn) void syncReminders([]);
  }, [signedIn]);
  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="import"
            options={{
              headerShown: true,
              title: t('ingestion.title'),
              headerBackButtonDisplayMode: 'minimal',
              headerShadowVisible: false,
              headerStyle: { backgroundColor: colors.bg },
              headerTintColor: colors.ink,
              headerTitleStyle: { fontFamily: fontFamily(locale, 'extrabold') },
            }}
          />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

function MissingKey() {
  const { t, colors } = useApp();
  useEffect(() => {
    void SplashScreen.hideAsync();
  }, []);
  return (
    <AppText
      accessibilityRole="alert"
      color={colors.exp}
      style={{ padding: 24, marginTop: 64 }}
    >
      {t('mobile.config.missingKey')}
    </AppText>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Nunito_400Regular,
    Nunito_700Bold,
    Nunito_800ExtraBold,
    Heebo_400Regular,
    Heebo_700Bold,
    Heebo_800ExtraBold,
  });
  if (!fontsLoaded) return null;
  return (
    <SafeAreaProvider>
      <AppProvider>
        {DemoRoot ? (
          <DemoRoot>
            <Shell />
          </DemoRoot>
        ) : CLERK_PUBLISHABLE_KEY ? (
          <ClerkRoot>
            <Shell />
          </ClerkRoot>
        ) : (
          <MissingKey />
        )}
      </AppProvider>
    </SafeAreaProvider>
  );
}
