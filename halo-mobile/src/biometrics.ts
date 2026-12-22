import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

type LocalAuthModule = typeof import('expo-local-authentication');

function loadLocalAuth(): LocalAuthModule | null {
  if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoLocalAuthentication')) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- Native module must be checked before import.
    return require('expo-local-authentication') as LocalAuthModule;
  } catch {
    return null;
  }
}

function storageKey(userId: number) {
  return `halo.biometric_lock.v1.${userId}`;
}

export async function biometricsAvailable(): Promise<boolean> {
  const LocalAuth = loadLocalAuth();
  if (!LocalAuth) return false;
  try {
    const [hasHardware, enrolled] = await Promise.all([
      LocalAuth.hasHardwareAsync(),
      LocalAuth.isEnrolledAsync(),
    ]);
    return hasHardware && enrolled;
  } catch {
    return false;
  }
}

export async function promptBiometricAuth(promptMessage: string): Promise<boolean> {
  const LocalAuth = loadLocalAuth();
  if (!LocalAuth) return true;
  try {
    const available = await biometricsAvailable();
    if (!available) return true;
    const result = await LocalAuth.authenticateAsync({
      promptMessage,
      cancelLabel: 'Cancel',
      fallbackLabel: 'Use passcode',
      disableDeviceFallback: false,
    });
    return result.success;
  } catch {
    return false;
  }
}

export async function readBiometricLockEnabled(userId: number): Promise<boolean> {
  try {
    const key = storageKey(userId);
    const val = Platform.OS === 'web'
      ? globalThis.localStorage?.getItem(key)
      : await SecureStore.getItemAsync(key);
    return val === '1';
  } catch {
    return false;
  }
}

export async function saveBiometricLockEnabled(userId: number, enabled: boolean): Promise<void> {
  const key = storageKey(userId);
  const val = enabled ? '1' : '0';
  if (Platform.OS === 'web') {
    globalThis.localStorage?.setItem(key, val);
  } else {
    await SecureStore.setItemAsync(key, val);
  }
}
