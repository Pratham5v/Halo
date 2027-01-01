import { DMSans_400Regular } from '@expo-google-fonts/dm-sans/400Regular';
import { DMSans_700Bold } from '@expo-google-fonts/dm-sans/700Bold';
import { PlayfairDisplay_700Bold } from '@expo-google-fonts/playfair-display/700Bold';
import { PlayfairDisplay_800ExtraBold } from '@expo-google-fonts/playfair-display/800ExtraBold';
import { useFonts } from 'expo-font';
import { Stack, useNavigationContainerRef, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { setAnalyticsUser, trackScreen } from '../analytics';
import { color } from '../components/ui';
import { betaAuthEnabled, demoAccounts } from '../api';
import { ShareIntentHandler } from '../components/ShareIntentHandler';
import { PushNotifications } from '../push-notifications';
import { SeasonalThemeProvider } from '../seasonal-theme';
import { initSentry, navigationIntegration, setSentryUser, wrapRootLayout } from '../sentry';
import { SessionProvider, useSession } from '../session';
import { TravelModeProvider } from '../travel-mode';
import { WorkModeProvider } from '../work-mode';

import { s } from '../layout';

initSentry();

function Layout() {
  const [loaded] = useFonts({
    DMSans_400Regular, DMSans_700Bold, PlayfairDisplay_700Bold, PlayfairDisplay_800ExtraBold,
  });
  const navigationRef = useNavigationContainerRef();

  useEffect(() => {
    if (navigationRef) {
      navigationIntegration.registerNavigationContainer(navigationRef);
    }
  }, [navigationRef]);

  return (
    <View style={styles.canvas}>
      <StatusBar style="dark" />
      <View style={styles.app}>
        {loaded ? (
          <SeasonalThemeProvider>
            <SessionProvider>
              <WorkModeProvider>
                <TravelModeProvider>
                  <Navigator />
                </TravelModeProvider>
              </WorkModeProvider>
            </SessionProvider>
          </SeasonalThemeProvider>
        ) : null}
      </View>
    </View>
  );
}

function Navigator() {
  const { ready, account, employee, needsOnboarding, data } = useSession();
  const pathname = usePathname();
  const userId = data?.me.id;
  const circleCount = data?.circles.length;
  const multiMemberCircleCount = data?.circles.filter(circle => circle.members.length >= 2).length;
  const savedJourneyCount = data?.trips.length;
  const emergencyContactCount = data?.emergencyContacts.length;

  useEffect(() => {
    setAnalyticsUser(
      userId ?? null,
      userId !== undefined && circleCount !== undefined
        ? {
            circle_count: circleCount,
            multi_member_circle_count: multiMemberCircleCount ?? 0,
            saved_journey_count: savedJourneyCount ?? 0,
            has_saved_journey: (savedJourneyCount ?? 0) > 0,
            emergency_contact_count: emergencyContactCount ?? 0,
            has_emergency_contact: (emergencyContactCount ?? 0) > 0,
          }
        : undefined,
    );
    setSentryUser(userId ?? null);
  }, [circleCount, emergencyContactCount, multiMemberCircleCount, savedJourneyCount, userId]);

  useEffect(() => {
    if (ready && pathname) trackScreen(pathname);
  }, [pathname, ready]);

  if (!ready) return null;

  return (
    <>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.paper } }}>
        <Stack.Protected guard={!account}>
          <Stack.Screen name="welcome" />
          <Stack.Protected guard={betaAuthEnabled}>
            <Stack.Screen name="email-auth" />
          </Stack.Protected>
          <Stack.Protected guard={demoAccounts.some(demo => demo.name === 'Maya')}>
            <Stack.Screen name="sign-in" />
            <Stack.Screen name="verify-code" />
          </Stack.Protected>
        </Stack.Protected>
        <Stack.Protected guard={Boolean(account) && needsOnboarding}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
        <Stack.Protected guard={Boolean(account) && !needsOnboarding}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="conversation" />
          <Stack.Screen name="work-conversation" />
          <Stack.Screen name="plan-journey" />
          <Stack.Screen name="saved-journeys" />
          <Stack.Screen name="all-journeys" options={{ presentation: 'transparentModal', contentStyle: { backgroundColor: 'transparent' } }} />
          <Stack.Screen name="save-journey" />
          <Stack.Screen name="journey/[id]" />
          <Stack.Screen name="circle/[id]" />
          <Stack.Screen name="my-qr" />
          <Stack.Screen name="scan-qr" options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="connect" />
          <Stack.Screen name="invite" />
          <Stack.Screen name="trip-sharing" />
          <Stack.Screen name="quick-checkin" />
          <Stack.Screen name="travel-prepare" />
          <Stack.Screen name="travel-disruption" />
          <Stack.Screen name="travel-nearby" />
          <Stack.Screen name="travel-offline" />
          <Stack.Screen name="travel-arrival" />
          <Stack.Screen name="travel-city-arrival" />
          <Stack.Screen name="travel-stay" />
          <Stack.Screen name="travel-local-help" />
          <Stack.Screen name="travel-places" />
          <Stack.Screen name="travel-phrases" />
          <Stack.Screen name="travel-pocket-check" />
          <Stack.Screen name="travel-docs" />
          <Stack.Screen name="saved-docs" />
          <Stack.Screen name="halo-log" />
          <Stack.Screen name="halo-log/[id]" />
          <Stack.Screen name="commute-reminders" />
          <Stack.Screen name="delhi-metro" />
          <Stack.Screen name="travel-walkthrough" />
          <Stack.Screen name="travel-help" />
          <Stack.Screen name="travel-issue" />
          <Stack.Screen name="sos" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
          <Stack.Screen name="sos-alert/[id]" />
          <Stack.Protected guard={!employee}>
            <Stack.Screen name="work-journey" /><Stack.Screen name="employee" /><Stack.Screen name="work-sos" /><Stack.Screen name="shift-report" />
          </Stack.Protected>
        </Stack.Protected>
      </Stack>
      {account ? <PushNotifications /> : null}
      {account && !needsOnboarding ? <ShareIntentHandler /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  canvas: { flex: 1, backgroundColor: '#F1EAF3', alignItems: 'center' },
  app: { flex: 1, width: '100%', maxWidth: s(520), backgroundColor: color.paper },
});

export default wrapRootLayout(Layout);
