import type {
  Circle,
  Place,
  TravelTripContactRecord,
  TravelTripInput,
  TravelTripStopRecord,
} from './api';
import { LISBON_DEMO_PRESET } from './country-packs';
import { eligibleCircles } from './saved-journeys';
import { jaipurTripSeed } from './travel-data';
import type { TravelColorTheme } from './user-preferences';

export type TravelPalette = {
  id: TravelColorTheme;
  name: string;
  accent: string;
  mist: string;
  mistInk: string;
  dashBorder: string;
  softBg: string;
  heroBg: string;
  heroBorder: string;
  bannerBg: string;
  bannerBorder: string;
  orbitOuter: string;
  orbitRing: string;
  orbitInner: string;
  mapBg: string;
  mapBlock: string;
  mapRiver: string;
  mapCasing: string;
};

export const TRAVEL_PALETTES: Record<TravelColorTheme, TravelPalette> = {
  violet: {
    id: 'violet',
    name: 'Halo Violet (Default)',
    accent: '#4720EA',
    mist: '#EEE6FA',
    mistInk: '#532C73',
    dashBorder: '#CDBCE3',
    softBg: '#FCF9FF',
    heroBg: '#ECE4F7',
    heroBorder: '#DBCEEB',
    bannerBg: '#F6F1FA',
    bannerBorder: '#E9DFF1',
    orbitOuter: '#F0EAFA',
    orbitRing: '#B7A0EA',
    orbitInner: '#E3D8F6',
    mapBg: '#F0EDF5',
    mapBlock: '#DCD3EF',
    mapRiver: '#DBD2ED',
    mapCasing: '#C6B4E5',
  },
  dusk_indigo: {
    id: 'dusk_indigo',
    name: 'Dusk Indigo',
    accent: '#2B3A67',
    mist: '#E6E9F2',
    mistInk: '#243158',
    dashBorder: '#B9C3DD',
    softBg: '#F8F9FC',
    heroBg: '#E4E8F2',
    heroBorder: '#CFD6E8',
    bannerBg: '#EEF1F8',
    bannerBorder: '#DCE2EF',
    orbitOuter: '#EAEEF7',
    orbitRing: '#9BA8CC',
    orbitInner: '#DCE2F0',
    mapBg: '#EDF0F6',
    mapBlock: '#D3DAE8',
    mapRiver: '#D1D8EA',
    mapCasing: '#B8C2DC',
  },
};

export type TravelCircleOption = {
  id: string;
  name: string;
  memberNames: string[];
};

export type TravelContactOption = {
  id: string;
  name: string;
  phone?: string;
  haloUserId?: number | null;
  sourceLabel: string;
  removable?: boolean;
};

export type TravelAudienceSummary = {
  title: string;
  shortTitle: string;
  names: string[];
  peopleCount: number;
  countLabel: string;
  availableCircles: TravelCircleOption[];
  availableContacts: TravelContactOption[];
  selectedCircleIds: string[];
  selectedContactIds: string[];
  selectedContactRecords: TravelTripContactRecord[];
};

export function buildDefaultJaipurTripInput(circleIds: string[] = []): TravelTripInput {
  const now = new Date();
  const returning = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
  return {
    title: `${jaipurTripSeed.routeLabelFrom} to ${jaipurTripSeed.routeLabelTo}`,
    scope: 'city',
    transport_mode: 'road',
    phase: 'transit',
    country_code: 'IN',
    home_timezone: 'Asia/Kolkata',
    destination_timezone: 'Asia/Kolkata',
    origin_label: jaipurTripSeed.routeLabelFrom,
    origin_place: {
      name: 'Gurugram',
      address: 'Gurugram, Haryana',
      latitude: 28.4595,
      longitude: 77.0266,
    },
    destination_label: jaipurTripSeed.routeLabelTo,
    destination_place: {
      name: 'Jaipur',
      address: 'Jaipur, Rajasthan',
      latitude: 26.9124,
      longitude: 75.7873,
    },
    leaving_at: now.toISOString(),
    returning_at: returning.toISOString(),
    stay_name: jaipurTripSeed.stayName,
    stay_place: {
      name: jaipurTripSeed.stayName,
      address: jaipurTripSeed.stayAddress,
      latitude: 26.9195,
      longitude: 75.7922,
    },
    safe_places: [
      {
        id: 'jaipur-stay-pearl',
        label: jaipurTripSeed.stayName,
        kind: 'stay',
        address: jaipurTripSeed.stayAddress,
        latitude: 26.9195,
        longitude: 75.7922,
      },
    ],
    stops: [
      {
        id: 'hawa-mahal',
        title: 'Hawa Mahal',
        address: 'Badi Choupad, Pink City, Jaipur',
        latitude: 26.9239,
        longitude: 75.8267,
        eta_minutes: 18,
        arrived_at: null,
      },
      {
        id: 'amber-fort',
        title: 'Amber Fort',
        address: 'Devisinghpura, Amer, Jaipur',
        latitude: 26.9855,
        longitude: 75.8513,
        eta_minutes: 26,
        arrived_at: null,
      },
      {
        id: 'hotel-pearl',
        title: 'Hotel Pearl Palace',
        address: 'Hathroi Fort, Hari Kishan Sangal Marg, Jaipur',
        latitude: 26.9195,
        longitude: 75.7922,
        eta_minutes: 14,
        arrived_at: null,
      },
    ],
    audience_circle_ids: circleIds,
    audience_contacts: [],
    offline_saved: false,
  };
}

