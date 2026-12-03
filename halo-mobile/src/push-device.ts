import type { createApi } from './api';

export const usesAndroidPush = false;

export async function restorePushAccount(): Promise<string | undefined> {
  return undefined;
}

export async function changePushAccount(_name: string | null, _api: ReturnType<typeof createApi> | null) {}
