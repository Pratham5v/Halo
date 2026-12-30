import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type {
  NearbyTravelPlace,
  TravelPocketCheckItemRecord,
  TravelTripRecord,
} from './api';
import type { TravelMode } from './saved-journeys';

export const DEFAULT_SOS_QUICK_MESSAGES = [
  "Can't talk right now, please call me",
  "I'm in a cab — watch my location",
  'Please come meet me',
  "I'm safe right now, stay on with me",
];

export type TravelColorTheme = 'violet' | 'dusk_indigo';

export type TravelPersonContact = {
  id: string;
  name: string;
  phone?: string;
};

export type TravelStatePrefs = {
  active: boolean;
  prepared: boolean;
  offlineSaved: boolean;
  colorTheme: TravelColorTheme;
  audienceCustomized: boolean;
  selectedCircleIds: string[];
  selectedContactIds: string[];
  customContacts: TravelPersonContact[];
  dailyCheckinEnabled: boolean;
  dailyCheckinHour: number;
  callWindowStartHour: number;
  callWindowEndHour: number;
  lastImOkDate: string | null;
};

export const DEFAULT_TRAVEL_STATE: TravelStatePrefs = {
  active: false,
  prepared: false,
  offlineSaved: false,
  colorTheme: 'violet',
  audienceCustomized: false,
  selectedCircleIds: [],
  selectedContactIds: [],
  customContacts: [],
  dailyCheckinEnabled: false,
  dailyCheckinHour: 20,
  callWindowStartHour: 18,
  callWindowEndHour: 22,
  lastImOkDate: null,
};

export type JourneyPrefs = {
  defaultMode: TravelMode;
  defaultGraceMinutes: 5 | 10 | 15;
};

export const DEFAULT_JOURNEY_PREFS: JourneyPrefs = {
  defaultMode: 'cab',
  defaultGraceMinutes: 10,
};

export type MedicalId = {
  bloodType: string;
  allergies: string;
  conditions: string;
  medication: string;
  emergencyNote: string;
};

export const DEFAULT_MEDICAL_ID: MedicalId = {
  bloodType: '',
  allergies: '',
  conditions: '',
  medication: '',
  emergencyNote: '',
};

export const DEMO_MAYA_MEDICAL_ID: MedicalId = {
  bloodType: 'O+',
  allergies: 'Penicillin',
  conditions: 'Asthma',
  medication: 'Salbutamol inhaler',
  emergencyNote: '',
};

async function readItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) ?? null;
  return SecureStore.getItemAsync(key);
}

async function writeItem(key: string, value: string) {
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, value);
  else await SecureStore.setItemAsync(key, value);
}

export async function readQuickMessages(userId: number): Promise<string[]> {
  try {
    const raw = await readItem(`halo.sos-quick-messages.${userId}`);
    if (!raw) return DEFAULT_SOS_QUICK_MESSAGES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every(item => typeof item === 'string')) {
      return parsed;
    }
  } catch {
    // Fallback to defaults on parse error.
  }
  return DEFAULT_SOS_QUICK_MESSAGES;
}

export async function saveQuickMessages(userId: number, messages: string[]): Promise<void> {
  await writeItem(`halo.sos-quick-messages.${userId}`, JSON.stringify(messages));
}

export async function readJourneyPrefs(userId: number): Promise<JourneyPrefs> {
  try {
    const raw = await readItem(`halo.journey-prefs.${userId}`);
    if (!raw) return DEFAULT_JOURNEY_PREFS;
    const parsed = JSON.parse(raw);
    const mode: TravelMode = ['walk', 'transit', 'cab', 'drive'].includes(parsed?.defaultMode)
      ? parsed.defaultMode
      : DEFAULT_JOURNEY_PREFS.defaultMode;
    const rawGrace = Number(parsed?.defaultGraceMinutes);
    const grace = Number.isInteger(rawGrace) && rawGrace >= 1 && rawGrace <= 60
      ? (rawGrace as 5 | 10 | 15)
      : DEFAULT_JOURNEY_PREFS.defaultGraceMinutes;
    return { defaultMode: mode, defaultGraceMinutes: grace };
  } catch {
    return DEFAULT_JOURNEY_PREFS;
  }
}

export async function saveJourneyPrefs(userId: number, prefs: JourneyPrefs): Promise<void> {
  await writeItem(`halo.journey-prefs.${userId}`, JSON.stringify(prefs));
}

export async function readMedicalId(userId: number, demoMaya = false): Promise<MedicalId> {
  try {
    const raw = await readItem(`halo.medical-id.${userId}`);
    if (!raw) return demoMaya ? DEMO_MAYA_MEDICAL_ID : DEFAULT_MEDICAL_ID;
    const parsed = JSON.parse(raw);
    return {
      bloodType: typeof parsed?.bloodType === 'string' ? parsed.bloodType : '',
      allergies: typeof parsed?.allergies === 'string' ? parsed.allergies : '',
      conditions: typeof parsed?.conditions === 'string' ? parsed.conditions : '',
      medication: typeof parsed?.medication === 'string' ? parsed.medication : '',
      emergencyNote: typeof parsed?.emergencyNote === 'string' ? parsed.emergencyNote : '',
    };
  } catch {
    return demoMaya ? DEMO_MAYA_MEDICAL_ID : DEFAULT_MEDICAL_ID;
  }
}

