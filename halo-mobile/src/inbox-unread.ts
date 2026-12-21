import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { CircleMessage } from './api';

export type SeenThreadsMap = Record<string, number>;

type Listener = (userId: number, map: SeenThreadsMap) => void;
const listeners = new Set<Listener>();
const memoryCache = new Map<number, SeenThreadsMap>();

function storageKey(userId: number) {
  return `halo.inbox-seen.${userId}`;
}

export function subscribeInboxSeen(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function readSeenThreads(userId: number): Promise<SeenThreadsMap> {
  const cached = memoryCache.get(userId);
  if (cached) return cached;
  try {
    const raw =
      Platform.OS === 'web'
        ? globalThis.localStorage?.getItem(storageKey(userId))
        : await SecureStore.getItemAsync(storageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const map: SeenThreadsMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) map[k] = v;
    }
    memoryCache.set(userId, map);
    return map;
  } catch {
    return {};
  }
}

export async function markThreadSeen(
  userId: number,
  thread: string,
  messageId: number,
): Promise<SeenThreadsMap> {
  const current = await readSeenThreads(userId);
  if ((current[thread] ?? 0) >= messageId) return current;
  const next: SeenThreadsMap = { ...current, [thread]: messageId };
  memoryCache.set(userId, next);
  const payload = JSON.stringify(next);
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(storageKey(userId), payload);
    else await SecureStore.setItemAsync(storageKey(userId), payload);
  } catch {
    // Non-blocking storage fallback.
  }
  for (const listener of listeners) {
    listener(userId, next);
  }
  return next;
}

export function isThreadUnread(
  latest: CircleMessage | undefined,
  seen: SeenThreadsMap,
  thread: string,
): boolean {
  if (!latest || latest.mine) return false;
  return latest.id > (seen[thread] ?? 0);
}

export function hasAnyUnread(previews: CircleMessage[], seen: SeenThreadsMap): boolean {
  return previews.some(msg => {
    const thread = msg.thread ?? '';
    return thread.length > 0 && isThreadUnread(msg, seen, thread);
  });
}
