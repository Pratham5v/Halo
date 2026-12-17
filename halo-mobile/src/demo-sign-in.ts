import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export const demoPhone = '7000107108';
export const demoCode = '123456';
const sessionKey = 'halo.demo.signed-in';

export type StoredDemoAccount = string | { name: string; token: string };

export async function readDemoSignIn(): Promise<StoredDemoAccount | null> {
  const value = Platform.OS === 'web'
    ? globalThis.localStorage?.getItem(sessionKey)
    : await SecureStore.getItemAsync(sessionKey);
  if (!value) return null;
  if (value === '1') return 'Maya';
  if (value.startsWith('{')) {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed.name === 'string' && typeof parsed.token === 'string') {
        return parsed;
      }
    } catch {
      return null;
    }
  }
  return value;
}

export async function saveDemoSignIn(signedIn: StoredDemoAccount | false) {
  const encoded = !signedIn ? '' : typeof signedIn === 'string' ? signedIn : JSON.stringify(signedIn);
  if (Platform.OS === 'web') {
    if (encoded) globalThis.localStorage?.setItem(sessionKey, encoded);
    else globalThis.localStorage?.removeItem(sessionKey);
  } else if (encoded) {
    await SecureStore.setItemAsync(sessionKey, encoded);
  } else {
    await SecureStore.deleteItemAsync(sessionKey);
  }
}

function onboardingKey(account: string) {
  return 'halo.onboarding.v1.' + encodeURIComponent(account).replaceAll('%', '_');
}

export async function readOnboardingDone(account: string): Promise<boolean> {
  const key = onboardingKey(account);
  const value = Platform.OS === 'web'
    ? globalThis.localStorage?.getItem(key)
    : await SecureStore.getItemAsync(key);
  return value === '1';
}

export async function saveOnboardingDone(account: string, done: boolean) {
  const key = onboardingKey(account);
  if (Platform.OS === 'web') {
    if (done) globalThis.localStorage?.setItem(key, '1');
    else globalThis.localStorage?.removeItem(key);
  } else if (done) {
    await SecureStore.setItemAsync(key, '1');
  } else {
    await SecureStore.deleteItemAsync(key);
  }
}
