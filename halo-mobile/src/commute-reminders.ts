import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export type CommuteReminderPrefs = {
  enabled: boolean;
  routeLabel: string;
  hour: number;
  minute: number;
  leadMinutes: 5 | 10 | 15;
};

export const COMMUTE_CATEGORY_ID = 'commute_reminder_actions';
export const ACTION_START_COMMUTE = 'start_commute';
export const ACTION_SNOOZE_COMMUTE = 'snooze_commute';
export const ACTION_SKIP_COMMUTE = 'skip_commute';

export const DEFAULT_COMMUTE_REMINDER: CommuteReminderPrefs = {
  enabled: false,
  routeLabel: 'Office to Home',
  hour: 17,
  minute: 45,
  leadMinutes: 5,
};

function prefsKey(userId: number) {
  return `halo.commute-reminder.${userId}`;
}

function notifIdKey(userId: number) {
  return `halo.commute-reminder-notif.${userId}`;
}

async function readKey(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) ?? null;
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function writeKey(key: string, value: string | null): Promise<void> {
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

export function formatTime12h(hour24: number, minute: number): string {
  const h = ((hour24 % 24) + 24) % 24;
  const m = ((minute % 60) + 60) % 60;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const display = h % 12 === 0 ? 12 : h % 12;
  return `${display}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function computeReminderTime(hour24: number, minute: number, leadMinutes: number): {
  hour: number;
  minute: number;
  label: string;
} {
  const total = ((hour24 * 60 + minute - leadMinutes) % 1440 + 1440) % 1440;
  const hour = Math.floor(total / 60);
  const min = total % 60;
  return { hour, minute: min, label: formatTime12h(hour, min) };
}

export async function readCommuteReminder(userId: number): Promise<CommuteReminderPrefs> {
  const raw = await readKey(prefsKey(userId));
  if (!raw) return DEFAULT_COMMUTE_REMINDER;
  try {
    const parsed = JSON.parse(raw);
    const lead = parsed?.leadMinutes === 10 || parsed?.leadMinutes === 15 ? parsed.leadMinutes : 5;
    return {
      enabled: Boolean(parsed?.enabled),
      routeLabel: typeof parsed?.routeLabel === 'string' && parsed.routeLabel.trim()
        ? parsed.routeLabel.trim()
        : DEFAULT_COMMUTE_REMINDER.routeLabel,
      hour: typeof parsed?.hour === 'number' && parsed.hour >= 0 && parsed.hour <= 23
        ? Math.round(parsed.hour)
        : 17,
      minute: typeof parsed?.minute === 'number' && parsed.minute >= 0 && parsed.minute <= 59
        ? Math.round(parsed.minute)
        : 45,
      leadMinutes: lead,
    };
  } catch {
    return DEFAULT_COMMUTE_REMINDER;
  }
}

export async function cancelCommuteReminderNotification(userId: number): Promise<void> {
  const existingId = await readKey(notifIdKey(userId));
  await writeKey(notifIdKey(userId), null);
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

async function ensureNotificationCategory(
  Notifications: typeof import('expo-notifications'),
  routeLabel: string,
) {
  const shortLabel = routeLabel.length > 18 ? 'trip' : routeLabel;
  await Notifications.setNotificationCategoryAsync(COMMUTE_CATEGORY_ID, [
    {
      identifier: ACTION_START_COMMUTE,
      buttonTitle: `Start ${shortLabel}`,
      options: { opensAppToForeground: true },
    },
    {
      identifier: ACTION_SNOOZE_COMMUTE,
      buttonTitle: 'Snooze 15 min',
      options: { opensAppToForeground: false },
    },
    {
      identifier: ACTION_SKIP_COMMUTE,
      buttonTitle: 'Skip today',
      options: { opensAppToForeground: false, isDestructive: false },
    },
  ]);
}

export async function snoozeCommuteReminder(routeLabel: string): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    if (!requireOptionalNativeModule('ExpoNotificationScheduler')) return false;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications: typeof import('expo-notifications') = require('expo-notifications');
    await ensureNotificationCategory(Notifications, routeLabel);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `Time to start ${routeLabel}`,
        body: 'Snoozed reminder · Ready when you head out.',
        sound: true,
        categoryIdentifier: COMMUTE_CATEGORY_ID,
        data: { kind: 'commute_reminder', routeLabel },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: 15 * 60,
      },
    });
    return true;
  } catch {
    return false;
  }
}

export async function sendTestCommuteReminder(prefs: CommuteReminderPrefs): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    if (!requireOptionalNativeModule('ExpoNotificationScheduler')) return false;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications: typeof import('expo-notifications') = require('expo-notifications');
    const current = await Notifications.getPermissionsAsync();
    let granted = current.granted;
    if (!granted) {
      const requested = await Notifications.requestPermissionsAsync();
      granted = requested.granted;
    }
    if (!granted) return false;
    const label = prefs.routeLabel.trim() || 'Office to Home';
    await ensureNotificationCategory(Notifications, label);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `Time to start ${label}`,
        body: `You usually leave at ${formatTime12h(prefs.hour, prefs.minute)}.`,
        sound: true,
        categoryIdentifier: COMMUTE_CATEGORY_ID,
        data: { kind: 'commute_reminder', routeLabel: label, test: true },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: 3,
      },
    });
    return true;
  } catch {
    return false;
  }
}

export async function saveCommuteReminder(
  userId: number,
  prefs: CommuteReminderPrefs,
): Promise<{ scheduled: boolean }> {
  await writeKey(prefsKey(userId), JSON.stringify(prefs));
  await cancelCommuteReminderNotification(userId);
  if (!prefs.enabled || Platform.OS === 'web') return { scheduled: false };

  const fire = computeReminderTime(prefs.hour, prefs.minute, prefs.leadMinutes);
  try {
    if (!requireOptionalNativeModule('ExpoNotificationScheduler')) return { scheduled: false };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications: typeof import('expo-notifications') = require('expo-notifications');
    const current = await Notifications.getPermissionsAsync();
    let granted = current.granted;
    if (!granted) {
      const requested = await Notifications.requestPermissionsAsync();
      granted = requested.granted;
    }
    if (!granted) return { scheduled: false };

    await ensureNotificationCategory(Notifications, prefs.routeLabel);
    const identifier = await Notifications.scheduleNotificationAsync({
      content: {
        title: `Time to start ${prefs.routeLabel}`,
        body: `You usually leave at ${formatTime12h(prefs.hour, prefs.minute)}.`,
        sound: true,
        categoryIdentifier: COMMUTE_CATEGORY_ID,
        data: { kind: 'commute_reminder', routeLabel: prefs.routeLabel },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: fire.hour,
        minute: fire.minute,
      },
    });
    await writeKey(notifIdKey(userId), identifier);
    return { scheduled: true };
  } catch {
    return { scheduled: false };
  }
}
