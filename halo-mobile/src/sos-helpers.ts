import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import type { Journey, JourneySummary, SOSResponderStatus } from './api';

export type Freshness = {
  label: string;
  tone: 'live' | 'recent' | 'stale' | 'off';
};

export function sosFreshness(capturedAt: string | null | undefined, nowMs: number): Freshness {
  if (!capturedAt) return { label: 'No GPS', tone: 'off' };
  const capturedMs = Date.parse(capturedAt);
  if (!Number.isFinite(capturedMs)) return { label: 'No GPS', tone: 'off' };
  const ageSec = Math.max(0, Math.floor((nowMs - capturedMs) / 1000));
  if (ageSec < 60) return { label: ageSec < 10 ? 'Just now' : `${ageSec}s ago`, tone: 'live' };
  const mins = Math.floor(ageSec / 60);
  if (mins < 2) return { label: `${mins}m ago`, tone: 'live' };
  if (mins <= 5) return { label: `Updated ${mins}m ago`, tone: 'recent' };
  if (mins < 60) return { label: `Last update ${mins}m ago`, tone: 'stale' };
  const hours = Math.floor(mins / 60);
  return { label: `Last update ${hours}h ago`, tone: 'stale' };
}

export function responderStatusMeta(status: SOSResponderStatus): {
  label: string;
  shortLabel: string;
  tone: 'seen' | 'calling' | 'on_my_way';
} {
  if (status === 'on_my_way') return { label: 'On their way', shortLabel: 'On my way', tone: 'on_my_way' };
  if (status === 'calling') return { label: 'Calling you', shortLabel: 'Calling you', tone: 'calling' };
  return { label: 'Alert seen', shortLabel: 'Seen', tone: 'seen' };
}

export function formatJourneyContext(journey: Journey | JourneySummary | undefined): {
  summary: string;
  plate: string | null;
  route: string | null;
} | null {
  if (!journey) return null;
  const full = 'vehicle_plate' in journey ? journey : null;
  const mode = full?.travel_mode
    ? full.travel_mode[0].toUpperCase() + full.travel_mode.slice(1)
    : journey.is_checkin
      ? 'Check-in'
      : null;
  const plate = full?.vehicle_plate?.trim() || null;
  const summaryRoute = !full && 'route' in journey ? journey.route : null;
  const route = full?.route_labels
    ? `${full.route_labels.origin_label} → ${full.route_labels.destination_label}`
    : full?.sender_destination?.name
      ? `To ${full.sender_destination.name}`
      : summaryRoute
        ? `${summaryRoute.origin_label} → ${summaryRoute.destination_label}`
        : journey.note?.trim()
          ? journey.note.trim()
          : null;
  const summary = [mode, plate, route].filter(Boolean).join(' · ');
  if (!summary) return null;
  return { summary, plate, route };
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<null>(resolve => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

const addressCache = new Map<string, { full: string; short: string }>();

export async function reverseGeocodeSOS(
  latitude: number,
  longitude: number,
): Promise<{ full: string; short: string } | null> {
  const key = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
  const cached = addressCache.get(key);
  if (cached) return cached;
  if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoLocation')) {
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Location = require('expo-location') as typeof import('expo-location');
    const list = await withTimeout(Location.reverseGeocodeAsync({ latitude, longitude }), 4500);
    const hit = list?.[0];
    if (!hit) return null;
    const primary = hit.district || hit.street || hit.name;
    const secondary = hit.city || hit.subregion;
    const shortParts = [primary, secondary].filter((part): part is string => Boolean(part && part.trim()));
    const short = [...new Set(shortParts)].join(', ').slice(0, 42);
    const fullParts = [
      hit.name && hit.name !== hit.street ? hit.name : null,
      hit.street,
      hit.district || hit.subregion,
      hit.city,
    ].filter(Boolean);
    const full = (hit.formattedAddress || [...new Set(fullParts)].join(', ') || short).slice(0, 140);
    if (!full && !short) return null;
    const result = { full: full || short, short: short || full };
    addressCache.set(key, result);
    return result;
  } catch {
    return null;
  }
}

export async function copyTextSafely(value: string): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return true;
      }
      return false;
    }
    if (!requireOptionalNativeModule('ExpoClipboard')) return false;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Clipboard = require('expo-clipboard') as typeof import('expo-clipboard');
    await Clipboard.setStringAsync(value);
    return true;
  } catch {
    return false;
  }
}

function buildSirenWavBytes(): Uint8Array {
  const sampleRate = 8000;
  const durationSec = 1.2;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let phase = 0;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const sweep = Math.sin((2 * Math.PI * t) / durationSec);
    const freq = 960 + sweep * 360; // Classic piercing alternating emergency sweep (600–1320 Hz)
    phase += (2 * Math.PI * freq) / sampleRate;
    const sample = Math.max(-1, Math.min(1, Math.sin(phase) * 0.85));
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }
  return new Uint8Array(buffer);
}

let cachedSirenUri: string | null = null;

async function ensureSirenFile(): Promise<string | null> {
  if (cachedSirenUri) return cachedSirenUri;
  if (Platform.OS === 'web') return null;
  try {
    if (!requireOptionalNativeModule('FileSystem')) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('expo-file-system') as typeof import('expo-file-system');
    const file = new fs.File(fs.Paths.cache, 'halo-sos-siren-v1.wav');
    if (!file.exists) {
      file.write(buildSirenWavBytes());
    }
    cachedSirenUri = file.uri;
    return cachedSirenUri;
  } catch {
    return null;
  }
}

export async function startSirenPlayer(): Promise<{ stop: () => void } | null> {
  if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoAudio')) return null;
  try {
    const uri = await ensureSirenFile();
    if (!uri) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const audio = require('expo-audio') as typeof import('expo-audio');
    await audio.setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
    const player = audio.createAudioPlayer({ uri });
    player.loop = true;
    // Player volume only; Android media stream volume at 0 will still mute audio.
    player.volume = 1;
    player.play();
    return {
      stop: () => {
        try {
          player.pause();
          player.remove();
        } catch {
          // Ignore teardown errors.
        }
      },
    };
  } catch {
    return null;
  }
}
