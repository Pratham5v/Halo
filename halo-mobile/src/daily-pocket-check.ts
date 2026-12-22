import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { TravelPocketCheckItemRecord } from './api';

export const DEFAULT_DAILY_POCKET_CHECKLIST: TravelPocketCheckItemRecord[] = [
  { id: 'dp-keys', label: 'House keys', group: 'departure', checked: false },
  { id: 'dp-phone', label: 'Phone charged & power bank', group: 'departure', checked: false },
  { id: 'dp-wallet', label: 'Wallet & cards', group: 'departure', checked: false },
  { id: 'dp-id', label: 'Work ID / access card', group: 'departure', checked: false },
  { id: 'dp-earphones', label: 'Earphones', group: 'departure', checked: false },
  { id: 'dp-metro', label: 'Metro / transit card', group: 'stepping_out', checked: false },
  { id: 'dp-water', label: 'Water bottle', group: 'stepping_out', checked: false },
  { id: 'dp-meds', label: 'Everyday medication', group: 'stepping_out', checked: false },
  { id: 'dp-weather', label: 'Umbrella / sunglasses', group: 'stepping_out', checked: false },
];

function storageKey(userId: number) {
  return `halo.daily-pocket-check.v1.${userId}`;
}

export async function readDailyPocketChecklist(userId: number): Promise<TravelPocketCheckItemRecord[]> {
  try {
    const key = storageKey(userId);
    const raw = Platform.OS === 'web'
      ? globalThis.localStorage?.getItem(key)
      : await SecureStore.getItemAsync(key);
    if (!raw) return DEFAULT_DAILY_POCKET_CHECKLIST.map(item => ({ ...item }));
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed as TravelPocketCheckItemRecord[];
  } catch {
    // Fall back to defaults cleanly
  }
  return DEFAULT_DAILY_POCKET_CHECKLIST.map(item => ({ ...item }));
}

export async function saveDailyPocketChecklist(
  userId: number,
  items: TravelPocketCheckItemRecord[],
): Promise<void> {
  const key = storageKey(userId);
  const encoded = JSON.stringify(items);
  if (Platform.OS === 'web') {
    globalThis.localStorage?.setItem(key, encoded);
  } else {
    await SecureStore.setItemAsync(key, encoded);
  }
}
