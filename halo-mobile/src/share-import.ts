import type { TravelMode } from './saved-journeys';

export type ShareSource = 'google_maps' | 'uber' | 'ola' | 'rapido' | 'careem' | 'blusmart' | 'geo' | 'text';

export type ParsedShare = {
  source: ShareSource;
  sourceLabel: string;
  originLabel?: string;
  destinationLabel?: string;
  latitude?: number;
  longitude?: number;
  mode?: TravelMode;
  plate?: string;
  etaMinutes?: number;
  rawUrl?: string;
  rawText: string;
  needsResolve: boolean;
};

const SOURCE_LABELS: Record<ShareSource, string> = {
  google_maps: 'Google Maps',
  uber: 'Uber',
  ola: 'Ola',
  rapido: 'Rapido',
  careem: 'Careem',
  blusmart: 'BluSmart',
  geo: 'Maps',
  text: 'Shared link',
};

const SHORT_LINK_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'trip.uber.com',
  'm.uber.com',
  'ola.cab',
  'rapido.bike',
]);

// Indian RTO vehicle plate pattern (e.g. DL 01 AB 1234, HR26DK8337, MH-12-DE-1433)
const PLATE_REGEX = /\b([A-Z]{2}[\s-]?[0-9]{1,2}[\s-]?[A-Z]{1,3}[\s-]?[0-9]{4})\b/i;
const URL_REGEX = /(https?:\/\/[^\s]+)/i;
const ETA_MIN_REGEX = /\b(?:eta|arriving in|reach(?:ing)? in|about)\s+(\d{1,3})\s*(?:min|mins|minute|minutes)\b/i;
const DEST_PHRASE_REGEX = /\b(?:on my way to|heading to|going to|ride to|trip to|towards|to)\s+([^.,\n|–—:]{2,64})/i;

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' ')).trim();
  } catch {
    return raw.replace(/\+/g, ' ').trim();
  }
}

function detectSource(text: string, url?: string): ShareSource {
  const lowerUrl = (url ?? '').toLowerCase();
  const lower = text.toLowerCase();
  if (lowerUrl.includes('uber.com') || lower.includes('uber')) return 'uber';
  if (lowerUrl.includes('ola.cab') || lowerUrl.includes('olacabs.com') || /\bola\b/.test(lower)) return 'ola';
  if (lowerUrl.includes('rapido.bike') || lower.includes('rapido')) return 'rapido';
  if (lowerUrl.includes('careem.com') || lower.includes('careem')) return 'careem';
  if (lower.includes('blusmart')) return 'blusmart';
  if (lowerUrl.includes('maps.app.goo.gl') || lowerUrl.includes('goo.gl/maps') || lowerUrl.includes('google.com/maps') || lowerUrl.includes('maps.google.')) {
    return 'google_maps';
  }
  if (lower.startsWith('geo:')) return 'geo';
  return 'text';
}

function extractHost(url: string): string {
  const m = url.match(/^https?:\/\/([^/?#]+)/i);
  return m ? m[1].toLowerCase() : '';
}

function cleanLabel(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/[.,;:!?-]+$/, '')
    .trim();
  if (cleaned.length < 2) return undefined;
  return cleaned.slice(0, 120);
}

function extractGoogleMapsFields(url: string): {
  originLabel?: string;
  destinationLabel?: string;
  latitude?: number;
  longitude?: number;
} {
  let originLabel: string | undefined;
  let destinationLabel: string | undefined;
  let latitude: number | undefined;
  let longitude: number | undefined;

  const dirMatch = url.match(/\/dir\/([^/]+)\/([^/?#@]+)/i);
  if (dirMatch) {
    originLabel = cleanLabel(safeDecode(dirMatch[1]));
    destinationLabel = cleanLabel(safeDecode(dirMatch[2]));
  }

  if (!destinationLabel) {
    const placeMatch = url.match(/\/place\/([^/?#@]+)/i);
    if (placeMatch) destinationLabel = cleanLabel(safeDecode(placeMatch[1]));
  }

  const coordsMatch = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (coordsMatch) {
    latitude = Number(coordsMatch[1]);
    longitude = Number(coordsMatch[2]);
  }

  const queryMatch = url.match(/[?&](?:q|query|destination)=([^&#]+)/i);
  if (queryMatch) {
    const q = safeDecode(queryMatch[1]);
    const qCoords = q.match(/^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/);
    if (qCoords) {
      if (latitude === undefined) {
        latitude = Number(qCoords[1]);
        longitude = Number(qCoords[2]);
      }
    } else if (!destinationLabel) {
      destinationLabel = cleanLabel(q);
    }
  }

  return { originLabel, destinationLabel, latitude, longitude };
}

export function parseSharedTripInput(rawText: string, webUrl?: string | null): ParsedShare | null {
  const combined = [rawText, webUrl].filter(Boolean).join(' ').trim();
  if (!combined) return null;

  const urlMatch = webUrl?.trim() || combined.match(URL_REGEX)?.[1];
  const rawUrl = urlMatch?.trim();
  const source = detectSource(combined, rawUrl);
  const host = rawUrl ? extractHost(rawUrl) : '';
  const needsResolve = Boolean(rawUrl && SHORT_LINK_HOSTS.has(host));

  let originLabel: string | undefined;
  let destinationLabel: string | undefined;
  let latitude: number | undefined;
  let longitude: number | undefined;

  if (source === 'geo') {
    const geoMatch = combined.match(/^geo:(-?\d+\.\d+),(-?\d+\.\d+)(?:\?q=([^&]+))?/i);
    if (geoMatch) {
      latitude = Number(geoMatch[1]);
      longitude = Number(geoMatch[2]);
      destinationLabel = cleanLabel(geoMatch[3] ? safeDecode(geoMatch[3]) : undefined);
    }
  } else if (rawUrl && source === 'google_maps') {
    const fields = extractGoogleMapsFields(rawUrl);
    originLabel = fields.originLabel;
    destinationLabel = fields.destinationLabel;
    latitude = fields.latitude;
    longitude = fields.longitude;
  }

  if (!destinationLabel) {
    const textOnly = combined.replace(URL_REGEX, ' ').trim();
    const phraseMatch = textOnly.match(DEST_PHRASE_REGEX);
    if (phraseMatch) {
      destinationLabel = cleanLabel(phraseMatch[1]);
    } else if (textOnly.length >= 2 && textOnly.length <= 90 && !textOnly.includes('\n')) {
      destinationLabel = cleanLabel(textOnly);
    }
  }

  const plateMatch = combined.match(PLATE_REGEX);
  const plate = plateMatch ? plateMatch[1].replace(/\s+/g, ' ').trim().toUpperCase() : undefined;

  const etaMatch = combined.match(ETA_MIN_REGEX);
  const etaNum = etaMatch ? Number(etaMatch[1]) : undefined;
  const etaMinutes = etaNum && etaNum >= 1 && etaNum <= 360 ? etaNum : undefined;

  const isRideApp = source === 'uber' || source === 'ola' || source === 'rapido' || source === 'careem' || source === 'blusmart';

  return {
    source,
    sourceLabel: SOURCE_LABELS[source],
    originLabel,
    destinationLabel,
    latitude,
    longitude,
    mode: isRideApp ? 'cab' : undefined,
    plate,
    etaMinutes,
    rawUrl,
    rawText: combined.slice(0, 400),
    needsResolve,
  };
}
