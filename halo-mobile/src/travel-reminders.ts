import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

function reminderKey(userId: number) {
  return `halo.travel-reminder-id.${userId}`;
}

function privateNotesKey(userId: number) {
  return `halo.place-private-notes.${userId}`;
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

export async function cancelDailyImOkReminder(userId: number): Promise<void> {
  const existingId = await readKey(reminderKey(userId));
  await writeKey(reminderKey(userId), null);
  if (Platform.OS === 'web' || !existingId) return;
  try {
    if (!requireOptionalNativeModule('ExpoNotificationScheduler')) return;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications: typeof import('expo-notifications') = require('expo-notifications');
    await Notifications.cancelScheduledNotificationAsync(existingId);
  } catch {
    // Ignore when native notifications aren't linked.
  }
}

export async function scheduleDailyImOkReminder(
  userId: number,
  hour: number,
  destinationLabel: string,
): Promise<boolean> {
  await cancelDailyImOkReminder(userId);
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

    const identifier = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Time for a quick “I’m OK”',
        body: `Let your trip circle know you’re safe in ${destinationLabel}.`,
        sound: false,
        data: { kind: 'travel_im_ok' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: Math.min(23, Math.max(7, Math.round(hour))),
        minute: 0,
      },
    });
    await writeKey(reminderKey(userId), identifier);
    return true;
  } catch {
    return false;
  }
}

export async function readPlacePrivateNotes(userId: number): Promise<Record<string, string>> {
  const raw = await readKey(privateNotesKey(userId));
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && v.trim()) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export async function savePlacePrivateNote(
  userId: number,
  placeId: string,
  note: string,
): Promise<Record<string, string>> {
  const current = await readPlacePrivateNotes(userId);
  const next = { ...current };
  const clean = note.trim();
  if (clean) next[placeId] = clean;
  else delete next[placeId];
  await writeKey(privateNotesKey(userId), Object.keys(next).length ? JSON.stringify(next) : null);
  return next;
}

export async function clearPlacePrivateNotes(userId: number): Promise<void> {
  await writeKey(privateNotesKey(userId), null);
}
