import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

function loadHaptics(): typeof import('expo-haptics') | undefined {
  if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoHaptics')) return undefined;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-haptics');
  } catch {
    return undefined;
  }
}

/** Whisper-light tap for tabs, chips, and quiet navigation controls. */
export function hapticTap() {
  const H = loadHaptics();
  if (!H) return;
  void H.impactAsync(H.ImpactFeedbackStyle.Light).catch(() => undefined);
}

/** Crisp selection tick for wheels, pickers, and toggles. */
export function hapticTick() {
  const H = loadHaptics();
  if (!H) return;
  void H.selectionAsync().catch(() => undefined);
}

/** Confident thud for starting a journey or sharing a live trip link. */
export function hapticStart() {
  const H = loadHaptics();
  if (!H) return;
  void H.impactAsync(H.ImpactFeedbackStyle.Medium).catch(() => undefined);
}

/** Warm celebratory feedback for safe arrivals and check-ins. */
export function hapticSafe() {
  const H = loadHaptics();
  if (!H) return;
  void H.notificationAsync(H.NotificationFeedbackType.Success).catch(() => undefined);
}

/** Firm nudge for SOS arming, overdue alerts, and destructive actions. */
export function hapticWarn() {
  const H = loadHaptics();
  if (!H) return;
  void H.notificationAsync(H.NotificationFeedbackType.Warning).catch(() => undefined);
}

// Back-compat aliases for existing call sites.
export const hapticLight = hapticTap;
export const hapticSuccess = hapticSafe;
export const hapticWarning = hapticWarn;
