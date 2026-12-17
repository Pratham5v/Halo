import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { TravelMode } from './saved-journeys';

export const DEFAULT_SOS_QUICK_MESSAGES = [
  "Can't talk right now, please call me",
  "I'm in a cab — watch my location",
  'Please come meet me',
  "I'm safe right now, stay on with me",
];

export type JourneyPrefs = {
  defaultMode: TravelMode;
  defaultGraceMinutes: 5 | 10 | 15;
};

export const DEFAULT_JOURNEY_PREFS: JourneyPrefs = {
  defaultMode: 'cab',
  defaultGraceMinutes: 10,
};

async function readItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) ?? null;
  return SecureStore.getItemAsync(key);
}

async function writeItem(key: string, value: string) {
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, value);
  else await SecureStore.setItemAsync(key, value);
}

export async function readQuickMessages(userId: number): Promise<string[]> {
  try {
    const raw = await readItem(`halo.sos-quick-messages.${userId}`);
    if (!raw) return DEFAULT_SOS_QUICK_MESSAGES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every(item => typeof item === 'string')) {
      return parsed;
    }
  } catch {
    // Fallback to defaults on parse error.
  }
  return DEFAULT_SOS_QUICK_MESSAGES;
}

export async function saveQuickMessages(userId: number, messages: string[]): Promise<void> {
  await writeItem(`halo.sos-quick-messages.${userId}`, JSON.stringify(messages));
}

export async function readJourneyPrefs(userId: number): Promise<JourneyPrefs> {
  try {
    const raw = await readItem(`halo.journey-prefs.${userId}`);
    if (!raw) return DEFAULT_JOURNEY_PREFS;
    const parsed = JSON.parse(raw);
    const mode: TravelMode = ['walk', 'transit', 'cab', 'drive'].includes(parsed?.defaultMode)
      ? parsed.defaultMode
      : DEFAULT_JOURNEY_PREFS.defaultMode;
    const grace: 5 | 10 | 15 = [5, 10, 15].includes(parsed?.defaultGraceMinutes)
      ? parsed.defaultGraceMinutes
      : DEFAULT_JOURNEY_PREFS.defaultGraceMinutes;
    return { defaultMode: mode, defaultGraceMinutes: grace };
  } catch {
    return DEFAULT_JOURNEY_PREFS;
  }
}

export async function saveJourneyPrefs(userId: number, prefs: JourneyPrefs): Promise<void> {
  await writeItem(`halo.journey-prefs.${userId}`, JSON.stringify(prefs));
}