export async function saveMedicalId(userId: number, data: MedicalId): Promise<void> {
  await writeItem(`halo.medical-id.${userId}`, JSON.stringify(data));
}

export async function readAvatarChoice(userId: number): Promise<string | null> {
  return readItem(`halo.avatar-choice.${userId}`);
}

export async function saveAvatarChoice(userId: number, choice: string): Promise<void> {
  await writeItem(`halo.avatar-choice.${userId}`, choice);
}

export async function readTravelState(userId: number): Promise<TravelStatePrefs> {
  try {
    const raw = await readItem(`halo.travel-state.${userId}`);
    if (!raw) return DEFAULT_TRAVEL_STATE;
    const parsed = JSON.parse(raw);
    const customContacts: TravelPersonContact[] = Array.isArray(parsed?.customContacts)
      ? parsed.customContacts
          .filter(
            (item: unknown): item is TravelPersonContact =>
              Boolean(item && typeof item === 'object' && typeof (item as TravelPersonContact).id === 'string' && typeof (item as TravelPersonContact).name === 'string'),
          )
          .map((item: TravelPersonContact) => ({
            id: item.id,
            name: item.name,
            phone: typeof item.phone === 'string' ? item.phone : undefined,
          }))
      : [];
    return {
      active: Boolean(parsed?.active),
      prepared: Boolean(parsed?.prepared),
      offlineSaved: Boolean(parsed?.offlineSaved),
      colorTheme: parsed?.colorTheme === 'dusk_indigo' ? 'dusk_indigo' : 'violet',
      audienceCustomized: Boolean(parsed?.audienceCustomized),
      selectedCircleIds: Array.isArray(parsed?.selectedCircleIds)
        ? parsed.selectedCircleIds.filter((item: unknown): item is string => typeof item === 'string')
        : [],
      selectedContactIds: Array.isArray(parsed?.selectedContactIds)
        ? parsed.selectedContactIds.filter((item: unknown): item is string => typeof item === 'string')
        : [],
      customContacts,
      dailyCheckinEnabled: Boolean(parsed?.dailyCheckinEnabled),
      dailyCheckinHour:
        typeof parsed?.dailyCheckinHour === 'number' &&
        parsed.dailyCheckinHour >= 7 &&
        parsed.dailyCheckinHour <= 23
          ? Math.round(parsed.dailyCheckinHour)
          : 20,
      callWindowStartHour:
        typeof parsed?.callWindowStartHour === 'number' &&
        parsed.callWindowStartHour >= 0 &&
        parsed.callWindowStartHour <= 23
          ? Math.round(parsed.callWindowStartHour)
          : 18,
      callWindowEndHour:
        typeof parsed?.callWindowEndHour === 'number' &&
        parsed.callWindowEndHour >= 0 &&
        parsed.callWindowEndHour <= 23
          ? Math.round(parsed.callWindowEndHour)
          : 22,
      lastImOkDate: typeof parsed?.lastImOkDate === 'string' ? parsed.lastImOkDate : null,
    };
  } catch {
    return DEFAULT_TRAVEL_STATE;
  }
}

export async function saveTravelState(userId: number, next: TravelStatePrefs): Promise<void> {
  await writeItem(`halo.travel-state.${userId}`, JSON.stringify(next));
}

export type TravelOfflinePack = {
  tripId: string;
  savedAt: string;
  routePoints: [number, number][];
  cachedPlaces: NearbyTravelPlace[];
  cachedTrip: TravelTripRecord | null;
};

export async function readTravelOfflinePack(userId: number): Promise<TravelOfflinePack | null> {
  try {
    const raw = await readItem(`halo.travel-offline-pack.${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.tripId !== 'string') return null;
    return {
      tripId: parsed.tripId,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
      routePoints: Array.isArray(parsed.routePoints) ? parsed.routePoints : [],
      cachedPlaces: Array.isArray(parsed.cachedPlaces) ? parsed.cachedPlaces : [],
      cachedTrip: parsed.cachedTrip && typeof parsed.cachedTrip === 'object' ? parsed.cachedTrip : null,
    };
  } catch {
    return null;
  }
}

export async function saveTravelOfflinePack(
  userId: number,
  pack: TravelOfflinePack | null,
): Promise<void> {
  const key = `halo.travel-offline-pack.${userId}`;
  if (!pack) {
    if (Platform.OS === 'web') globalThis.localStorage?.removeItem(key);
    else await SecureStore.deleteItemAsync(key).catch(() => undefined);
    return;
  }
  await writeItem(key, JSON.stringify(pack));
}

export async function readPocketCheckTemplate(
  userId: number,
): Promise<TravelPocketCheckItemRecord[] | null> {
  try {
    const raw = await readItem(`halo.pocket-check-template.${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed
      .filter(
        (item: unknown): item is TravelPocketCheckItemRecord =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as TravelPocketCheckItemRecord).id === 'string' &&
              typeof (item as TravelPocketCheckItemRecord).label === 'string',
          ),
      )
      .map(item => ({
        id: item.id,
        label: item.label,
        group: item.group === 'stepping_out' ? 'stepping_out' : 'departure',
        checked: false,
      }));
  } catch {
    return null;
  }
}

