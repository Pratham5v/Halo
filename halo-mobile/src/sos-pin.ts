import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const webPins = new Map<number, string>();
const webDuressPins = new Map<number, string>();

export async function readSOSPin(user: number) {
  return Platform.OS === 'web'
    ? webPins.get(user) ?? null
    : SecureStore.getItemAsync(`halo.sos-pin.${user}`);
}

export async function saveSOSPin(user: number, pin: string | null) {
  const key = `halo.sos-pin.${user}`;
  if (!pin) {
    if (Platform.OS === 'web') webPins.delete(user);
    else await SecureStore.deleteItemAsync(key).catch(() => undefined);
    return;
  }
  if (Platform.OS === 'web') webPins.set(user, pin);
  else await SecureStore.setItemAsync(key, pin);
}

export async function readDuressPin(user: number) {
  return Platform.OS === 'web'
    ? webDuressPins.get(user) ?? null
    : SecureStore.getItemAsync(`halo.duress-pin.${user}`);
}

export async function saveDuressPin(user: number, pin: string | null) {
  const key = `halo.duress-pin.${user}`;
  if (!pin) {
    if (Platform.OS === 'web') webDuressPins.delete(user);
    else await SecureStore.deleteItemAsync(key).catch(() => undefined);
    return;
  }
  if (Platform.OS === 'web') webDuressPins.set(user, pin);
  else await SecureStore.setItemAsync(key, pin);
}
