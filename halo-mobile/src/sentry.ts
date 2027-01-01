import * as Sentry from '@sentry/react-native';
import Constants from 'expo-constants';
import { isRunningInExpoGo } from 'expo';
import type { ComponentType } from 'react';

const SENTRY_DSN = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim() ?? '';

export const sentryEnabled = Boolean(SENTRY_DSN);

export const navigationIntegration = Sentry.reactNavigationIntegration({
  enableTimeToInitialDisplay: !isRunningInExpoGo(),
});

const SENSITIVE_KEY_RE =
  /(^|_)(lat|lon|lng|latitude|longitude|coord|coords|coordinates|accuracy|altitude|heading|speed|location|live_point|sender_destination|origin_place|destination_place|stay_place|phone|phone_number|sender_phone|mobile|tel|email|mail|first_name|last_name|full_name|username|display_name|name|authorization|cookie|set-cookie|token|access_token|refresh_token|id_token|push_token|pin|duress|password|secret|vehicle_plate|plate|address|transcript|body|note|notes|emergency_note|emergencynote|allergies|conditions|medication|medical_id|medicalid|share_link|short_code|invite_code|query|q)(_|$)/i;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const COORD_PAIR_RE = /(-?\d{1,3}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/g;
const BEARER_RE = /(Bearer|Token)\s+[A-Za-z0-9._~+/=-]+/gi;
const SHARE_PATH_RE = /(\/(?:t|share)\/)[A-Za-z0-9_-]+/g;

function scrubString(value: string): string {
  return value
    .replace(SHARE_PATH_RE, '$1[redacted]')
    .replace(BEARER_RE, '$1 [redacted]')
    .replace(EMAIL_RE, '[email]')
    .replace(COORD_PAIR_RE, '[coords]')
    .replace(PHONE_RE, match => {
      const digits = match.replace(/\D/g, '');
      return digits.length >= 9 && digits.length <= 15 ? '[phone]' : match;
    });
}

function scrubUrl(url: string): string {
  const withoutQuery = url.split('?')[0].split('#')[0];
  return scrubString(withoutQuery);
}

function scrubValue(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) return value;
  if (typeof value === 'string') return scrubString(value);
  if (Array.isArray(value)) return value.slice(0, 30).map(item => scrubValue(item, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(key)) {
        out[key] = '[redacted]';
      } else if (/^url$/i.test(key) && typeof entry === 'string') {
        out[key] = scrubUrl(entry);
      } else {
        out[key] = scrubValue(entry, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function resolveEnvironment(): string {
  if (__DEV__) return 'development';
  const appName = Constants.expoConfig?.name ?? '';
  if (appName.toLowerCase().includes('beta') || process.env.EXPO_PUBLIC_HALO_BETA_AUTH === '1') {
    return 'beta';
  }
  return 'production';
}

function scrubEvent<T extends Sentry.Event>(event: T): T {
  if (event.user) {
    event.user = event.user.id ? { id: String(event.user.id) } : undefined;
  }
  if (event.request) {
    if (event.request.url) event.request.url = scrubUrl(event.request.url);
    delete event.request.query_string;
    delete event.request.data;
    delete event.request.cookies;
    if (event.request.headers) {
      event.request.headers = scrubValue(event.request.headers) as Record<string, string>;
    }
  }
  if (event.message) event.message = scrubString(event.message);
  if (event.exception?.values) {
    for (const ex of event.exception.values) {
      if (ex.value) ex.value = scrubString(ex.value);
    }
  }
  if (event.extra) event.extra = scrubValue(event.extra) as Record<string, unknown>;
  if (event.contexts) event.contexts = scrubValue(event.contexts) as Sentry.Event['contexts'];
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb);
  }
  if (event.spans) {
    event.spans = event.spans.map(span => ({
      ...span,
      description: span.description ? scrubUrl(span.description) : span.description,
      data: span.data ? (scrubValue(span.data) as Record<string, unknown>) : span.data,
    })) as T['spans'];
  }
  return event;
}

function scrubBreadcrumb(breadcrumb: Sentry.Breadcrumb): Sentry.Breadcrumb {
  const next: Sentry.Breadcrumb = { ...breadcrumb };
  if (next.message) next.message = scrubString(next.message);
  if (next.data) {
    const scrubbed = scrubValue(next.data) as Record<string, unknown>;
    if (typeof scrubbed.url === 'string') scrubbed.url = scrubUrl(scrubbed.url);
    if (typeof scrubbed.from === 'string') scrubbed.from = scrubUrl(scrubbed.from);
    if (typeof scrubbed.to === 'string') scrubbed.to = scrubUrl(scrubbed.to);
    delete scrubbed.query;
    delete scrubbed.body;
    next.data = scrubbed;
  }
  return next;
}

export type HaloSentryFlow = 'sos' | 'journey' | 'live_location' | 'map' | 'auth';

function resolveTracePropagationTargets(): (string | RegExp)[] {
  const raw = process.env.EXPO_PUBLIC_HALO_API_URL?.trim();
  if (!raw) {
    return [/^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?\/api\/v1\//];
  }
  try {
    const parsed = new URL(raw);
    return [parsed.origin];
  } catch {
    return [];
  }
}

function tagOtaMetadata() {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- Optional in Expo Go and web.
    const Updates = require('expo-updates') as typeof import('expo-updates');
    if (Updates.updateId) Sentry.setTag('ota_update_id', Updates.updateId);
    if (Updates.channel) Sentry.setTag('ota_channel', Updates.channel);
    if (Updates.runtimeVersion) Sentry.setTag('ota_runtime_version', Updates.runtimeVersion);
    Sentry.setTag('ota_is_embedded', Updates.isEmbeddedLaunch ? 'true' : 'false');
  } catch {
    // expo-updates is unavailable in Expo Go or web environments.
  }
}

let initialized = false;

export function initSentry() {
  if (initialized || !sentryEnabled) return;
  initialized = true;
  const enableReplay = !__DEV__ && !isRunningInExpoGo();
  Sentry.init({
    dsn: SENTRY_DSN,
    environment: resolveEnvironment(),
    sendDefaultPii: false,
    tracesSampleRate: __DEV__ ? 0 : 0.2,
    tracePropagationTargets: resolveTracePropagationTargets(),
    enableNativeFramesTracking: !isRunningInExpoGo(),
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: enableReplay ? 1.0 : 0,
    integrations: [
      navigationIntegration,
      ...(enableReplay
        ? [
            Sentry.mobileReplayIntegration({
              maskAllText: true,
              maskAllImages: true,
              maskAllVectors: true,
            }),
          ]
        : []),
    ],
    beforeSend: event => scrubEvent(event),
    beforeSendTransaction: event => scrubEvent(event),
    beforeBreadcrumb: breadcrumb => scrubBreadcrumb(breadcrumb),
  });
  tagOtaMetadata();
}

export function addHaloBreadcrumb(
  category: string,
  message: string,
  data?: Record<string, unknown>,
  level: Sentry.SeverityLevel = 'info',
) {
  if (!sentryEnabled) return;
  Sentry.addBreadcrumb(scrubBreadcrumb({ category, message, data, level }));
}

export function reportHaloError(
  flow: HaloSentryFlow,
  error: unknown,
  context?: { critical?: boolean; message?: string; extra?: Record<string, unknown> },
) {
  if (!sentryEnabled) return;
  Sentry.withScope(scope => {
    scope.setTag('flow', flow);
    if (context?.critical) {
      scope.setTag('critical', 'true');
      scope.setLevel('error');
    }
    if (context?.extra) {
      scope.setExtras(scrubValue(context.extra) as Record<string, unknown>);
    }
    if (error instanceof Error) {
      Sentry.captureException(error);
    } else {
      Sentry.captureException(new Error(scrubString(context?.message ?? String(error))));
    }
  });
}

export function setSentryUser(userId: number | string | null) {
  if (!sentryEnabled) return;
  if (userId === null || userId === undefined || userId === '') {
    Sentry.setUser(null);
    return;
  }
  Sentry.setUser({ id: `user_${userId}` });
}

export function wrapRootLayout<T extends ComponentType<Record<string, unknown>>>(Component: T): T {
  return (sentryEnabled ? Sentry.wrap(Component) : Component) as T;
}
