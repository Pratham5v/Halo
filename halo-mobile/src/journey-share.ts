import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef } from 'react';
import { Platform, Share } from 'react-native';

import type { Journey, JourneySummary } from './api';

export type ShareableJourney = {
  id: string;
  status?: Journey['status'];
  is_checkin?: boolean;
  note?: string;
  started_at: string;
  expected_arrival_at: string;
  alert_at: string;
  origin_label?: string | null;
  destination_label?: string | null;
  travel_mode?: string | null;
  vehicle_plate?: string | null;
  include_location: boolean;
};

export type TripSharePreview = {
  headline: string;
  timing: string;
  detail: string | null;
  privacy: string;
};

const MODE_LABELS: Record<string, string> = {
  walk: 'Walking',
  transit: 'Transit',
  cab: 'Cab',
  drive: 'Driving',
};

const SCREENSHOT_DEBOUNCE_MS = 1500;

function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function cleanLabel(value?: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'start' || lower === 'destination') return null;
  return trimmed;
}

export function fromJourney(trip: Journey): ShareableJourney {
  return {
    id: trip.id,
    status: trip.status,
    is_checkin: Boolean(trip.is_checkin),
    note: trip.note?.trim() || undefined,
    started_at: trip.started_at,
    expected_arrival_at: trip.expected_arrival_at,
    alert_at: trip.alert_at,
    origin_label: trip.saved_trip?.origin_label ?? trip.route_labels?.origin_label ?? null,
    destination_label: trip.saved_trip?.destination_label ?? trip.route_labels?.destination_label ?? null,
    travel_mode: trip.travel_mode || null,
    vehicle_plate: trip.vehicle_plate?.trim() || null,
    include_location: trip.live_recipients.length > 0,
  };
}

export function fromJourneySummary(summary: JourneySummary): ShareableJourney {
  return {
    id: summary.id,
    status: summary.status,
    is_checkin: Boolean(summary.is_checkin),
    note: summary.note?.trim() || undefined,
    started_at: summary.started_at,
    expected_arrival_at: summary.expected_arrival_at,
    alert_at: summary.alert_at,
    origin_label: summary.route?.origin_label ?? null,
    destination_label: summary.route?.destination_label ?? null,
    travel_mode: null,
    vehicle_plate: null,
    include_location: Boolean(summary.location_active),
  };
}

export function tripSharePreview(trip: ShareableJourney, now: number = Date.now()): TripSharePreview {
  const origin = cleanLabel(trip.origin_label);
  const destination = cleanLabel(trip.destination_label);
  const etaMs = Date.parse(trip.expected_arrival_at);
  const alertMs = Date.parse(trip.alert_at);
  const minutesLeft = Math.max(0, Math.ceil((etaMs - now) / 60_000));
  const etaClock = formatClock(trip.expected_arrival_at);
  const alertClock = formatClock(trip.alert_at);

  const overdue = trip.status === 'overdue' || now >= alertMs;
  const inGrace = !overdue && now >= etaMs;

  const headline = trip.is_checkin
    ? 'Quick safety check-in'
    : origin && destination
      ? `${origin} → ${destination}`
      : destination
        ? `On the way to ${destination}`
        : 'Active Halo trip';

  const timing = overdue
    ? `Check-in overdue · deadline was ${alertClock}`
    : inGrace
      ? `Grace period · check in by ${alertClock}`
      : `Expected ${etaClock} (${minutesLeft} min left) · deadline ${alertClock}`;

  const modeLabel = trip.travel_mode ? MODE_LABELS[trip.travel_mode] ?? trip.travel_mode : null;
  const detailParts = [modeLabel, trip.vehicle_plate?.trim() || null].filter((item): item is string => Boolean(item));
  const detail = detailParts.length ? detailParts.join(' · ') : null;

  const privacy = trip.include_location
    ? 'Live location & status updates'
    : 'Status updates only · location private';

  return { headline, timing, detail, privacy };
}

