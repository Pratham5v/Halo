import { Platform } from 'react-native';

const POSTHOG_KEY = process.env.EXPO_PUBLIC_POSTHOG_KEY?.trim() ?? '';
const POSTHOG_HOST = (process.env.EXPO_PUBLIC_POSTHOG_HOST?.trim() || 'https://us.i.posthog.com').replace(/\/+$/, '');

let currentDistinctId: string | null = null;
let lastScreenPath = '';

export const analyticsEnabled = Boolean(POSTHOG_KEY);

export function setAnalyticsUser(userId: number | string | null, properties?: Record<string, string | number | boolean>) {
  if (userId === null || userId === undefined || userId === '') {
    currentDistinctId = null;
    return;
  }
  const distinctId = `user_${userId}`;
  currentDistinctId = distinctId;
  if (!POSTHOG_KEY) return;
  void sendPostHog('$identify', {
    $set: {
      platform: Platform.OS,
      ...properties,
    },
  }, distinctId);
}

export function trackEvent(event: string, properties?: Record<string, string | number | boolean | null>) {
  if (!POSTHOG_KEY) return;
  const distinctId = currentDistinctId ?? 'anonymous';
  void sendPostHog(event, {
    platform: Platform.OS,
    ...properties,
  }, distinctId);
}

export function trackScreen(pathname: string) {
  if (!POSTHOG_KEY || !pathname || pathname === lastScreenPath) return;
  lastScreenPath = pathname;
  trackEvent('$screen', { $screen_name: pathname });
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
