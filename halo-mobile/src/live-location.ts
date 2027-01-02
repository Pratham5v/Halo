import { requireOptionalNativeModule } from 'expo';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { ApiError, createApi, demoAccounts, type Journey } from './api';
import { distanceMeters, isWithinArrivalRadius, notifyArrivalProximity } from './checkin-notifications';
import { restoreCognitoSession } from './cognito';
import { reportHaloError } from './sentry';

type Api = ReturnType<typeof createApi>;
type Binding = {
  account: string;
  id: string;
  session: string;
  since: number;
  until: number;
  dest?: { latitude: number; longitude: number; label?: string };
  wasAway?: boolean;
  linkOnly?: boolean;
};
const task = 'halo-journey-location';
const supported = Platform.OS === 'android' && !!requireOptionalNativeModule('ExpoTaskManager');
let foreground: { account: string; api: Api } | undefined;

export class LocationSettingsError extends Error {}

export function bindLocationAccount(account?: string, api?: Api | null) {
  foreground = account && api ? { account, api } : undefined;
}
async function binding(): Promise<Binding | null> {
  if (!supported) return null;
  const value = await SecureStore.getItemAsync(task);
  return value ? JSON.parse(value) : null;
}

async function stopDevice(session: string) {
  if ((await binding())?.session !== session) return;
  await SecureStore.deleteItemAsync(task);
  if (await Location.hasStartedLocationUpdatesAsync(task)) await Location.stopLocationUpdatesAsync(task);
}

export async function stopSharing(api: Api, id: string) {
  const active = await binding();
  if (active?.id === id) await stopDevice(active.session);
  await api.stopLive(id);
}

export async function leaveAccount(account: string, api: Api | null) {
  const active = await binding();
  if (active?.account !== account) return;
  await stopDevice(active.session);
  await api?.stopLive(active.id).catch(() => undefined);
}

export async function isLinkSharingActive(id: string): Promise<boolean> {
  const active = await binding();
  return Boolean(active && active.id === id && active.linkOnly && Date.now() < active.until);
}

export async function stopLinkSharing(api: Api, id: string) {
  const active = await binding();
  if (!active || active.id !== id || !active.linkOnly) return;
  await stopDevice(active.session);
  await api.stopLive(id).catch(() => undefined);
}

export async function reconcileLocation(account: string, trip: Journey) {
  const active = await binding();
  if (!active || active.account !== account || active.id !== trip.id) return;
  if (trip.status !== 'active' || (!active.linkOnly && !trip.live_recipients.length)) {
    return stopDevice(active.session);
  }
  const until = Date.parse(trip.alert_at);
  if (until !== active.until) await SecureStore.setItemAsync(task, JSON.stringify({ ...active, until }));
}

async function client(account: string) {
  if (foreground) return foreground.account === account ? foreground.api : null;
  const demo = demoAccounts.find(item => item.name === account);
  if (demo) return createApi(demo.token);
  const session = await restoreCognitoSession();
  return session?.account === account ? createApi(() => session.getAccessToken(), 'Bearer') : null;
}

if (supported) {
  // Older development clients lack the task manager native module.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const manager: typeof import('expo-task-manager') = require('expo-task-manager');
  manager.defineTask<{ locations: Location.LocationObject[] }>(task, async ({ data, error }) => {
    const active = await binding();
    if (!active) {
      if (await Location.hasStartedLocationUpdatesAsync(task)) await Location.stopLocationUpdatesAsync(task);
      return;
    }
    if (Date.now() >= active.until) return stopDevice(active.session);
    if (error) {
      const bgGranted = (await Location.getBackgroundPermissionsAsync()).granted;
      reportHaloError('live_location', error, {
        extra: { stage: 'background_task_error', background_permission_granted: bgGranted },
      });
      if (!bgGranted) {
        await stopDevice(active.session);
        const api = await client(active.account);
        await api?.stopLive(active.id).catch(() => undefined);
      }
      return;
    }
    if (!data?.locations?.length) return;
    const fix = data.locations.reduce((a, b) => a.timestamp > b.timestamp ? a : b);
    if (fix.timestamp < active.since || Date.now() - fix.timestamp > 110000) return;
    try {
      const api = await client(active.account);
      if (!api) return stopDevice(active.session);
      const { latitude, longitude, accuracy } = fix.coords;
      await api.publishLive(active.id, active.session, { latitude, longitude, captured_at: new Date(fix.timestamp).toISOString() });
      if (active.dest && (accuracy == null || accuracy <= 120)) {
        const dist = distanceMeters({ latitude, longitude }, active.dest);
        if (dist > 200 && !active.wasAway) {
          await SecureStore.setItemAsync(task, JSON.stringify({ ...active, wasAway: true })).catch(() => undefined);
        } else if (
          isWithinArrivalRadius({ latitude, longitude }, active.dest) &&
          (active.wasAway || Date.now() - active.since >= 120_000)
        ) {
          await notifyArrivalProximity({ journeyId: active.id, label: active.dest.label });
        }
      }
    } catch (e) {
      if (e instanceof ApiError && [401, 403, 404, 409].includes(e.status ?? 0)) {
        await stopDevice(active.session);
      } else if (!(e instanceof ApiError)) {
        reportHaloError('live_location', e, { extra: { stage: 'publish_live' } });
      }
      // Transient network failures skip one update. Never replay old positions.
    }
  });
}

