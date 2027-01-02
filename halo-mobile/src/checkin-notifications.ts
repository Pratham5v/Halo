import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export const CHECKIN_CATEGORY_ID = 'checkin_due_actions';
export const ARRIVAL_CATEGORY_ID = 'arrival_nudge_actions';
export const DELAY_CATEGORY_ID = 'delay_nudge_actions';
export const ACTION_MARK_SAFE = 'checkin_mark_safe';
export const ACTION_EXTEND_TEN = 'checkin_extend_10';
export const ACTION_EXTEND_SUGGESTED = 'delay_extend_suggested';
export const ACTION_NOT_YET = 'arrival_not_yet';

const ARRIVAL_NUDGE_RADIUS_METERS = 150;
const arrivalNudgeSentInMemory = new Set<string>();
const arrivalNudgeInFlight = new Set<string>();
const delayNudgeSentKeys = new Set<string>();
const delayNudgeInFlight = new Set<string>();

function notifIdKey(journeyId: string) {
  return `halo.checkin-notif.${journeyId}`;
}

function arrivalNudgeKey(journeyId: string) {
  return `halo.arrival-nudge.${journeyId}`;
}

export function distanceMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function isWithinArrivalRadius(
  current: { latitude: number; longitude: number },
  destination: { latitude: number; longitude: number },
): boolean {
  return distanceMeters(current, destination) <= ARRIVAL_NUDGE_RADIUS_METERS;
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

async function ensureArrivalCategory(Notifications: typeof import('expo-notifications')) {
  await Notifications.setNotificationCategoryAsync(ARRIVAL_CATEGORY_ID, [
    {
      identifier: ACTION_MARK_SAFE,
      buttonTitle: 'I’m safe',
      options: { opensAppToForeground: true },
    },
    {
      identifier: ACTION_NOT_YET,
      buttonTitle: 'Not yet',
      options: { opensAppToForeground: false },
    },
  ]);
}

async function hasSentArrivalNudge(journeyId: string): Promise<boolean> {
  if (arrivalNudgeSentInMemory.has(journeyId)) return true;
  const key = arrivalNudgeKey(journeyId);
  if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) === '1';
  try {
    return (await SecureStore.getItemAsync(key)) === '1';
  } catch {
    return false;
  }
}

async function markArrivalNudgeSent(journeyId: string): Promise<void> {
  arrivalNudgeSentInMemory.add(journeyId);
  const key = arrivalNudgeKey(journeyId);
  if (Platform.OS === 'web') {
    globalThis.localStorage?.setItem(key, '1');
    return;
  }
  try {
    await SecureStore.setItemAsync(key, '1');
  } catch {
    // Non-blocking storage fallback.
  }
}

export async function clearArrivalNudge(journeyId: string): Promise<void> {
  arrivalNudgeSentInMemory.delete(journeyId);
  const key = arrivalNudgeKey(journeyId);
  if (Platform.OS === 'web') {
    globalThis.localStorage?.removeItem(key);
    return;
  }
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    // Ignore storage cleanup error.
  }
}

export async function notifyArrivalProximity({
  journeyId,
  label,
}: {
  journeyId: string;
  label?: string;
}): Promise<boolean> {
  if (arrivalNudgeInFlight.has(journeyId) || (await hasSentArrivalNudge(journeyId))) return false;
  arrivalNudgeInFlight.add(journeyId);
  try {
    if (Platform.OS === 'web') {
      await markArrivalNudgeSent(journeyId);
      return true;
    }
    if (!requireOptionalNativeModule('ExpoNotificationScheduler')) return false;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications: typeof import('expo-notifications') = require('expo-notifications');
    const current = await Notifications.getPermissionsAsync();
    if (!current.granted) return false;

    await ensureArrivalCategory(Notifications);
    const title = label ? `Looks like you reached ${label}` : 'Looks like you arrived';
    const body = 'Tap “I’m safe” to let your circle know you made it.';

    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: true,
        categoryIdentifier: ARRIVAL_CATEGORY_ID,
        data: {
          kind: 'journey_arrival_nudge',
          journey_id: journeyId,
          label: label ?? '',
        },
      },
      trigger: null,
    });
    await markArrivalNudgeSent(journeyId);
    return true;
  } catch {
    return false;
  } finally {
    arrivalNudgeInFlight.delete(journeyId);
  }
}

async function ensureDelayCategory(Notifications: typeof import('expo-notifications')) {
  await Notifications.setNotificationCategoryAsync(DELAY_CATEGORY_ID, [
    {
      identifier: ACTION_EXTEND_SUGGESTED,
      buttonTitle: 'Extend ETA',
      options: { opensAppToForeground: true },
    },
    {
      identifier: ACTION_MARK_SAFE,
      buttonTitle: 'I’m safe',
      options: { opensAppToForeground: true },
    },
  ]);
}

export async function notifyDelayRisk({
  journeyId,
  expectedArrivalAt,
  behindMinutes,
  extendMinutes,
  label,
  isWalk,
}: {
  journeyId: string;
  expectedArrivalAt: string;
  behindMinutes: number;
  extendMinutes: number;
  label?: string;
  isWalk?: boolean;
}): Promise<boolean> {
  const dedupeKey = `${journeyId}:${expectedArrivalAt}`;
  if (delayNudgeSentKeys.has(dedupeKey) || delayNudgeInFlight.has(dedupeKey)) return false;
  delayNudgeInFlight.add(dedupeKey);
  try {
    if (Platform.OS === 'web') {
      delayNudgeSentKeys.add(dedupeKey);
      return true;
    }
    if (!requireOptionalNativeModule('ExpoNotificationScheduler')) return false;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications: typeof import('expo-notifications') = require('expo-notifications');
    const current = await Notifications.getPermissionsAsync();
    if (!current.granted) return false;

    await ensureDelayCategory(Notifications);
    const title = isWalk
      ? `Running ~${behindMinutes} min behind`
      : `Traffic may add ~${behindMinutes} min`;
    const body = label
      ? `Tap “Extend ETA” to add +${extendMinutes} min for ${label}.`
      : `Tap “Extend ETA” to add +${extendMinutes} min to your check-in.`;

    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: true,
        categoryIdentifier: DELAY_CATEGORY_ID,
        data: {
          kind: 'journey_delay_nudge',
          journey_id: journeyId,
          expected_arrival_at: expectedArrivalAt,
          extend_minutes: extendMinutes,
          label: label ?? '',
        },
      },
      trigger: null,
    });
    delayNudgeSentKeys.add(dedupeKey);
    return true;
  } catch {
    return false;
  } finally {
    delayNudgeInFlight.delete(dedupeKey);
  }
}

export async function cancelCheckinReminder(journeyId: string): Promise<void> {
  await clearArrivalNudge(journeyId);
  for (const key of delayNudgeSentKeys) {
    if (key.startsWith(`${journeyId}:`)) delayNudgeSentKeys.delete(key);
  }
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
