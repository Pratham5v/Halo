import Constants, { ExecutionEnvironment } from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';

import { demoAccounts, type createApi } from './api';

const channelId = 'journey-updates';
const storageKey = 'halo.android.push-account';
type DeviceState = { name: string; installationId?: string };
type Api = ReturnType<typeof createApi>;

export const usesAndroidPush = Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

let operations = Promise.resolve();
let requestedPermission = false;

function serialize<T>(operation: () => Promise<T>) {
  const result = operations.then(operation);
  operations = result.then(() => undefined, () => undefined);
  return result;
}

async function readDevice(): Promise<DeviceState | null> {
  const value = await SecureStore.getItemAsync(storageKey);
  return value ? JSON.parse(value) : null;
}

export async function restorePushAccount() {
  return (await readDevice())?.name;
}

export function changePushAccount(name: string | null, currentApi: Api | null) {
  return serialize(async () => {
    const device = await readDevice();
    if (device?.name === name) return;
    if (device?.installationId) {
      if (!currentApi) throw new Error('Open the previously connected account before switching notifications.');
      await currentApi.unregisterDevice(device.installationId);
    }
    if (name) await SecureStore.setItemAsync(storageKey, JSON.stringify({ name }));
    else await SecureStore.deleteItemAsync(storageKey);
    Notifications.clearLastNotificationResponse();
    await Notifications.dismissAllNotificationsAsync().catch(() => undefined);
  });
}

export function syncPushDevice(name: string, api: Api, nativeToken?: Notifications.DevicePushToken) {
  return serialize(async () => {
    const device = await readDevice();
    if ((device?.name ?? demoAccounts[0]?.name) !== name) return;

    await Notifications.setNotificationChannelAsync(channelId, {
      name: 'Journey updates',
      importance: Notifications.AndroidImportance.HIGH,
    });
    await Notifications.setNotificationChannelAsync('sos-alerts', {
      name: 'SOS alerts',
      importance: Notifications.AndroidImportance.HIGH,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && permission.status === 'undetermined' && permission.canAskAgain && !requestedPermission) {
      requestedPermission = true;
      permission = await Notifications.requestPermissionsAsync();
    }
    if (!permission.granted) {
      if (device?.installationId) {
        await api.unregisterDevice(device.installationId);
        await SecureStore.setItemAsync(storageKey, JSON.stringify({ name }));
      }
      return;
    }

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) throw new Error('Halo is missing its EAS project ID.');
    const { data: pushToken } = await Notifications.getExpoPushTokenAsync({ projectId, devicePushToken: nativeToken });
    const installationId = device?.installationId ?? randomUUID();
    if (!device?.installationId) {
      // Remember the ID before the request in case the server commits before the app receives a reply.
      await SecureStore.setItemAsync(storageKey, JSON.stringify({ name, installationId }));
    }
    await api.registerDevice(installationId, pushToken);
  });
}
