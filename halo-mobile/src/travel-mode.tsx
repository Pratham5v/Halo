import { trackEvent } from './analytics';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import type {
  Circle,
  NearbyTravelPlace,
  Place,
  TravelPocketCheckItemRecord,
  TravelPostcardPayload,
  TravelSafePlaceRecord,
  TravelTripContactRecord,
  TravelTripInput,
  TravelTripPhase,
  TravelTripRecord,
  TravelTripScope,
  TravelTripStopRecord,
  TripUpdateKind,
} from './api';
import {
  DEFAULT_POCKET_CHECKLIST,
  LISBON_DEMO_PRESET,
  getCountryPack,
  type CountryPack,
} from './country-packs';
import { directions, type Coordinate } from './directions';
import { eligibleCircles } from './saved-journeys';
import { useSession } from './session';
import { jaipurTripSeed } from './travel-data';
import {
  cancelDailyImOkReminder,
  clearPlacePrivateNotes,
  scheduleDailyImOkReminder,
} from './travel-reminders';
import { clearTripDocs } from './trip-docs';
import {
  DEFAULT_TRAVEL_STATE,
  readPocketCheckTemplate,
  readTravelOfflinePack,
  readTravelState,
  savePocketCheckTemplate,
  saveTravelOfflinePack,
  saveTravelState,
  type TravelColorTheme,
  type TravelOfflinePack,
  type TravelPersonContact,
  type TravelStatePrefs,
} from './user-preferences';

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

