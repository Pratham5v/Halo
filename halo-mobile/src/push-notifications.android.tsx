import * as Notifications from 'expo-notifications';
import { usePathname, useRootNavigationState, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import {
  ACTION_EXTEND_SUGGESTED,
  ACTION_EXTEND_TEN,
  ACTION_MARK_SAFE,
  ACTION_NOT_YET,
  cancelCheckinReminder,
  scheduleCheckinReminder,
} from './checkin-notifications';
import {
  ACTION_SKIP_COMMUTE,
  ACTION_SNOOZE_COMMUTE,
  ACTION_START_COMMUTE,
  snoozeCommuteReminder,
} from './commute-reminders';
import { enqueueJourneyAction, isOfflineOrNetworkError } from './offline-queue';
import { syncPushDevice, usesAndroidPush } from './push-device.android';
import { useWorkMode } from './work-mode';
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
  const { account, api, employee, refresh } = useSession();
  const { mode } = useWorkMode();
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
    if (data?.kind === 'journey_delay_nudge') {
      const journeyId = data.journey_id;
      if (typeof journeyId !== 'string' || !uuid.test(journeyId)) return;
      if (response.actionIdentifier === ACTION_MARK_SAFE) {
        void (async () => {
          await cancelCheckinReminder(journeyId);
          try {
            await api.arrive(journeyId);
          } catch (err) {
            if (account && isOfflineOrNetworkError(err)) {
              await enqueueJourneyAction(account, { journeyId, kind: 'arrive' });
            }
          }
          await refresh();
          router.navigate({ pathname: '/journey/[id]', params: { id: journeyId } });
        })();
        return;
      }
      if (response.actionIdentifier === ACTION_EXTEND_SUGGESTED) {
        const extendMinutes = typeof data.extend_minutes === 'number' && data.extend_minutes >= 1 && data.extend_minutes <= 180
          ? data.extend_minutes
          : 10;
        const baseMs = typeof data.expected_arrival_at === 'string' && Number.isFinite(Date.parse(data.expected_arrival_at))
          ? Math.max(Date.now(), Date.parse(data.expected_arrival_at))
          : Date.now();
        const nextIso = new Date(baseMs + extendMinutes * 60_000).toISOString();
        const label = typeof data.label === 'string' && data.label.trim() ? data.label.trim() : undefined;
        void (async () => {
          try {
            await api.eta(journeyId, nextIso);
          } catch (err) {
            if (account && isOfflineOrNetworkError(err)) {
              await enqueueJourneyAction(account, {
                journeyId,
                kind: 'eta',
                expectedArrivalAt: nextIso,
                label,
                isCheckin: false,
              });
            }
          }
          await scheduleCheckinReminder({ journeyId, expectedArrivalAt: nextIso, label, isCheckin: false });
          await refresh();
        })();
        return;
      }
      if (response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER && pathname !== `/journey/${journeyId}`) {
        router.navigate({ pathname: '/journey/[id]', params: { id: journeyId } });
      }
      return;
    }
    if (data?.kind === 'journey_arrival_nudge') {
      const journeyId = data.journey_id;
      if (typeof journeyId !== 'string' || !uuid.test(journeyId)) return;
      if (response.actionIdentifier === ACTION_NOT_YET) {
        return;
      }
      if (response.actionIdentifier === ACTION_MARK_SAFE) {
        void (async () => {
          await cancelCheckinReminder(journeyId);
          try {
            await api.arrive(journeyId);
          } catch (err) {
            if (account && isOfflineOrNetworkError(err)) {
              await enqueueJourneyAction(account, { journeyId, kind: 'arrive' });
            }
          }
          await refresh();
          router.navigate({ pathname: '/journey/[id]', params: { id: journeyId } });
        })();
        return;
      }
      if (response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER && pathname !== `/journey/${journeyId}`) {
        router.navigate({ pathname: '/journey/[id]', params: { id: journeyId } });
      }
      return;
    }
    if (data?.kind === 'journey_checkin_due') {
      const journeyId = data.journey_id;
      if (typeof journeyId !== 'string' || !uuid.test(journeyId)) return;
      if (response.actionIdentifier === ACTION_MARK_SAFE) {
        void (async () => {
          await cancelCheckinReminder(journeyId);
          try {
            await api.arrive(journeyId);
          } catch (err) {
            if (account && isOfflineOrNetworkError(err)) {
              await enqueueJourneyAction(account, { journeyId, kind: 'arrive' });
            }
          }
          await refresh();
          router.navigate({ pathname: '/journey/[id]', params: { id: journeyId } });
        })();
        return;
      }
      if (response.actionIdentifier === ACTION_EXTEND_TEN) {
        const nextIso = new Date(Date.now() + 10 * 60_000).toISOString();
        const label = typeof data.label === 'string' && data.label.trim() ? data.label.trim() : undefined;
        const isCheckin = Boolean(data.is_checkin);
        void (async () => {
          try {
            await api.eta(journeyId, nextIso);
          } catch (err) {
            if (account && isOfflineOrNetworkError(err)) {
              await enqueueJourneyAction(account, {
                journeyId,
                kind: 'eta',
                expectedArrivalAt: nextIso,
                label,
                isCheckin,
              });
            }
          }
          await scheduleCheckinReminder({ journeyId, expectedArrivalAt: nextIso, label, isCheckin });
          await refresh();
        })();
        return;
      }
      if (response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER && pathname !== `/journey/${journeyId}`) {
        router.navigate({ pathname: '/journey/[id]', params: { id: journeyId } });
      }
      return;
    }
    if (data?.kind === 'commute_reminder') {
      const routeLabel = typeof data.routeLabel === 'string' && data.routeLabel.trim()
        ? data.routeLabel.trim()
        : 'Office to Home';
      if (response.actionIdentifier === ACTION_SKIP_COMMUTE) {
        return;
      }
      if (response.actionIdentifier === ACTION_SNOOZE_COMMUTE) {
        void snoozeCommuteReminder(routeLabel);
        return;
      }
      if (
        response.actionIdentifier === ACTION_START_COMMUTE ||
        response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER
      ) {
        router.navigate('/plan-journey');
      }
      return;
    }
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const shift = data?.shift_id;
    if (typeof shift === 'string' && data?.kind === 'shift_complete') {
      if (uuid.test(shift) || (shift === 'demo' && data.demoKey === 'halo.work.evening.v1.' + encodeURIComponent(account ?? '').replaceAll('%', '_'))) {
        if (mode !== 'work' || employee) return;
        router.navigate({ pathname: '/shift-report', params: { id: shift } });
      }
      return;
    }
    const incidentId = data?.incident_id;
    if (typeof incidentId === 'string' && uuid.test(incidentId)) {
      if (!employee && mode === 'work' && data?.kind === 'sos_raised') {
        router.navigate({ pathname: '/work-sos', params: { id: incidentId } });
      } else if (pathname !== `/sos-alert/${incidentId}`) {
        router.navigate({ pathname: '/sos-alert/[id]', params: { id: incidentId } });
      }
      return;
    }
    const journeyId = data?.journey_id;
    if (typeof journeyId === 'string' && uuid.test(journeyId) && pathname !== `/journey/${journeyId}`) {
      router.navigate({ pathname: '/journey/[id]', params: { id: journeyId } });
    }
  }, [account, api, navigationKey, pathname, refresh, response, router, mode, employee]);

  return null;
}
