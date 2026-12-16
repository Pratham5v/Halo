import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export const demoPhone = '7000107108';
export const demoCode = '123456';
const sessionKey = 'halo.demo.signed-in';

export async function readDemoSignIn() {
  const value = Platform.OS === 'web'
    ? globalThis.localStorage?.getItem(sessionKey)
    : await SecureStore.getItemAsync(sessionKey);
  return value === '1' ? 'Maya' : value;
}

export async function saveDemoSignIn(signedIn: string | false) {
  if (Platform.OS === 'web') {
    if (signedIn) globalThis.localStorage?.setItem(sessionKey, signedIn);
    else globalThis.localStorage?.removeItem(sessionKey);
  } else if (signedIn) {
    await SecureStore.setItemAsync(sessionKey, signedIn);
  } else {
    await SecureStore.deleteItemAsync(sessionKey);
  }
}