const FALLBACK_AUDIENCE: TravelAudienceSummary = {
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

function buildDefaultCircleIds(circles: Circle[], meId?: number): string[] {
  const personal = meId !== undefined ? eligibleCircles(circles, meId) : circles;
  const preferred =
    personal.find(circle => circle.name.toLowerCase().includes('flatmates')) ?? personal[0];
  return preferred ? [preferred.id] : [];
}

function joinShortList(items: string[]): string {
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

type TravelContextValue = {
  ready: boolean;
  travelActive: boolean;
  prepared: boolean;
  offlineSaved: boolean;
  colorTheme: TravelColorTheme;
  palette: TravelPalette;
  stopIndex: number;
  savedStops: string[];
  etaNotified: boolean;
  activeTrip: TravelTripRecord | null;
  tripScope: TravelTripScope;
  tripPhase: TravelTripPhase;
  countryCode: string;
  countryPack: CountryPack;
  homeTimezone: string;
  destinationTimezone: string;
  arrivedAt: string | null;
  safePlaces: TravelSafePlaceRecord[];
  pocketChecklist: TravelPocketCheckItemRecord[];
  stops: ActiveTripStop[];
  originPlace: Place;
  destinationPlace: Place;
  stayPlace: Place;
  routePoints: Coordinate[] | null;
  routeMinutes: number | null;
  routeKm: number | null;
  offlinePack: TravelOfflinePack | null;
  isOffline: boolean;
  syncBusy: boolean;
  syncError: string | null;
  customContacts: TravelPersonContact[];
  audienceCustomized: boolean;
  selectedCircleIds: string[];
  selectedContactIds: string[];
  dailyCheckinEnabled: boolean;
  dailyCheckinHour: number;
  callWindowStartHour: number;
  callWindowEndHour: number;
  lastImOkDate: string | null;
  setTravelActive: (active: boolean) => Promise<void>;
  setDailyCheckin: (enabled: boolean, hour?: number) => Promise<void>;
  setCallWindow: (startHour: number, endHour: number) => Promise<void>;
  refreshTrips: () => Promise<void>;
  saveTripPlan: (
    input: TravelTripInput,
    offlineOptIn: boolean,
  ) => Promise<{ trip: TravelTripRecord | null; error: string | null }>;
  postTripUpdate: (
    kind: TripUpdateKind,
    stopIndexOverride?: number,
    message?: string,
    postcard?: TravelPostcardPayload | null,
  ) => Promise<{ deliveredCount: number; postedThreads: string[] }>;
  markArrivedInCity: (notifyCircle?: boolean) => Promise<{ deliveredCount: number }>;
  updateSafePlaces: (places: TravelSafePlaceRecord[]) => Promise<void>;
  togglePocketCheckItem: (itemId: string) => Promise<void>;
  addPocketCheckItem: (label: string, group: 'departure' | 'stepping_out') => Promise<void>;
  removePocketCheckItem: (itemId: string) => Promise<void>;
  resetPocketCheckGroup: (group: 'departure' | 'stepping_out') => Promise<void>;
  saveOfflineBundle: (places?: NearbyTravelPlace[]) => Promise<void>;
  removeOfflineBundle: () => Promise<void>;
  endActiveTrip: () => Promise<void>;
  prepareTrip: (offlineSaved: boolean) => Promise<void>;
  toggleOfflineSaved: () => Promise<void>;
  setColorTheme: (theme: TravelColorTheme) => Promise<void>;
  setStopIndex: (index: number) => void;
  toggleSavedStop: (id: string) => void;
  setEtaNotified: (sent: boolean) => void;
  toggleAudienceCircle: (circleId: string, defaultCircleIds: string[]) => Promise<void>;
  toggleAudienceContact: (contactId: string, defaultCircleIds: string[]) => Promise<void>;
  addCustomAudienceContact: (
    name: string,
    phone: string | undefined,
    defaultCircleIds: string[],
  ) => Promise<void>;
  removeCustomAudienceContact: (contactId: string) => Promise<void>;
};

const DEFAULT_ORIGIN: Place = {
  name: 'Gurugram',
  address: 'Gurugram, Haryana',
  latitude: 28.4595,
  longitude: 77.0266,
};

const DEFAULT_DESTINATION: Place = {
  name: 'Jaipur',
  address: 'Jaipur, Rajasthan',
  latitude: 26.9124,
  longitude: 75.7873,
};

const DEFAULT_STAY: Place = {
  name: jaipurTripSeed.stayName,
  address: jaipurTripSeed.stayAddress,
  latitude: 26.9195,
  longitude: 75.7922,
};

function normalizeStops(rawStops?: TravelTripStopRecord[], destinationFallback?: Place): ActiveTripStop[] {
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

const Context = createContext<TravelContextValue>({
  ready: false,
  travelActive: false,
  prepared: false,
  offlineSaved: false,
  colorTheme: 'violet',
  palette: TRAVEL_PALETTES.violet,
  stopIndex: 0,
  savedStops: [],
  etaNotified: false,
  activeTrip: null,
  tripScope: 'city',
  tripPhase: 'transit',
  countryCode: 'IN',
  countryPack: getCountryPack('IN'),
  homeTimezone: 'Asia/Kolkata',
  destinationTimezone: 'Asia/Kolkata',
  arrivedAt: null,
  safePlaces: [],
  pocketChecklist: DEFAULT_POCKET_CHECKLIST,
  stops: normalizeStops(),
  originPlace: DEFAULT_ORIGIN,
  destinationPlace: DEFAULT_DESTINATION,
  stayPlace: DEFAULT_STAY,
  routePoints: null,
  routeMinutes: null,
  routeKm: null,
  offlinePack: null,
  isOffline: false,
  syncBusy: false,
  syncError: null,
  customContacts: [],
  audienceCustomized: false,
  selectedCircleIds: [],
  selectedContactIds: [],
  dailyCheckinEnabled: false,
  dailyCheckinHour: 20,
  callWindowStartHour: 18,
  callWindowEndHour: 22,
  lastImOkDate: null,
  setTravelActive: async () => undefined,
  setDailyCheckin: async () => undefined,
  setCallWindow: async () => undefined,
  refreshTrips: async () => undefined,
  saveTripPlan: async () => ({ trip: null, error: null }),
  postTripUpdate: async () => ({ deliveredCount: 0, postedThreads: [] }),
  markArrivedInCity: async () => ({ deliveredCount: 0 }),
  updateSafePlaces: async () => undefined,
  togglePocketCheckItem: async () => undefined,
  addPocketCheckItem: async () => undefined,
  removePocketCheckItem: async () => undefined,
  resetPocketCheckGroup: async () => undefined,
  saveOfflineBundle: async () => undefined,
  removeOfflineBundle: async () => undefined,
  endActiveTrip: async () => undefined,
  prepareTrip: async () => undefined,
  toggleOfflineSaved: async () => undefined,
  setColorTheme: async () => undefined,
  setStopIndex: () => undefined,
  toggleSavedStop: () => undefined,
  setEtaNotified: () => undefined,
  toggleAudienceCircle: async () => undefined,
  toggleAudienceContact: async () => undefined,
  addCustomAudienceContact: async () => undefined,
  removeCustomAudienceContact: async () => undefined,
});

export function TravelModeProvider({ children }: { children: ReactNode }) {
  const { api, data, refresh: refreshSession } = useSession();
  const userId = data?.me.id;

  const [loadedFor, setLoadedFor] = useState<number | null>(null);
  const [prefs, setPrefs] = useState<TravelStatePrefs>(DEFAULT_TRAVEL_STATE);
  const prefsRef = useRef<TravelStatePrefs>(DEFAULT_TRAVEL_STATE);
  const [offlinePack, setOfflinePack] = useState<TravelOfflinePack | null>(null);
  const [pocketTemplate, setPocketTemplate] = useState<TravelPocketCheckItemRecord[]>(
    DEFAULT_POCKET_CHECKLIST,
  );
  const offlineRouteRef = useRef<Coordinate[] | null>(null);
  const [trips, setTrips] = useState<TravelTripRecord[]>([]);
  const [stopIndex, setStopIndex] = useState(0);
  const [savedStops, setSavedStops] = useState<string[]>([]);
  const [etaNotified, setEtaNotified] = useState(false);
  const [routePoints, setRoutePoints] = useState<Coordinate[] | null>(null);
  const [routeMinutes, setRouteMinutes] = useState<number | null>(null);
  const [routeKm, setRouteKm] = useState<number | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    if (userId === undefined) return;
    void Promise.all([
      readTravelState(userId),
      readTravelOfflinePack(userId),
      readPocketCheckTemplate(userId),
    ])
      .then(([stored, pack, template]) => {
        if (!mounted) return;
        prefsRef.current = stored;
        setPrefs(stored);
        setOfflinePack(pack);
        if (template?.length) setPocketTemplate(template);
        offlineRouteRef.current = pack?.routePoints?.length ? pack.routePoints : null;
        if (pack?.routePoints?.length) {
          setRoutePoints(pack.routePoints);
        }
        setLoadedFor(userId);
      })
      .catch(() => {
        if (mounted) setLoadedFor(userId);
      });
    return () => {
      mounted = false;
    };
  }, [userId]);

  const refreshTrips = useCallback(async () => {
    if (!api) return;
    try {
      const list = await api.travelTrips();
      setIsOffline(false);
      setTrips(list);
      const currentActive = list.find(item => item.status === 'active') ?? null;
      if (currentActive) {
        setStopIndex(currentActive.active_stop_index ?? 0);
      }
    } catch {
      setIsOffline(true);
      // Keep local / cached offline trip seamlessly when offline.
    }
  }, [api]);

  useEffect(() => {
    let active = true;
    if (!api || userId === undefined) return;
    void api.travelTrips()
      .then(list => {
        if (!active) return;
        setIsOffline(false);
        setTrips(list);
        const currentActive = list.find(item => item.status === 'active') ?? null;
        if (currentActive) {
          setStopIndex(currentActive.active_stop_index ?? 0);
        }
      })
      .catch(() => {
        if (active) setIsOffline(true);
      });
    return () => {
      active = false;
    };
  }, [api, userId]);

  const activeTrip = useMemo<TravelTripRecord | null>(() => {
    const serverActive = trips.find(item => item.status === 'active') ?? null;
    if (serverActive) return serverActive;
    if (offlinePack?.cachedTrip && offlinePack.cachedTrip.status === 'active') {
      return offlinePack.cachedTrip;
    }
    return null;
  }, [offlinePack?.cachedTrip, trips]);

  const originPlace = useMemo<Place>(() => {
    if (activeTrip?.origin_place) return activeTrip.origin_place;
    return DEFAULT_ORIGIN;
  }, [activeTrip]);

  const destinationPlace = useMemo<Place>(() => {
    if (activeTrip?.destination_place) return activeTrip.destination_place;
    return DEFAULT_DESTINATION;
  }, [activeTrip]);

  const stayPlace = useMemo<Place>(() => {
    if (activeTrip?.stay_place) return activeTrip.stay_place;
    if (activeTrip?.stay_name) {
      return {
        name: activeTrip.stay_name,
        address: activeTrip.destination_place?.address || activeTrip.destination_label,
        latitude: destinationPlace.latitude,
        longitude: destinationPlace.longitude,
      };
    }
    return DEFAULT_STAY;
  }, [activeTrip, destinationPlace.latitude, destinationPlace.longitude]);

  const tripScope: TravelTripScope = activeTrip?.scope === 'abroad' ? 'abroad' : 'city';
  const tripPhase: TravelTripPhase = activeTrip?.phase === 'arrived' ? 'arrived' : 'transit';
  const countryCode = (activeTrip?.country_code || (tripScope === 'abroad' ? 'PT' : 'IN')).toUpperCase();
  const countryPack = useMemo(() => getCountryPack(countryCode), [countryCode]);
  const homeTimezone = activeTrip?.home_timezone || 'Asia/Kolkata';
  const destinationTimezone = activeTrip?.destination_timezone || countryPack.timezone;
  const arrivedAt = activeTrip?.arrived_at ?? null;

  const safePlaces = useMemo<TravelSafePlaceRecord[]>(() => {
    if (activeTrip?.safe_places?.length) return activeTrip.safe_places;
    return [
      {
        id: 'primary-stay',
        label: stayPlace.name,
        kind: 'stay',
        address: stayPlace.address,
        latitude: stayPlace.latitude,
        longitude: stayPlace.longitude,
      },
    ];
  }, [activeTrip?.safe_places, stayPlace.address, stayPlace.latitude, stayPlace.longitude, stayPlace.name]);

  const pocketChecklist = useMemo<TravelPocketCheckItemRecord[]>(() => {
    if (activeTrip?.pocket_checklist?.length) return activeTrip.pocket_checklist;
    return pocketTemplate;
  }, [activeTrip, pocketTemplate]);

  const stops = useMemo<ActiveTripStop[]>(
    () => normalizeStops(activeTrip?.stops, destinationPlace),
    [activeTrip?.stops, destinationPlace],
  );

  // Fetch real Mapbox directions for the active trip route when coordinates & token exist.
  useEffect(() => {
    const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim();
    if (!token) return;
    const start: Coordinate = [originPlace.longitude, originPlace.latitude];
    const end: Coordinate = [destinationPlace.longitude, destinationPlace.latitude];
    if (start[0] === end[0] && start[1] === end[1]) return;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    let current = true;

    void directions(start, end, false, controller.signal)
      .then(result => {
        if (!current) return;
        setRoutePoints(result.points);
        setRouteMinutes(result.minutes);
        setRouteKm(result.km);
      })
      .catch(() => {
        // Fallback to cached offline pack route if offline.
        if (current && offlineRouteRef.current?.length) {
          setRoutePoints(offlineRouteRef.current);
        }
      })
      .finally(() => clearTimeout(timer));

    return () => {
      current = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    destinationPlace.latitude,
    destinationPlace.longitude,
    originPlace.latitude,
    originPlace.longitude,
  ]);

  const persist = useCallback(
    async (updater: (current: TravelStatePrefs) => TravelStatePrefs): Promise<TravelStatePrefs> => {
      const nextState = updater(prefsRef.current);
      prefsRef.current = nextState;
      setPrefs(nextState);
      if (userId !== undefined) {
        await saveTravelState(userId, nextState);
      }
      return nextState;
    },
    [userId],
  );

  const setTravelActive = useCallback(
    async (active: boolean) => {
      if (active) trackEvent('travel_mode_opened');
      await persist(current => ({ ...current, active }));
    },
    [persist],
  );

  const setDailyCheckin = useCallback(
    async (enabled: boolean, hour?: number) => {
      const next = await persist(current => ({
        ...current,
        dailyCheckinEnabled: enabled,
        dailyCheckinHour: hour ?? current.dailyCheckinHour,
      }));
      if (userId === undefined) return;
      if (next.dailyCheckinEnabled) {
        void scheduleDailyImOkReminder(userId, next.dailyCheckinHour, destinationPlace.name);
      } else {
        void cancelDailyImOkReminder(userId);
      }
    },
    [destinationPlace.name, persist, userId],
  );

  const setCallWindow = useCallback(
    async (startHour: number, endHour: number) => {
      await persist(current => ({
        ...current,
        callWindowStartHour: ((Math.round(startHour) % 24) + 24) % 24,
        callWindowEndHour: ((Math.round(endHour) % 24) + 24) % 24,
      }));
    },
    [persist],
  );

  const syncAudienceToBackend = useCallback(
    async (nextCircleIds: string[], nextContacts: TravelTripContactRecord[]) => {
      if (!api || !activeTrip || activeTrip.status === 'expired') return;
      try {
        const updated = await api.updateTravelTrip(activeTrip.id, {
          audience_circle_ids: nextCircleIds,
          audience_contacts: nextContacts,
        });
        setTrips(prev => prev.map(item => (item.id === updated.id ? updated : item)));
      } catch {
        // Non-blocking; local prefs still persist.
      }
    },
    [activeTrip, api],
  );

  const saveOfflineBundle = useCallback(
    async (places?: NearbyTravelPlace[]) => {
      if (userId === undefined) return;
      const nowLabel = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const cachedTripSnapshot = activeTrip;
      const pack: TravelOfflinePack = {
        tripId: activeTrip?.id ?? 'jaipur-local',
        savedAt: `Saved at ${nowLabel}`,
        routePoints: routePoints ?? [],
        cachedPlaces: places ?? offlinePack?.cachedPlaces ?? [],
        cachedTrip: cachedTripSnapshot,
      };
      offlineRouteRef.current = pack.routePoints.length ? pack.routePoints : null;
      setOfflinePack(pack);
      await saveTravelOfflinePack(userId, pack);
      await persist(current => ({ ...current, offlineSaved: true }));
      if (api && activeTrip && !activeTrip.offline_saved) {
        try {
          const updated = await api.updateTravelTrip(activeTrip.id, { offline_saved: true });
          setTrips(prev => prev.map(item => (item.id === updated.id ? updated : item)));
        } catch {
          // Offline mode allowed.
        }
      }
    },
    [activeTrip, api, offlinePack, persist, routePoints, userId],
  );

  const removeOfflineBundle = useCallback(async () => {
    if (userId === undefined) return;
    offlineRouteRef.current = null;
    setOfflinePack(null);
    await saveTravelOfflinePack(userId, null);
    await persist(current => ({ ...current, offlineSaved: false }));
    if (api && activeTrip && activeTrip.offline_saved) {
      try {
        const updated = await api.updateTravelTrip(activeTrip.id, { offline_saved: false });
        setTrips(prev => prev.map(item => (item.id === updated.id ? updated : item)));
      } catch {
        // Ignore when offline.
      }
    }
  }, [activeTrip, api, persist, userId]);

  const saveTripPlan = useCallback(
    async (
      input: TravelTripInput,
      offlineOptIn: boolean,
    ): Promise<{ trip: TravelTripRecord | null; error: string | null }> => {
      setSyncBusy(true);
      setSyncError(null);
      try {
        let saved: TravelTripRecord | null = null;
        if (api) {
          if (activeTrip && activeTrip.status === 'active') {
            saved = await api.updateTravelTrip(activeTrip.id, {
              ...input,
              offline_saved: offlineOptIn,
            });
            setTrips(prev => prev.map(item => (item.id === saved!.id ? saved! : item)));
          } else {
            saved = await api.createTravelTrip({
              ...input,
              offline_saved: offlineOptIn,
            });
            setTrips([saved]);
            setStopIndex(0);
          }
        }
        await persist(current => ({
          ...current,
          prepared: true,
          active: true,
          offlineSaved: offlineOptIn,
        }));
        if (offlineOptIn && userId !== undefined) {
          const nowLabel = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
          const pack: TravelOfflinePack = {
            tripId: saved?.id ?? 'local-trip',
            savedAt: `Saved at ${nowLabel}`,
            routePoints: routePoints ?? [],
            cachedPlaces: offlinePack?.cachedPlaces ?? [],
            cachedTrip: saved,
          };
          offlineRouteRef.current = pack.routePoints.length ? pack.routePoints : null;
          setOfflinePack(pack);
          await saveTravelOfflinePack(userId, pack);
        }
        return { trip: saved, error: null };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Couldn’t save your trip plan right now.';
        setSyncError(msg);
        return { trip: null, error: msg };
      } finally {
        setSyncBusy(false);
      }
    },
    [activeTrip, api, offlinePack, persist, routePoints, userId],
  );

  const postTripUpdate = useCallback(
    async (
      kind: TripUpdateKind,
      stopIndexOverride?: number,
      message?: string,
      postcard?: TravelPostcardPayload | null,
    ) => {
      setSyncError(null);
      if (!api || !activeTrip) {
        return { deliveredCount: 0, postedThreads: [] };
      }
      setSyncBusy(true);
      try {
        const result = await api.postTravelTripUpdate(activeTrip.id, {
          kind,
          stop_index: stopIndexOverride,
          message,
          postcard: postcard ?? undefined,
        });
        setTrips(prev => prev.map(item => (item.id === result.trip.id ? result.trip : item)));
        if (kind === 'arrived_stop') {
          setStopIndex(result.trip.active_stop_index ?? 0);
        }
        if (kind === 'im_ok' || kind === 'arrived_city') {
          const todayKey = new Date().toISOString().slice(0, 10);
          void persist(current => ({ ...current, lastImOkDate: todayKey }));
        }
        void refreshSession();
        return {
          deliveredCount: result.delivered_count,
          postedThreads: result.posted_threads,
        };
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Couldn’t send trip update.');
        return { deliveredCount: 0, postedThreads: [] };
      } finally {
        setSyncBusy(false);
      }
    },
    [activeTrip, api, persist, refreshSession],
  );

  const markArrivedInCity = useCallback(
    async (notifyCircle = false): Promise<{ deliveredCount: number }> => {
      const nowIso = new Date().toISOString();
      const todayKey = nowIso.slice(0, 10);
      if (activeTrip) {
        const optimistic: TravelTripRecord = {
          ...activeTrip,
          phase: 'arrived',
          arrived_at: activeTrip.arrived_at ?? nowIso,
        };
        setTrips(prev => prev.map(item => (item.id === optimistic.id ? optimistic : item)));
      }
      if (!api || !activeTrip) {
        if (notifyCircle) {
          void persist(current => ({ ...current, lastImOkDate: todayKey }));
        }
        return { deliveredCount: 0 };
      }
      if (notifyCircle) {
        const result = await postTripUpdate('arrived_city');
        return { deliveredCount: result.deliveredCount };
      }
      try {
        const updated = await api.updateTravelTrip(activeTrip.id, {
          phase: 'arrived',
          arrived_at: activeTrip.arrived_at ?? nowIso,
        });
        setTrips(prev => prev.map(item => (item.id === updated.id ? updated : item)));
      } catch {
        // Keep optimistic arrived phase when offline.
      }
      return { deliveredCount: 0 };
    },
    [activeTrip, api, persist, postTripUpdate],
  );

  const updateSafePlaces = useCallback(
    async (places: TravelSafePlaceRecord[]) => {
      if (!activeTrip) return;
      const optimistic: TravelTripRecord = { ...activeTrip, safe_places: places };
      setTrips(prev => prev.map(item => (item.id === optimistic.id ? optimistic : item)));
      if (!api) return;
      try {
        const updated = await api.updateTravelTrip(activeTrip.id, { safe_places: places });
        setTrips(prev => prev.map(item => (item.id === updated.id ? updated : item)));
      } catch {
        // Keep optimistic state locally until reconnect.
      }
    },
    [activeTrip, api],
  );

  const syncPocketChecklist = useCallback(
    async (nextItems: TravelPocketCheckItemRecord[], updateTemplate = false) => {
      if (updateTemplate) {
        const templateCopy = nextItems.map(item => ({ ...item, checked: false }));
        setPocketTemplate(templateCopy);
        if (userId !== undefined) {
          await savePocketCheckTemplate(userId, templateCopy);
        }
      }
      if (!activeTrip) return;
      const optimistic: TravelTripRecord = { ...activeTrip, pocket_checklist: nextItems };
      setTrips(prev => prev.map(item => (item.id === optimistic.id ? optimistic : item)));
      if (!api) return;
      try {
        const updated = await api.updateTravelTrip(activeTrip.id, { pocket_checklist: nextItems });
        setTrips(prev => prev.map(item => (item.id === updated.id ? updated : item)));
      } catch {
        // Keep optimistic state locally.
      }
    },
    [activeTrip, api, userId],
  );

  const togglePocketCheckItem = useCallback(
    async (itemId: string) => {
      const nextItems = pocketChecklist.map(item =>
        item.id === itemId ? { ...item, checked: !item.checked } : item,
      );
      await syncPocketChecklist(nextItems, false);
    },
    [pocketChecklist, syncPocketChecklist],
  );

  const addPocketCheckItem = useCallback(
    async (label: string, group: 'departure' | 'stepping_out') => {
      const clean = label.trim();
      if (!clean) return;
      const nextItems: TravelPocketCheckItemRecord[] = [
        ...pocketChecklist,
        {
          id: `pk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label: clean,
          group,
          checked: false,
        },
      ];
      await syncPocketChecklist(nextItems, true);
    },
    [pocketChecklist, syncPocketChecklist],
  );

  const removePocketCheckItem = useCallback(
    async (itemId: string) => {
      const nextItems = pocketChecklist.filter(item => item.id !== itemId);
      await syncPocketChecklist(nextItems, true);
    },
    [pocketChecklist, syncPocketChecklist],
  );

  const resetPocketCheckGroup = useCallback(
    async (group: 'departure' | 'stepping_out') => {
      const nextItems = pocketChecklist.map(item =>
        item.group === group ? { ...item, checked: false } : item,
      );
      await syncPocketChecklist(nextItems, false);
    },
    [pocketChecklist, syncPocketChecklist],
  );

  const endActiveTrip = useCallback(async () => {
    setSyncBusy(true);
    try {
      if (api && activeTrip) {
        await api.deleteTravelTrip(activeTrip.id);
      }
      setTrips([]);
      setStopIndex(0);
      setEtaNotified(false);
      if (userId !== undefined) {
        offlineRouteRef.current = null;
        setOfflinePack(null);
        await saveTravelOfflinePack(userId, null);
        await clearPlacePrivateNotes(userId);
        await clearTripDocs(userId);
        await cancelDailyImOkReminder(userId);
      }
      await persist(current => ({
        ...current,
        active: false,
        prepared: false,
        offlineSaved: false,
      }));
    } finally {
      setSyncBusy(false);
    }
  }, [activeTrip, api, persist, userId]);

  const prepareTrip = useCallback(
    async (offlineSavedFlag: boolean) => {
      await persist(current => ({
        ...current,
        prepared: true,
        active: true,
        offlineSaved: offlineSavedFlag,
      }));
    },
    [persist],
  );

  const toggleOfflineSaved = useCallback(async () => {
    if (prefs.offlineSaved) {
      await removeOfflineBundle();
    } else {
      await saveOfflineBundle();
    }
  }, [prefs.offlineSaved, removeOfflineBundle, saveOfflineBundle]);

  const setColorTheme = useCallback(
    async (colorTheme: TravelColorTheme) => {
      await persist(current => ({ ...current, colorTheme }));
    },
    [persist],
  );

  const toggleSavedStop = useCallback((id: string) => {
    setSavedStops(current =>
      current.includes(id) ? current.filter(item => item !== id) : [...current, id],
    );
  }, []);

  const toggleAudienceCircle = useCallback(
    async (circleId: string, defaultCircleIds: string[]) => {
      const next = await persist(current => {
        const baseCircles = current.audienceCustomized ? current.selectedCircleIds : defaultCircleIds;
        const nextCircleIds = baseCircles.includes(circleId)
          ? baseCircles.filter(id => id !== circleId)
          : [...baseCircles, circleId];
        return {
          ...current,
          audienceCustomized: true,
          selectedCircleIds: nextCircleIds,
        };
      });
      if (activeTrip) {
        void syncAudienceToBackend(next.selectedCircleIds, activeTrip.audience_contacts ?? []);
      }
    },
    [activeTrip, persist, syncAudienceToBackend],
  );

  const toggleAudienceContact = useCallback(
    async (contactId: string, defaultCircleIds: string[]) => {
      const next = await persist(current => {
        const baseCircles = current.audienceCustomized ? current.selectedCircleIds : defaultCircleIds;
        const nextContactIds = current.selectedContactIds.includes(contactId)
          ? current.selectedContactIds.filter(id => id !== contactId)
          : [...current.selectedContactIds, contactId];
        return {
          ...current,
          audienceCustomized: true,
          selectedCircleIds: baseCircles,
          selectedContactIds: nextContactIds,
        };
      });
      // Build lightweight contact records for backend DM resolution.
      const contactsPayload: TravelTripContactRecord[] = next.selectedContactIds
        .map((cid): TravelTripContactRecord | null => {
          const custom = next.customContacts.find(c => c.id === cid);
          if (custom) return { id: custom.id, name: custom.name, phone: custom.phone ?? '' };
          if (cid.startsWith('ec:')) {
            const rawId = cid.slice(3);
            const ec = data?.emergencyContacts.find(e => String(e.id) === rawId);
            if (ec) return { id: cid, name: ec.name, phone: ec.phone_number, halo_user_id: ec.halo_user_id };
          }
          if (cid.startsWith('member:')) {
            const uid = Number(cid.slice(7));
            const member = data?.circles.flatMap(c => c.members).find(m => m.user_id === uid);
            if (member) return { id: cid, name: member.name, halo_user_id: uid };
          }
          return null;
        })
        .filter((x): x is TravelTripContactRecord => x !== null);
      if (activeTrip) {
        void syncAudienceToBackend(next.selectedCircleIds, contactsPayload);
      }
    },
    [activeTrip, data?.circles, data?.emergencyContacts, persist, syncAudienceToBackend],
  );

  const addCustomAudienceContact = useCallback(
    async (name: string, phone: string | undefined, defaultCircleIds: string[]) => {
      const cleanName = name.trim();
      if (!cleanName) return;
      const id = `custom:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newContact: TravelPersonContact = {
        id,
        name: cleanName,
        phone: phone?.trim() || undefined,
      };
      const next = await persist(current => {
        const baseCircles = current.audienceCustomized ? current.selectedCircleIds : defaultCircleIds;
        return {
          ...current,
          audienceCustomized: true,
          selectedCircleIds: baseCircles,
          customContacts: [...current.customContacts, newContact],
          selectedContactIds: [...current.selectedContactIds, id],
        };
      });
      if (activeTrip) {
        const contactsPayload = [
          ...(activeTrip.audience_contacts ?? []),
          { id, name: cleanName, phone: phone?.trim() || '' },
        ];
        void syncAudienceToBackend(next.selectedCircleIds, contactsPayload);
      }
    },
    [activeTrip, persist, syncAudienceToBackend],
  );

  const removeCustomAudienceContact = useCallback(
    async (contactId: string) => {
      await persist(current => ({
        ...current,
        audienceCustomized: true,
        customContacts: current.customContacts.filter(item => item.id !== contactId),
        selectedContactIds: current.selectedContactIds.filter(id => id !== contactId),
      }));
      if (activeTrip) {
        const remaining = (activeTrip.audience_contacts ?? []).filter(c => c.id !== contactId);
        void syncAudienceToBackend(activeTrip.audience_circle_ids ?? [], remaining);
      }
    },
    [activeTrip, persist, syncAudienceToBackend],
  );

  const palette = TRAVEL_PALETTES[prefs.colorTheme];
  const ready = userId !== undefined && loadedFor === userId;

  const value = useMemo<TravelContextValue>(
    () => ({
      ready,
      travelActive: prefs.active,
      prepared: prefs.prepared || Boolean(activeTrip),
      offlineSaved: prefs.offlineSaved || Boolean(activeTrip?.offline_saved),
      colorTheme: prefs.colorTheme,
      palette,
      stopIndex,
      savedStops,
      etaNotified,
      activeTrip,
      tripScope,
      tripPhase,
      countryCode,
      countryPack,
      homeTimezone,
      destinationTimezone,
      arrivedAt,
      safePlaces,
      pocketChecklist,
      stops,
      originPlace,
      destinationPlace,
      stayPlace,
      routePoints,
      routeMinutes,
      routeKm,
      offlinePack,
      isOffline,
      syncBusy,
      syncError,
      customContacts: prefs.customContacts,
      audienceCustomized: prefs.audienceCustomized,
      selectedCircleIds: prefs.selectedCircleIds,
      selectedContactIds: prefs.selectedContactIds,
      dailyCheckinEnabled: prefs.dailyCheckinEnabled,
      dailyCheckinHour: prefs.dailyCheckinHour,
      callWindowStartHour: prefs.callWindowStartHour,
      callWindowEndHour: prefs.callWindowEndHour,
      lastImOkDate: prefs.lastImOkDate,
      setTravelActive,
      setDailyCheckin,
      setCallWindow,
      refreshTrips,
      saveTripPlan,
      postTripUpdate,
      markArrivedInCity,
      updateSafePlaces,
      togglePocketCheckItem,
      addPocketCheckItem,
      removePocketCheckItem,
      resetPocketCheckGroup,
      saveOfflineBundle,
      removeOfflineBundle,
      endActiveTrip,
      prepareTrip,
      toggleOfflineSaved,
      setColorTheme,
      setStopIndex,
      toggleSavedStop,
      setEtaNotified,
      toggleAudienceCircle,
      toggleAudienceContact,
      addCustomAudienceContact,
      removeCustomAudienceContact,
    }),
    [
      ready,
      prefs.active,
      prefs.prepared,
      prefs.offlineSaved,
      prefs.colorTheme,
      prefs.customContacts,
      prefs.audienceCustomized,
      prefs.selectedCircleIds,
      prefs.selectedContactIds,
      prefs.dailyCheckinEnabled,
      prefs.dailyCheckinHour,
      prefs.callWindowStartHour,
      prefs.callWindowEndHour,
      prefs.lastImOkDate,
      activeTrip,
      tripScope,
      tripPhase,
      countryCode,
      countryPack,
      homeTimezone,
      destinationTimezone,
      arrivedAt,
      safePlaces,
      pocketChecklist,
      palette,
      stopIndex,
      savedStops,
      etaNotified,
      stops,
      originPlace,
      destinationPlace,
      stayPlace,
      routePoints,
      routeMinutes,
      routeKm,
      offlinePack,
      isOffline,
      syncBusy,
      syncError,
      setTravelActive,
      setDailyCheckin,
      setCallWindow,
      refreshTrips,
      saveTripPlan,
      postTripUpdate,
      markArrivedInCity,
      updateSafePlaces,
      togglePocketCheckItem,
      addPocketCheckItem,
      removePocketCheckItem,
      resetPocketCheckGroup,
      saveOfflineBundle,
      removeOfflineBundle,
      endActiveTrip,
      prepareTrip,
      toggleOfflineSaved,
      setColorTheme,
      toggleSavedStop,
      toggleAudienceCircle,
      toggleAudienceContact,
      addCustomAudienceContact,
      removeCustomAudienceContact,
    ],
  );

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export const useTravelMode = () => useContext(Context);

export function useTravelAudience() {
  const { data } = useSession();
  const {
    activeTrip,
    customContacts,
    audienceCustomized,
    selectedCircleIds,
    selectedContactIds,
    toggleAudienceCircle: rawToggleCircle,
    toggleAudienceContact: rawToggleContact,
    addCustomAudienceContact: rawAddCustom,
    removeCustomAudienceContact,
  } = useTravelMode();

  const defaultCircleIds = useMemo(
    () => buildDefaultCircleIds(data?.circles ?? [], data?.me.id),
    [data?.circles, data?.me.id],
  );

  const audience = useMemo<TravelAudienceSummary>(() => {
    const meId = data?.me.id;
    const circles = data?.circles ?? [];
    const personalCircles = meId !== undefined ? eligibleCircles(circles, meId) : circles;
    const availableCircles: TravelCircleOption[] = personalCircles.map(circle => ({
      id: circle.id,
      name: circle.name,
      memberNames: circle.members
        .filter(member => member.user_id !== meId)
        .map(member => member.name.trim() || 'Circle member'),
    }));

    const contactMap = new Map<string, TravelContactOption>();
    for (const contact of data?.emergencyContacts ?? []) {
      const id = `ec:${contact.id}`;
      contactMap.set(id, {
        id,
        name: contact.name,
        phone: contact.phone_number,
        haloUserId: contact.halo_user_id,
        sourceLabel: contact.relationship?.trim() || 'Emergency contact',
      });
    }
    for (const circle of personalCircles) {
      for (const member of circle.members) {
        if (member.user_id === meId) continue;
        const memberName = member.name.trim() || 'Circle member';
        const alreadyKnown = [...contactMap.values()].some(
          item => item.name.toLowerCase() === memberName.toLowerCase(),
        );
        if (!alreadyKnown) {
          const id = `member:${member.user_id}`;
          if (!contactMap.has(id)) {
            contactMap.set(id, {
              id,
              name: memberName,
              haloUserId: member.user_id,
              sourceLabel: circle.name,
            });
          }
        }
      }
    }
    for (const custom of customContacts) {
      contactMap.set(custom.id, {
        id: custom.id,
        name: custom.name,
        phone: custom.phone,
        sourceLabel: custom.phone || 'Added contact',
        removable: true,
      });
    }
    const availableContacts = [...contactMap.values()];

    const serverCircles = activeTrip?.audience_circle_ids?.filter(id =>
      availableCircles.some(circle => circle.id === id),
    );
    const effectiveCircleIds = audienceCustomized
      ? selectedCircleIds.filter(id => availableCircles.some(circle => circle.id === id))
      : serverCircles && serverCircles.length > 0
        ? serverCircles
        : defaultCircleIds;

    const effectiveContactIds = audienceCustomized
      ? selectedContactIds.filter(id => contactMap.has(id))
      : (activeTrip?.audience_contacts ?? [])
          .map(c => c.id)
          .filter(id => contactMap.has(id));

    const selectedCircles = availableCircles.filter(circle => effectiveCircleIds.includes(circle.id));
    const selectedContacts = availableContacts.filter(contact => effectiveContactIds.includes(contact.id));

    const selectedContactRecords: TravelTripContactRecord[] = selectedContacts.map(contact => ({
      id: contact.id,
      name: contact.name,
      phone: contact.phone ?? '',
      halo_user_id: contact.haloUserId ?? null,
    }));

    const namesSet = new Set<string>();
    for (const circle of selectedCircles) {
      for (const name of circle.memberNames) {
        namesSet.add(name);
      }
    }
    for (const contact of selectedContacts) {
      namesSet.add(contact.name);
    }

    if (!audienceCustomized && namesSet.size === 0) {
      for (const fallback of jaipurTripSeed.sharedNames) {
        namesSet.add(fallback);
      }
    }

    const names = [...namesSet];
    const circleLabels = selectedCircles.map(circle => circle.name);
    const contactLabels = selectedContacts.map(contact => contact.name);

    let title: string;
    if (circleLabels.length > 0 && contactLabels.length > 0) {
      title = `${joinShortList(circleLabels)} + ${joinShortList(contactLabels)}`;
    } else if (circleLabels.length > 0) {
      if (!audienceCustomized && names.length > 0 && names.length <= 2) {
        title = joinShortList(names);
      } else {
        title = joinShortList(circleLabels);
      }
    } else if (contactLabels.length > 0) {
      title = joinShortList(contactLabels);
    } else if (!audienceCustomized) {
      title = FALLBACK_AUDIENCE.title;
    } else {
      title = 'Only you';
    }

    const shortTitle = names.length ? joinShortList(names) : 'Only you';
    const peopleCount = names.length;
    const countLabel =
      peopleCount === 0
        ? 'No updates set'
        : `${peopleCount} ${peopleCount === 1 ? 'person' : 'people'}`;

    return {
      title,
      shortTitle,
      names,
      peopleCount,
      countLabel,
      availableCircles,
      availableContacts,
      selectedCircleIds: effectiveCircleIds,
      selectedContactIds: effectiveContactIds,
      selectedContactRecords,
    };
  }, [
    activeTrip?.audience_circle_ids,
    activeTrip?.audience_contacts,
    audienceCustomized,
    customContacts,
    data?.circles,
    data?.emergencyContacts,
    data?.me.id,
    defaultCircleIds,
    selectedCircleIds,
    selectedContactIds,
  ]);

  const toggleAudienceCircle = useCallback(
    (circleId: string) => rawToggleCircle(circleId, defaultCircleIds),
    [defaultCircleIds, rawToggleCircle],
  );

  const toggleAudienceContact = useCallback(
    (contactId: string) => rawToggleContact(contactId, defaultCircleIds),
    [defaultCircleIds, rawToggleContact],
  );

  const addCustomAudienceContact = useCallback(
    (name: string, phone?: string) => rawAddCustom(name, phone, defaultCircleIds),
    [defaultCircleIds, rawAddCustom],
  );

  return {
    audience,
    toggleAudienceCircle,
    toggleAudienceContact,
    addCustomAudienceContact,
    removeCustomAudienceContact,
  };
}
