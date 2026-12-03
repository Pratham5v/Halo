import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const webPins = new Map<number, string>();

export async function readSOSPin(user: number) {
  return Platform.OS === 'web' ? webPins.get(user) ?? null : SecureStore.getItemAsync(`halo.sos-pin.${user}`);
}

export async function saveSOSPin(user: number, pin: string) {
  if (Platform.OS === 'web') webPins.set(user, pin);
  else await SecureStore.setItemAsync(`halo.sos-pin.${user}`, pin);
}
