import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { CircleMessage, InboxItem, SOSAlert } from './api';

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

type ActivityListener = (userId: number, timestampMs: number) => void;
const activityListeners = new Set<ActivityListener>();
const activityMemoryCache = new Map<number, number>();

function activityKey(userId: number) {
  return `halo.activity-seen.${userId}`;
}

export function subscribeActivitySeen(listener: ActivityListener): () => void {
  activityListeners.add(listener);
  return () => {
    activityListeners.delete(listener);
  };
}

export async function readSeenActivityAt(userId: number): Promise<number> {
  const cached = activityMemoryCache.get(userId);
  if (cached !== undefined) return cached;
  try {
    const raw =
      Platform.OS === 'web'
        ? globalThis.localStorage?.getItem(activityKey(userId))
        : await SecureStore.getItemAsync(activityKey(userId));
    const parsed = raw ? Number(raw) : 0;
    const value = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    activityMemoryCache.set(userId, value);
    return value;
  } catch {
    return 0;
  }
}

export async function markActivitySeen(
  userId: number,
  timestampMs: number,
): Promise<number> {
  const current = await readSeenActivityAt(userId);
  const next = Math.max(current, Math.floor(timestampMs));
  if (next <= current) return current;
  activityMemoryCache.set(userId, next);
  const payload = String(next);
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(activityKey(userId), payload);
    else await SecureStore.setItemAsync(activityKey(userId), payload);
  } catch {
    // Non-blocking storage fallback.
  }
  for (const listener of activityListeners) {
    listener(userId, next);
  }
  return next;
}

export function latestActivityTimestamp(
  alerts: SOSAlert[],
  updates: InboxItem[],
): number {
  let latest = 0;
  for (const alert of alerts) {
    const raw =
      alert.incident_status && alert.incident_status !== 'active'
        ? alert.resolved_at ?? alert.created_at
        : alert.created_at;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms) && ms > latest) latest = ms;
  }
  for (const item of updates) {
    const ms = Date.parse(item.created_at);
    if (Number.isFinite(ms) && ms > latest) latest = ms;
  }
  return latest;
}

export function hasActiveSOSAlert(alerts: SOSAlert[]): boolean {
  return alerts.some(alert =>
    alert.incident_status ? alert.incident_status === 'active' : alert.kind === 'sos_raised',
  );
}

export function hasUnreadActivity(
  alerts: SOSAlert[],
  updates: InboxItem[],
  seenAt: number,
): boolean {
  if (hasActiveSOSAlert(alerts)) return true;
  const latest = latestActivityTimestamp(alerts, updates);
  return latest > seenAt;
}
