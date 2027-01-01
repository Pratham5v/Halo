import { nativeApplicationVersion } from 'expo-application';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

const POSTHOG_KEY = process.env.EXPO_PUBLIC_POSTHOG_KEY?.trim() ?? '';
const POSTHOG_HOST = (process.env.EXPO_PUBLIC_POSTHOG_HOST?.trim() || 'https://us.i.posthog.com').replace(/\/+$/, '');
const APP_VERSION = nativeApplicationVersion ?? Constants.expoConfig?.version ?? 'unknown';

let currentDistinctId: string | null = null;
let lastScreenPath = '';
let lastIdentifyKey = '';

export const analyticsEnabled = Boolean(POSTHOG_KEY);

export function setAnalyticsUser(
  userId: number | string | null,
  properties?: Record<string, string | number | boolean>,
) {
  if (userId === null || userId === undefined || userId === '') {
    currentDistinctId = null;
    lastScreenPath = '';
    lastIdentifyKey = '';
    return;
  }
  const distinctId = `user_${userId}`;
  currentDistinctId = distinctId;
  if (!POSTHOG_KEY) return;
  const setProps = {
    platform: Platform.OS,
    app_version: APP_VERSION,
    ...properties,
  };
  const identifyKey = `${distinctId}:${JSON.stringify(Object.keys(setProps).sort().map(k => [k, setProps[k as keyof typeof setProps]]))}`;
  if (identifyKey === lastIdentifyKey) return;
  lastIdentifyKey = identifyKey;
  void sendPostHog('$identify', { $set: setProps }, distinctId);
}

export function trackEvent(event: string, properties?: Record<string, string | number | boolean | null>) {
  if (!POSTHOG_KEY) return;
  const distinctId = currentDistinctId ?? 'anonymous';
  void sendPostHog(event, {
    platform: Platform.OS,
    app_version: APP_VERSION,
    ...properties,
  }, distinctId);
}

const UUID_SEG_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEG_RE = /^\d+$/;

export function normalizeScreenPath(pathname: string): string {
  const clean = pathname.split('?')[0].split('#')[0];
  if (!clean) return clean;
  return clean
    .split('/')
    .map((segment, index, parts) => {
      if (!segment) return segment;
      if (UUID_SEG_RE.test(segment) || NUMERIC_SEG_RE.test(segment)) return '[id]';
      const prev = parts[index - 1];
      if (prev === 'circle' || prev === 'journey' || prev === 'sos-alert' || prev === 'halo-log') {
        return '[id]';
      }
      return segment;
    })
    .join('/');
}

export function trackScreen(pathname: string) {
  const normalized = normalizeScreenPath(pathname);
  if (!POSTHOG_KEY || !normalized || normalized === lastScreenPath) return;
  lastScreenPath = normalized;
  trackEvent('$screen', { $screen_name: normalized });
}

async function sendPostHog(event: string, properties: Record<string, unknown>, distinctId: string) {
  try {
    await fetch(`${POSTHOG_HOST}/capture/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: POSTHOG_KEY,
        event,
        distinct_id: distinctId,
        properties,
        timestamp: new Date().toISOString(),
      }),
    });
  } catch {
    // Analytics must never interrupt the app.
  }
}
