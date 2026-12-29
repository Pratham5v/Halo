import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import type { Place, SOSLocation } from './api';

export class LocationPermissionError extends Error {
  constructor(readonly canAskAgain: boolean) {
    super('Location access is off. You can search for an address or enter it manually.');
  }
}

function within<T>(work: Promise<T>, milliseconds: number, message: string) {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), milliseconds);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

async function locationModule() {
  if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExpoLocation')) {
    throw new Error('Install the latest Halo build to use your location, or search for a place.');
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-location') as typeof import('expo-location');
}

async function requestLocationPermission() {
  const Location = await locationModule();
  let permission = await Location.getForegroundPermissionsAsync();
  if (!permission.granted && permission.canAskAgain) permission = await Location.requestForegroundPermissionsAsync();
  return permission;
}

export async function readSOSLocation(): Promise<SOSLocation> {
  const Location = await locationModule();
  const permission = await Location.getForegroundPermissionsAsync();
  if (!permission.granted || !await Location.hasServicesEnabledAsync()) throw new Error('Location is unavailable.');
  const recent = await Location.getLastKnownPositionAsync({
    maxAge: 60_000,
    requiredAccuracy: 500,
  }).catch(() => null);
  const { coords, timestamp } = recent ?? await within(
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: false }),
    12_000, 'Location is unavailable.',
  );
  return { latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy, captured_at: new Date(timestamp).toISOString() };
}

/** Silently reads a coarse/cached coordinate when location permission is already granted. Never prompts. */
export async function readQuietCoordinate(): Promise<{ latitude: number; longitude: number } | null> {
  try {
    const Location = await locationModule();
    const permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted || !(await Location.hasServicesEnabledAsync())) return null;
    const recent = await Location.getLastKnownPositionAsync({
      maxAge: 10 * 60_000,
      requiredAccuracy: 5000,
    }).catch(() => null);
    if (recent) {
      return { latitude: recent.coords.latitude, longitude: recent.coords.longitude };
    }
    const { coords } = await within(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low, mayShowUserSettingsDialog: false }),
      2500,
      'Location timed out.',
    );
    return { latitude: coords.latitude, longitude: coords.longitude };
  } catch {
    return null;
  }
}

export async function findCurrentCoordinate(): Promise<{ latitude: number; longitude: number }> {
  const Location = await locationModule();
  const permission = await requestLocationPermission();
  if (!permission.granted) throw new LocationPermissionError(permission.canAskAgain);
  if (!await Location.hasServicesEnabledAsync()) {
    throw new Error('Turn on your device’s location services.');
  }
  const recent = await Location.getLastKnownPositionAsync({
    maxAge: 60_000,
    requiredAccuracy: 500,
  }).catch(() => null);
  if (recent) {
    return { latitude: recent.coords.latitude, longitude: recent.coords.longitude };
  }
  const { coords } = await within(
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: false }),
    10_000,
    'Location is unavailable.',
  );
  return { latitude: coords.latitude, longitude: coords.longitude };
}

export async function findForegroundPlace(): Promise<Place> {
  const Location = await locationModule();
  const permission = await requestLocationPermission();
  if (!permission.granted) throw new LocationPermissionError(permission.canAskAgain);
  if (!await Location.hasServicesEnabledAsync()) throw new Error('Turn on your device’s location services or search for a place.');

  const { coords } = await within(
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
    14_000, 'Halo couldn’t get a location. Try again or search for a place.',
  );
  if (coords.accuracy !== null && coords.accuracy > 500) {
    throw new Error('This location is too approximate. Try again or search for an address.');
  }
  const { latitude, longitude } = coords;
  const addresses = Platform.OS === 'web' ? [] : await within(
    Location.reverseGeocodeAsync({ latitude, longitude }), 4000, 'Address lookup timed out.',
  ).catch(() => []);
  const address = addresses[0];
  const display = address?.formattedAddress || [address?.street, address?.district, address?.city, address?.region]
    .filter(Boolean).join(', ');
  return {
    name: (address?.street || address?.district || address?.city || 'Current location').slice(0, 120),
    address: display.slice(0, 300),
    latitude,
    longitude,
  };
}
