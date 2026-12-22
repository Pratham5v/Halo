import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export type UserCountryCode = 'IN' | 'AE' | 'PT';

export const USER_COUNTRY_OPTIONS: readonly {
  code: UserCountryCode;
  name: string;
  city: string;
  emergency: string;
  metroLabel: string;
}[] = [
  { code: 'IN', name: 'India', city: 'Delhi NCR', emergency: '112', metroLabel: 'Delhi Metro' },
  { code: 'AE', name: 'UAE', city: 'Dubai', emergency: '999', metroLabel: 'Dubai Metro' },
  { code: 'PT', name: 'Portugal', city: 'Lisbon', emergency: '112', metroLabel: 'Lisbon' },
];

function storageKey(userId: number) {
  return `halo.country.v1.${userId}`;
}

export async function readUserCountry(userId: number): Promise<UserCountryCode> {
  try {
    const key = storageKey(userId);
    const value = Platform.OS === 'web'
      ? globalThis.localStorage?.getItem(key)
      : await SecureStore.getItemAsync(key);
    if (value === 'AE' || value === 'PT' || value === 'IN') return value;
  } catch {
    // Default safely to India
  }
  return 'IN';
}

export function emergencyNumberForCountry(code: UserCountryCode): string {
  return USER_COUNTRY_OPTIONS.find(option => option.code === code)?.emergency ?? '112';
}

export async function saveUserCountry(userId: number, code: UserCountryCode): Promise<void> {
  const key = storageKey(userId);
  if (Platform.OS === 'web') {
    globalThis.localStorage?.setItem(key, code);
  } else {
    await SecureStore.setItemAsync(key, code);
  }
}