export async function savePocketCheckTemplate(
  userId: number,
  items: TravelPocketCheckItemRecord[],
): Promise<void> {
  const template = items.map(item => ({
    id: item.id,
    label: item.label,
    group: item.group,
    checked: false,
  }));
  await writeItem(`halo.pocket-check-template.${userId}`, JSON.stringify(template));
}

export const SAVED_PLACE_PRESETS = ['Home', 'Work', 'Gym'] as const;

export type SavedPlace = {
  id: string;
  label: string;
  name: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  createdAt: number;
};

const MAX_SAVED_PLACES = 12;

export function savedPlaceIcon(label: string): 'home-outline' | 'briefcase-outline' | 'pin-outline' {
  const lower = label.trim().toLowerCase();
  if (lower === 'home' || lower.includes('home')) return 'home-outline';
  if (lower === 'work' || lower === 'office' || lower.includes('work')) return 'briefcase-outline';
  return 'pin-outline';
}

export function findMatchingSavedPlace(
  saved: SavedPlace[],
  candidate: {
    label?: string;
    place?: { name?: string; latitude: number; longitude: number } | null;
  },
): SavedPlace | undefined {
  const labelLower = candidate.label?.trim().toLowerCase();
  const place = candidate.place;
  return saved.find(item => {
    const bothHaveCoords =
      Boolean(place) && item.latitude !== null && item.longitude !== null;
    if (bothHaveCoords && place) {
      return (
        Math.abs(item.latitude! - place.latitude) < 0.0006 &&
        Math.abs(item.longitude! - place.longitude) < 0.0006
      );
    }
    if (labelLower && item.label.trim().toLowerCase() === labelLower) {
      return true;
    }
    if (place?.name && item.latitude === null && item.longitude === null) {
      return item.name.trim().toLowerCase() === place.name.trim().toLowerCase();
    }
    return false;
  });
}

export async function readSavedPlaces(userId: number): Promise<SavedPlace[]> {
  try {
    const raw = await readItem(`halo.saved-places.${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item: unknown): item is SavedPlace =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as SavedPlace).id === 'string' &&
              typeof (item as SavedPlace).label === 'string' &&
              typeof (item as SavedPlace).name === 'string',
          ),
      )
      .map(item => ({
        id: item.id,
        label: item.label.trim(),
        name: item.name.trim(),
        address: typeof item.address === 'string' ? item.address : '',
        latitude: typeof item.latitude === 'number' && Number.isFinite(item.latitude) ? item.latitude : null,
        longitude: typeof item.longitude === 'number' && Number.isFinite(item.longitude) ? item.longitude : null,
        createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
      }))
      .slice(0, MAX_SAVED_PLACES);
  } catch {
    return [];
  }
}

export async function saveSavedPlace(
  userId: number,
  entry: {
    label: string;
    name: string;
    address?: string;
    latitude?: number | null;
    longitude?: number | null;
  },
): Promise<SavedPlace[]> {
  const cleanLabel = entry.label.trim().slice(0, 40);
  const cleanName = (entry.name || cleanLabel).trim().slice(0, 120);
  if (!cleanLabel) return readSavedPlaces(userId);
  const existing = await readSavedPlaces(userId);
  const labelLower = cleanLabel.toLowerCase();
  const nextItem: SavedPlace = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label: cleanLabel,
    name: cleanName,
    address: (entry.address ?? '').trim().slice(0, 200),
    latitude: typeof entry.latitude === 'number' && Number.isFinite(entry.latitude) ? entry.latitude : null,
    longitude: typeof entry.longitude === 'number' && Number.isFinite(entry.longitude) ? entry.longitude : null,
    createdAt: Date.now(),
  };
  const filtered = existing.filter(item => item.label.trim().toLowerCase() !== labelLower);
  const next = [nextItem, ...filtered].slice(0, MAX_SAVED_PLACES);
  await writeItem(`halo.saved-places.${userId}`, JSON.stringify(next));
  return next;
}

export async function removeSavedPlace(userId: number, id: string): Promise<SavedPlace[]> {
  const existing = await readSavedPlaces(userId);
  const next = existing.filter(item => item.id !== id);
  await writeItem(`halo.saved-places.${userId}`, JSON.stringify(next));
  return next;
}