export function buildTripShareMessage(
  trip: ShareableJourney,
  shareUrl?: string,
  now: number = Date.now(),
): string {
  const origin = cleanLabel(trip.origin_label);
  const destination = cleanLabel(trip.destination_label);
  const leftClock = formatClock(trip.started_at);
  const etaClock = formatClock(trip.expected_arrival_at);
  const alertClock = formatClock(trip.alert_at);
  const etaMs = Date.parse(trip.expected_arrival_at);
  const alertMs = Date.parse(trip.alert_at);
  const minutesLeft = Math.max(0, Math.ceil((etaMs - now) / 60_000));

  const overdue = trip.status === 'overdue' || now >= alertMs;
  const inGrace = !overdue && now >= etaMs;

  const opening = trip.is_checkin
    ? overdue
      ? `My Halo safety check-in is overdue (deadline was ${alertClock}).`
      : inGrace
        ? `Sharing my Halo check-in — please check in with me if I haven’t confirmed by ${alertClock}.`
        : `I started a quick safety check-in on Halo — I’ll confirm I’m safe by ${etaClock}.`
    : origin && destination
      ? `I’m heading from ${origin} to ${destination}.`
      : destination
        ? `I’m on my way to ${destination}.`
        : 'I’m on a trip and sharing my status on Halo.';

  const etaLine = overdue
    ? `Status: Check-in overdue (originally expected ${etaClock}, deadline ${alertClock})`
    : inGrace
      ? `Status: Past expected arrival (${etaClock}) · check-in deadline ${alertClock}`
      : trip.is_checkin
        ? `Started ${leftClock} · check-in due in ${minutesLeft} min (deadline ${alertClock})`
        : `Expected by ${etaClock} (~${minutesLeft} min left) · left ${leftClock}`;

  const modeLabel = trip.travel_mode ? MODE_LABELS[trip.travel_mode] ?? trip.travel_mode : null;
  const transportParts = [modeLabel, trip.vehicle_plate?.trim() || null].filter((item): item is string => Boolean(item));

  const details: string[] = [etaLine];
  if (!trip.is_checkin && !overdue && !inGrace) {
    details.push(`Check-in deadline: ${alertClock}`);
  }
  if (transportParts.length) {
    details.push(`Mode: ${transportParts.join(' · ')}`);
  }
  if (trip.note?.trim()) {
    details.push(`Note: ${trip.note.trim()}`);
  }
  if (shareUrl) {
    details.push(
      trip.include_location
        ? 'Sharing: Live location + trip updates'
        : 'Sharing: Trip status updates only (live location stays private)',
    );
  }

  const lines = [opening, '', ...details];
  if (shareUrl) {
    lines.push(
      '',
      'Follow my trip (no app needed):',
      shareUrl,
      '',
      'This link expires automatically once I arrive safe.',
    );
  } else {
    lines.push('', 'I’ll confirm once I arrive safe. (Sent via Halo)');
  }

  return lines.join('\n');
}

export async function shareTripContent(trip: ShareableJourney, shareUrl?: string): Promise<void> {
  const message = buildTripShareMessage(trip, shareUrl);
  const title = trip.is_checkin ? 'Halo safety check-in' : 'Track my Halo trip';
  await Share.share(
    shareUrl && Platform.OS === 'ios'
      ? { message, url: shareUrl, title }
      : { message, title },
  );
}

export function canDetectScreenshots(): boolean {
  if (Platform.OS === 'web') return false;
  return Boolean(requireOptionalNativeModule('ExpoScreenCapture'));
}

export function useJourneyScreenshotListener(enabled: boolean, onScreenshot: () => void): void {
  const callbackRef = useRef(onScreenshot);
  const lastFiredRef = useRef(0);

  useEffect(() => {
    callbackRef.current = onScreenshot;
  }, [onScreenshot]);

  useEffect(() => {
    if (!enabled || !canDetectScreenshots()) return;
    let active = true;
    let subscription: { remove: () => void } | undefined;

    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ScreenCapture: typeof import('expo-screen-capture') = require('expo-screen-capture');
      void ScreenCapture.getPermissionsAsync()
        .then(permission => {
          if (!active || !permission.granted) return;
          subscription = ScreenCapture.addScreenshotListener(() => {
            if (!active) return;
            const now = Date.now();
            if (now - lastFiredRef.current < SCREENSHOT_DEBOUNCE_MS) return;
            lastFiredRef.current = now;
            callbackRef.current();
          });
        })
        .catch(() => undefined);
    } catch {
      // Gracefully skip on builds without the native module.
    }

    return () => {
      active = false;
      subscription?.remove();
    };
  }, [enabled]);
}
