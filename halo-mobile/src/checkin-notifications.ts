import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export const CHECKIN_CATEGORY_ID = 'checkin_due_actions';
export const ACTION_MARK_SAFE = 'checkin_mark_safe';
export const ACTION_EXTEND_TEN = 'checkin_extend_10';

function notifIdKey(journeyId: string) {
  return `halo.checkin-notif.${journeyId}`;
}

async function readStoredId(journeyId: string): Promise<string | null> {
  const key = notifIdKey(journeyId);
  if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) ?? null;
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function writeStoredId(journeyId: string, value: string | null): Promise<void> {
  const key = notifIdKey(journeyId);
  if (Platform.OS === 'web') {
    if (value === null) globalThis.localStorage?.removeItem(key);
    else globalThis.localStorage?.setItem(key, value);
    return;
  }
  try {
    if (value === null) await SecureStore.deleteItemAsync(key);
    else await SecureStore.setItemAsync(key, value);
  } catch {
    // Non-blocking storage fallback.
  }
}

async function ensureCheckinCategory(Notifications: typeof import('expo-notifications')) {
  await Notifications.setNotificationCategoryAsync(CHECKIN_CATEGORY_ID, [
    {
      identifier: ACTION_MARK_SAFE,
      buttonTitle: 'I’m safe',
      options: { opensAppToForeground: true },
    },
    {
      identifier: ACTION_EXTEND_TEN,
      buttonTitle: '+10 min',
      options: { opensAppToForeground: true },
    },
  ]);
}

export async function cancelCheckinReminder(journeyId: string): Promise<void> {
  const existingId = await readStoredId(journeyId);
  await writeStoredId(journeyId, null);
  if (Platform.OS === 'web' || !existingId) return;
  try {
    if (!requireOptionalNativeModule('ExpoNotificationScheduler')) return;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications: typeof import('expo-notifications') = require('expo-notifications');
    await Notifications.cancelScheduledNotificationAsync(existingId);
  } catch {
    // Ignore when native module isn't linked.
  }
}

export async function scheduleCheckinReminder({
  journeyId,
  expectedArrivalAt,
  label,
  isCheckin,
}: {
  journeyId: string;
  expectedArrivalAt: string;
  label?: string;
  isCheckin?: boolean;
}): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    if (!requireOptionalNativeModule('ExpoNotificationScheduler')) return false;
    await cancelCheckinReminder(journeyId);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications: typeof import('expo-notifications') = require('expo-notifications');
    const current = await Notifications.getPermissionsAsync();
    let granted = current.granted;
    if (!granted && current.canAskAgain) {
      const requested = await Notifications.requestPermissionsAsync();
      granted = requested.granted;
    }
    if (!granted) return false;

    const targetMs = Date.parse(expectedArrivalAt);
    if (!Number.isFinite(targetMs)) return false;
    const delaySeconds = Math.max(5, Math.round((targetMs - Date.now()) / 1000));

    await ensureCheckinCategory(Notifications);
    const title = isCheckin
      ? 'Time to check in'
      : label
        ? `Did you reach ${label}?`
        : 'Time to check in';
    const body = isCheckin
      ? 'Tap “I’m safe” to let your circle know right away.'
      : 'Tap “I’m safe” to notify your circle that you arrived.';

    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: true,
        categoryIdentifier: CHECKIN_CATEGORY_ID,
        data: {
          kind: 'journey_checkin_due',
          journey_id: journeyId,
          is_checkin: Boolean(isCheckin),
          label: label ?? '',
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: delaySeconds,
      },
    });
    await writeStoredId(journeyId, id);
    return true;
  } catch {
    return false;
  }
}
