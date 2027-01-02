import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { ApiError, type createApi } from './api';
import { cancelCheckinReminder, scheduleCheckinReminder } from './checkin-notifications';

type Api = ReturnType<typeof createApi>;

export type QueuedJourneyAction = {
  id: string;
  journeyId: string;
  kind: 'arrive' | 'eta' | 'cancel';
  expectedArrivalAt?: string;
  label?: string;
  isCheckin?: boolean;
  createdAt: number;
};

const listeners = new Set<() => void>();
const inFlightAccounts = new Set<string>();
const memoryCache = new Map<string, QueuedJourneyAction[]>();

function queueKey(account: string) {
  return `halo.offline-queue.v1.${encodeURIComponent(account)}`;
}

function notifyListeners() {
  for (const listener of listeners) listener();
}

export function isOfflineOrNetworkError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.status === undefined || error.status >= 500;
  }
  return error instanceof TypeError;
}

export async function readOfflineQueue(account: string): Promise<QueuedJourneyAction[]> {
  const cached = memoryCache.get(account);
  if (cached) return cached;
  const key = queueKey(account);
  try {
    const raw = Platform.OS === 'web'
      ? globalThis.localStorage?.getItem(key) ?? null
      : await SecureStore.getItemAsync(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    const list = Array.isArray(parsed)
      ? parsed.filter((item): item is QueuedJourneyAction =>
          Boolean(item && typeof item === 'object' && typeof (item as QueuedJourneyAction).journeyId === 'string'),
        )
      : [];
    memoryCache.set(account, list);
    return list;
  } catch {
    return [];
  }
}

async function writeOfflineQueue(account: string, items: QueuedJourneyAction[]): Promise<void> {
  const trimmed = items.slice(-20);
  memoryCache.set(account, trimmed);
  const key = queueKey(account);
  try {
    if (Platform.OS === 'web') {
      if (trimmed.length === 0) globalThis.localStorage?.removeItem(key);
      else globalThis.localStorage?.setItem(key, JSON.stringify(trimmed));
    } else if (trimmed.length === 0) {
      await SecureStore.deleteItemAsync(key);
    } else {
      await SecureStore.setItemAsync(key, JSON.stringify(trimmed));
    }
  } catch {
    // Non-blocking storage fallback; in-memory queue still retries this session.
  }
  notifyListeners();
}

export async function enqueueJourneyAction(
  account: string,
  action: Omit<QueuedJourneyAction, 'id' | 'createdAt'>,
): Promise<QueuedJourneyAction> {
  const existing = await readOfflineQueue(account);
  const nextItem: QueuedJourneyAction = {
    ...action,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
  };

  // Coalesce pending actions for the same journey:
  // - arrive/cancel supersedes any queued eta/arrive/cancel for that journey
  // - eta replaces any earlier queued eta for that journey
  const filtered = existing.filter(item => {
    if (item.journeyId !== action.journeyId) return true;
    if (action.kind === 'arrive' || action.kind === 'cancel') return false;
    return item.kind !== 'eta';
  });

  await writeOfflineQueue(account, [...filtered, nextItem]);
  return nextItem;
}

export async function flushOfflineQueue(
  account: string,
  api: Api,
): Promise<{ synced: number; remaining: number }> {
  if (inFlightAccounts.has(account)) {
    const current = await readOfflineQueue(account);
    return { synced: 0, remaining: current.length };
  }
  const items = await readOfflineQueue(account);
  if (items.length === 0) return { synced: 0, remaining: 0 };

  inFlightAccounts.add(account);
  let synced = 0;
  const remaining: QueuedJourneyAction[] = [];

  try {
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      try {
        if (item.kind === 'arrive') {
          await api.arrive(item.journeyId);
          void cancelCheckinReminder(item.journeyId);
        } else if (item.kind === 'cancel') {
          await api.cancel(item.journeyId);
          void cancelCheckinReminder(item.journeyId);
        } else if (item.kind === 'eta' && item.expectedArrivalAt) {
          await api.eta(item.journeyId, item.expectedArrivalAt);
          void scheduleCheckinReminder({
            journeyId: item.journeyId,
            expectedArrivalAt: item.expectedArrivalAt,
            label: item.label,
            isCheckin: item.isCheckin,
          });
        }
        synced += 1;
      } catch (error) {
        if (isOfflineOrNetworkError(error)) {
          // Stop flushing while offline; preserve this and subsequent items in order.
          remaining.push(...items.slice(i));
          break;
        }
        // Terminal 4xx (e.g., journey already closed/cancelled) — drop item cleanly.
      }
    }
    if (remaining.length !== items.length) {
      await writeOfflineQueue(account, remaining);
    }
    return { synced, remaining: remaining.length };
  } finally {
    inFlightAccounts.delete(account);
  }
}

export function usePendingJourneyAction(
  account: string | null,
  journeyId?: string,
): QueuedJourneyAction | null {
  const [pending, setPending] = useState<{ account: string; action: QueuedJourneyAction | null } | null>(null);

  useEffect(() => {
    if (!account || !journeyId) return;
    let alive = true;
    const sync = () => {
      void readOfflineQueue(account).then(items => {
        if (!alive) return;
        const match = items.filter(item => item.journeyId === journeyId).at(-1) ?? null;
        setPending({ account, action: match });
      });
    };
    sync();
    listeners.add(sync);
    return () => {
      alive = false;
      listeners.delete(sync);
    };
  }, [account, journeyId]);

  if (!account || !journeyId || pending?.account !== account || pending.action?.journeyId !== journeyId) {
    return null;
  }
  return pending.action;
}
