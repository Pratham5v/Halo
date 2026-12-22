import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

type HapticsModule = typeof import('expo-haptics');

function loadHaptics(): HapticsModule | null {
  if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoHaptics')) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- Native module must be checked before import.
    return require('expo-haptics') as HapticsModule;
  } catch {
    return null;
  }
}

export function hapticTick() {
  const Haptics = loadHaptics();
  if (!Haptics) return;
  void Haptics.selectionAsync().catch(() => undefined);
}

export function hapticLight() {
  const Haptics = loadHaptics();
  if (!Haptics) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

export function hapticSuccess() {
  const Haptics = loadHaptics();
  if (!Haptics) return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}

export function hapticWarning() {
  const Haptics = loadHaptics();
  if (!Haptics) return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
}