function within<T>(work: Promise<T>, milliseconds: number, message: string) {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), milliseconds);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

async function readInitialPoint() {
  if (!await Location.hasServicesEnabledAsync()) {
    throw new Error('Turn on your device’s location services to share live location.');
  }
  const recent = await Location.getLastKnownPositionAsync({
    maxAge: 60_000,
    requiredAccuracy: 500,
  }).catch(() => null);
  const fix = recent && Date.now() - recent.timestamp <= 60_000
    ? recent
    : await within(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: true }),
      15_000,
      'Halo couldn’t get a current location. Check location services and try again.',
    );
  if (Date.now() - fix.timestamp > 90_000) {
    throw new Error('Waiting for a fresh location. Try again.');
  }
  return {
    latitude: fix.coords.latitude,
    longitude: fix.coords.longitude,
    captured_at: new Date(fix.timestamp).toISOString(),
  };
}

async function requestLocationPermissions() {
  if (!supported) throw new Error('Install the updated Android build to share while locked.');
  const fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) {
    const message = 'Allow location access to share your live location.';
    if (!fg.canAskAgain) throw new LocationSettingsError(message);
    throw new Error(message);
  }
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (!bg.granted) {
    const message = 'Choose “Allow all the time” in Android location settings to share while locked.';
    if (!bg.canAskAgain) throw new LocationSettingsError(message);
    throw new Error(message);
  }
}

export async function startSharing(account: string, api: Api, trip: Journey, ids: number[]) {
  await requestLocationPermissions();
  const since = Date.now() - 30_000;
  const point = await readInitialPoint();
  if (foreground?.account !== account) throw new Error('Account changed.');
  const { session } = await api.shareLive(trip.id, ids);
  try {
    const dest = trip.sender_destination
      ? {
          latitude: trip.sender_destination.latitude,
          longitude: trip.sender_destination.longitude,
          label: trip.saved_trip?.destination_label,
        }
      : undefined;
    const wasAway = dest ? distanceMeters(point, dest) > 200 : false;
    const current: Binding = { account, session, id: trip.id, since, until: Date.parse(trip.alert_at), dest, wasAway };
    await SecureStore.setItemAsync(task, JSON.stringify(current));
    await Location.startLocationUpdatesAsync(task, {
      accuracy: Location.Accuracy.Balanced, timeInterval: 15000, distanceInterval: 0,
      foregroundService: {
        notificationTitle: 'Halo · Live sharing on',
        notificationBody: 'Selected contacts can see your position. Open Halo to stop sharing.',
        notificationColor: '#4527E7', killServiceOnDestroy: true,
      },
    });
    if (foreground?.account !== account) throw new Error('Account changed.');
    await api.publishLive(trip.id, session, point);
  } catch (e) {
    await stopDevice(session).catch(() => undefined);
    await api.stopLive(trip.id).catch(() => undefined);
    throw e;
  }
}

export async function startLinkSharing(account: string, api: Api, trip: Journey) {
  const existing = await binding();
  if (
    existing &&
    existing.account === account &&
    existing.id === trip.id &&
    Date.now() < existing.until &&
    supported &&
    await Location.hasStartedLocationUpdatesAsync(task)
  ) {
    return;
  }
  await requestLocationPermissions();
  const since = Date.now() - 30_000;
  const point = await readInitialPoint();
  if (foreground?.account !== account) throw new Error('Account changed.');
  const { session } = await api.shareLinkLive(trip.id);
  try {
    const dest = trip.sender_destination
      ? {
          latitude: trip.sender_destination.latitude,
          longitude: trip.sender_destination.longitude,
          label: trip.saved_trip?.destination_label,
        }
      : undefined;
    const wasAway = dest ? distanceMeters(point, dest) > 200 : false;
    const current: Binding = {
      account,
      session,
      id: trip.id,
      since,
      until: Date.parse(trip.alert_at),
      dest,
      wasAway,
      linkOnly: true,
    };
    await SecureStore.setItemAsync(task, JSON.stringify(current));
    await Location.startLocationUpdatesAsync(task, {
      accuracy: Location.Accuracy.Balanced, timeInterval: 15000, distanceInterval: 0,
      foregroundService: {
        notificationTitle: 'Halo · Live link sharing on',
        notificationBody: 'People with your link can see your position. Open Halo to stop.',
        notificationColor: '#4527E7', killServiceOnDestroy: true,
      },
    });
    if (foreground?.account !== account) throw new Error('Account changed.');
    await api.publishLive(trip.id, session, point);
  } catch (e) {
    await stopDevice(session).catch(() => undefined);
    await api.stopLive(trip.id).catch(() => undefined);
    throw e;
  }
}
