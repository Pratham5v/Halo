import * as Notifications from 'expo-notifications';
import { usePathname, useRootNavigationState, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { syncPushDevice, usesAndroidPush } from './push-device.android';
import { useSession } from './session';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

if (usesAndroidPush) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export function PushNotifications() {
  return usesAndroidPush ? <AndroidNotifications /> : null;
}

function AndroidNotifications() {
  const { account, api } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const navigationKey = useRootNavigationState()?.key;
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (!account || !api) return;
    function sync(token?: Notifications.DevicePushToken) {
      if (!account || !api) return;
      void syncPushDevice(account, api, token).catch(() => {
        console.warn('Halo could not sync Android push registration. Open the app again to retry.');
      });
    }
    sync();
    const tokenSubscription = Notifications.addPushTokenListener(sync);
    const appSubscription = AppState.addEventListener('change', state => {
      if (state === 'active') sync();
    });
    return () => {
      tokenSubscription.remove();
      appSubscription.remove();
    };
  }, [account, api]);

  useEffect(() => {
    if (!api || !navigationKey || !response) return;
    const data = response.notification.request.content.data;
    Notifications.clearLastNotificationResponse();
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const incidentId = data?.incident_id;
    if (typeof incidentId === 'string' && uuid.test(incidentId)) {
      if (pathname !== `/sos-alert/${incidentId}`) {
        router.navigate({ pathname: '/sos-alert/[id]', params: { id: incidentId } });
      }
      return;
    }
    const journeyId = data?.journey_id;
    if (typeof journeyId === 'string' && uuid.test(journeyId) && pathname !== `/journey/${journeyId}`) {
      router.navigate({ pathname: '/journey/[id]', params: { id: journeyId } });
    }
  }, [api, navigationKey, pathname, response, router]);

  return null;
}
