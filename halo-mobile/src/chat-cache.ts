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
