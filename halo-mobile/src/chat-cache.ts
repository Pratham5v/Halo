import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { CircleMessage, HaloApi } from './api';

const MAX_CACHED_MESSAGES = 60;
const threadCache = new Map<string, CircleMessage[]>();
const inFlightPrefetch = new Map<string, Promise<CircleMessage[] | null>>();

function key(userId: number | undefined, thread: string): string {
  return `${userId ?? 'local'}:${thread}`;
}

export function getCachedThread(
  userId: number | undefined,
  thread: string,
): CircleMessage[] | null {
  return threadCache.get(key(userId, thread)) ?? null;
}

export function setCachedThread(
  userId: number | undefined,
  thread: string,
  messages: CircleMessage[],
): void {
  const trimmed = messages.length > MAX_CACHED_MESSAGES
    ? messages.slice(messages.length - MAX_CACHED_MESSAGES)
    : messages;
  threadCache.set(key(userId, thread), trimmed);
}

export function getCachedBlobIds(
  userId: number | undefined,
  thread: string,
): number[] {
  const cached = getCachedThread(userId, thread);
  if (!cached || !cached.length) return [];
  return cached
    .filter(m => m.id > 0)
    .map(m => m.id);
}

export function mergeThreadMessages(
  prev: CircleMessage[] | null,
  incoming: CircleMessage[],
): CircleMessage[] {
  if (!prev || !prev.length) return incoming;
  const prevById = new Map<number, CircleMessage>();
  for (const item of prev) {
    if (item.id > 0) prevById.set(item.id, item);
  }
  const merged = incoming.map(item => {
    const existing = prevById.get(item.id);
    if (!existing) return item;
    return {
      ...item,
      media: item.media_omitted ? existing.media : item.media,
      postcard: item.postcard_omitted ? existing.postcard : item.postcard,
      reply_to: item.reply_to
        ? {
          ...item.reply_to,
          media_kind: item.reply_to.media_kind ?? existing.reply_to?.media_kind ?? null,
        }
        : existing.reply_to ?? null,
    };
  });
  // Keep any in-flight optimistic messages (negative IDs) appended at the end.
  const pending = prev.filter(item => item.id < 0 && item.receipt === 'sending');
  return pending.length ? [...merged, ...pending] : merged;
}

export function sameThreadSnapshot(
  prev: CircleMessage[] | null,
  next: CircleMessage[],
): boolean {
  if (!prev || prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i];
    const b = next[i];
    if (
      a.id !== b.id ||
      a.receipt !== b.receipt ||
      a.body !== b.body ||
      a.transcript !== b.transcript ||
      a.transcript_status !== b.transcript_status ||
      a.can_transcribe !== b.can_transcribe ||
      JSON.stringify(a.reactions ?? {}) !== JSON.stringify(b.reactions ?? {})
    ) {
      return false;
    }
  }
  return true;
}

export function prefetchThread(
  api: HaloApi | null,
  userId: number | undefined,
  thread: string,
): Promise<CircleMessage[] | null> {
  if (!api || !thread) return Promise.resolve(null);
  const k = key(userId, thread);
  const existing = inFlightPrefetch.get(k);
  if (existing) return existing;
  const skipIds = getCachedBlobIds(userId, thread);
  const promise = api
    .messageThread(thread, skipIds)
    .then(items => {
      const merged = mergeThreadMessages(getCachedThread(userId, thread), items);
      setCachedThread(userId, thread, merged);
      return merged;
    })
    .catch(() => null)
    .finally(() => {
      inFlightPrefetch.delete(k);
    });
  inFlightPrefetch.set(k, promise);
  return promise;
}

const PREVIEW_KEY_PREFIX = 'halo.inbox-previews.v1.';
const MAX_PERSISTED_PREVIEWS = 10;
const MAX_PERSISTED_BYTES = 1850;
const previewCache = new Map<number, CircleMessage[]>();
type PreviewListener = (userId: number, previews: CircleMessage[]) => void;
const previewListeners = new Set<PreviewListener>();

function previewStorageKey(userId: number): string {
  return `${PREVIEW_KEY_PREFIX}${userId}`;
}

function compactPreview(item: CircleMessage): CircleMessage {
  return {
    id: item.id,
    thread: item.thread,
    body: item.body.length > 90 ? `${item.body.slice(0, 89)}…` : item.body,
    sender_id: item.sender_id,
    sender_name: item.sender_name,
    is_ping: Boolean(item.is_ping),
    mine: Boolean(item.mine),
    sent_at: item.sent_at,
  };
}

function persistPreviews(userId: number, previews: CircleMessage[]): void {
  const sorted = [...previews]
    .sort((a, b) => Date.parse(b.sent_at) - Date.parse(a.sent_at))
    .slice(0, MAX_PERSISTED_PREVIEWS)
    .map(compactPreview);
  // Keep payload comfortably under Android SecureStore's 2 KB limit.
  while (sorted.length > 0 && JSON.stringify(sorted).length > MAX_PERSISTED_BYTES) {
    sorted.pop();
  }
  const payload = JSON.stringify(sorted);
  void (async () => {
    try {
      if (Platform.OS === 'web') globalThis.localStorage?.setItem(previewStorageKey(userId), payload);
      else await SecureStore.setItemAsync(previewStorageKey(userId), payload);
    } catch {
      // Non-blocking storage fallback.
    }
  })();
}

export function subscribeMessagePreviews(listener: PreviewListener): () => void {
  previewListeners.add(listener);
  return () => {
    previewListeners.delete(listener);
  };
}

export function getCachedPreviews(userId: number | undefined): CircleMessage[] | null {
  if (userId === undefined) return null;
  return previewCache.get(userId) ?? null;
}

export async function readCachedPreviews(userId: number | undefined): Promise<CircleMessage[] | null> {
  if (userId === undefined) return null;
  const cached = previewCache.get(userId);
  if (cached) return cached;
  try {
    const raw = Platform.OS === 'web'
      ? globalThis.localStorage?.getItem(previewStorageKey(userId))
      : await SecureStore.getItemAsync(previewStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const valid = parsed.filter(
      (m): m is CircleMessage =>
        Boolean(m) &&
        typeof m.id === 'number' &&
        typeof m.body === 'string' &&
        typeof m.sender_id === 'number' &&
        typeof m.sender_name === 'string' &&
        typeof m.sent_at === 'string',
    );
    // Do not overwrite if a live network response populated memory while reading disk.
    const latest = previewCache.get(userId);
    if (latest) return latest;
    previewCache.set(userId, valid);
    return valid;
  } catch {
    return null;
  }
}

export function setCachedPreviews(userId: number | undefined, previews: CircleMessage[]): void {
  if (userId === undefined) return;
  previewCache.set(userId, previews);
  persistPreviews(userId, previews);
  for (const listener of previewListeners) {
    listener(userId, previews);
  }
}
