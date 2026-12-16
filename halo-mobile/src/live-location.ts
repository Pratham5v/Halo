import { requireOptionalNativeModule } from 'expo';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { ApiError, createApi, demoAccounts, type Journey } from './api';
import { restoreCognitoSession } from './cognito';
import { readSOSLocation } from './foreground-place';

type Api = ReturnType<typeof createApi>;
type Binding = { account: string; id: string; session: string; since: number; until: number };
const task = 'halo-journey-location';
const supported = Platform.OS === 'android' && !!requireOptionalNativeModule('ExpoTaskManager');
let foreground: { account: string; api: Api } | undefined;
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

export async function reconcileLocation(account: string, trip: Journey) {
  const active = await binding();
  if (!active || active.account !== account || active.id !== trip.id) return;
  if (!trip.live_recipients.length || trip.status !== 'active') return stopDevice(active.session);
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
      if (!(await Location.getBackgroundPermissionsAsync()).granted) {
        await stopDevice(active.session);
        const api = await client(active.account);
        await api?.stopLive(active.id).catch(() => undefined);
      }
      return;
    }
    if (!data?.locations?.length) return;
    const fix = data.locations.reduce((a,b) => a.timestamp > b.timestamp ? a : b);
    if (fix.timestamp < active.since || Date.now() - fix.timestamp > 110000) return;
    try {
      const api = await client(active.account);
      if (!api) return stopDevice(active.session);
      const { latitude, longitude } = fix.coords;
      await api.publishLive(active.id, active.session, { latitude, longitude, captured_at: new Date(fix.timestamp).toISOString() });
    } catch (e) {
      if (e instanceof ApiError && [401,403,404,409].includes(e.status ?? 0)) await stopDevice(active.session);
      // Transient network failures skip one update. Never replay old positions.
    }
  });
}

export async function startSharing(account: string, api: Api, trip: Journey, ids: number[]) {
  if (!supported) throw new Error('Install the updated Android build to share while locked.');
  const since = Date.now();
  if (!(await Location.requestForegroundPermissionsAsync()).granted ||
      !(await Location.requestBackgroundPermissionsAsync()).granted) {
    throw new Error('Choose Allow all the time in Android location settings to share while locked.');
  }
  const point = await readSOSLocation();
  if (Date.parse(point.captured_at) < since) throw new Error('Waiting for a fresh location. Try again.');
  if (foreground?.account !== account) throw new Error('Account changed.');
  const { session } = await api.shareLive(trip.id, ids);
  try {
    const current: Binding = { account, session, id: trip.id, since, until: Date.parse(trip.alert_at) };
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