export function buildDefaultLisbonTripInput(circleIds: string[] = []): TravelTripInput {
  const now = new Date();
  const returning = new Date(now.getTime() + 6 * 24 * 60 * 60 * 1000);
  return {
    ...LISBON_DEMO_PRESET,
    leaving_at: now.toISOString(),
    returning_at: returning.toISOString(),
    arrived_at: now.toISOString(),
    audience_circle_ids: circleIds,
    audience_contacts: [],
    offline_saved: false,
  };
}

export const FALLBACK_AUDIENCE: TravelAudienceSummary = {
  title: 'Riya & Dev',
  shortTitle: 'Riya & Dev',
  names: [...jaipurTripSeed.sharedNames],
  peopleCount: 2,
  countLabel: '2 people',
  availableCircles: [],
  availableContacts: [],
  selectedCircleIds: [],
  selectedContactIds: [],
  selectedContactRecords: [],
};

export function buildDefaultCircleIds(circles: Circle[], meId?: number): string[] {
  const personal = meId !== undefined ? eligibleCircles(circles, meId) : circles;
  const preferred =
    personal.find(circle => circle.name.toLowerCase().includes('flatmates')) ?? personal[0];
  return preferred ? [preferred.id] : [];
}

export function joinShortList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} & ${items[1]}`;
  return `${items[0]}, ${items[1]} +${items.length - 2}`;
}

export type ActiveTripStop = TravelTripStopRecord & {
  eyebrow: string;
  statusLine: string;
  etaLabel: string;
  mapLabel: string;
};


export const DEFAULT_ORIGIN: Place = {
  name: 'Gurugram',
  address: 'Gurugram, Haryana',
  latitude: 28.4595,
  longitude: 77.0266,
};

export const DEFAULT_DESTINATION: Place = {
  name: 'Jaipur',
  address: 'Jaipur, Rajasthan',
  latitude: 26.9124,
  longitude: 75.7873,
};

export const DEFAULT_STAY: Place = {
  name: jaipurTripSeed.stayName,
  address: jaipurTripSeed.stayAddress,
  latitude: 26.9195,
  longitude: 75.7922,
};

export function normalizeStops(rawStops?: TravelTripStopRecord[], destinationFallback?: Place): ActiveTripStop[] {
  const source: TravelTripStopRecord[] =
    rawStops && rawStops.length > 0
      ? rawStops
      : destinationFallback
        ? [
            {
              id: 'primary-dest',
              title: destinationFallback.name,
              address: destinationFallback.address,
              latitude: destinationFallback.latitude,
              longitude: destinationFallback.longitude,
              eta_minutes: 20,
              arrived_at: null,
            },
          ]
        : jaipurTripSeed.stops.map(stop => ({
            id: stop.id,
            title: stop.title,
            address: stop.title,
            latitude: 26.9239,
            longitude: 75.8267,
            eta_minutes: parseInt(stop.etaLabel, 10) || 18,
            arrived_at: null,
          }));

  return source.map((stop, index) => {
    const mins = stop.eta_minutes ?? 20;
    const isLast = index === source.length - 1;
    const prefix = isLast && source.length > 1 ? 'FINAL STOP' : 'NEXT STOP';
    return {
      ...stop,
      eyebrow: `${prefix} · ${stop.title.toUpperCase()}`,
      statusLine: stop.arrived_at
        ? 'Arrived'
        : stop.address || 'Leave when you’re ready',
      etaLabel: `${mins} min`,
      mapLabel: stop.title.toUpperCase(),
    };
  });
}

