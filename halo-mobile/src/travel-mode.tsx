import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import type { Circle } from './api';
import { eligibleCircles } from './saved-journeys';
import { useSession } from './session';
import { jaipurTripSeed } from './travel-data';
import {
  DEFAULT_TRAVEL_STATE,
  readTravelState,
  saveTravelState,
  type TravelColorTheme,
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
};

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
};

function buildDefaultCircleIds(circles: Circle[], meId?: number): string[] {
  const personal = meId !== undefined ? eligibleCircles(circles, meId) : circles;
  const preferred =
    personal.find(circle => circle.name.toLowerCase().includes('flatmates')) ??
    personal[0];
  return preferred ? [preferred.id] : [];
}

function joinShortList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} & ${items[1]}`;
  return `${items[0]}, ${items[1]} +${items.length - 2}`;
}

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
  customContacts: TravelPersonContact[];
  audienceCustomized: boolean;
  selectedCircleIds: string[];
  selectedContactIds: string[];
  setTravelActive: (active: boolean) => Promise<void>;
  prepareTrip: (offlineSaved: boolean) => Promise<void>;
  toggleOfflineSaved: () => Promise<void>;
  setColorTheme: (theme: TravelColorTheme) => Promise<void>;
  setStopIndex: (index: number) => void;
  toggleSavedStop: (id: string) => void;
  setEtaNotified: (sent: boolean) => void;
  toggleAudienceCircle: (circleId: string, defaultCircleIds: string[]) => Promise<void>;
  toggleAudienceContact: (contactId: string, defaultCircleIds: string[]) => Promise<void>;
  addCustomAudienceContact: (name: string, phone: string | undefined, defaultCircleIds: string[]) => Promise<void>;
  removeCustomAudienceContact: (contactId: string) => Promise<void>;
};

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
  customContacts: [],
  audienceCustomized: false,
  selectedCircleIds: [],
  selectedContactIds: [],
  setTravelActive: async () => undefined,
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
  const { data } = useSession();
  const userId = data?.me.id;
  const [loadedFor, setLoadedFor] = useState<number | null>(null);
  const [prefs, setPrefs] = useState<TravelStatePrefs>(DEFAULT_TRAVEL_STATE);
  const [stopIndex, setStopIndex] = useState(0);
  const [savedStops, setSavedStops] = useState<string[]>([]);
  const [etaNotified, setEtaNotified] = useState(false);

  useEffect(() => {
    let mounted = true;
    if (userId === undefined) return;
    void readTravelState(userId).then(stored => {
      if (!mounted) return;
      setPrefs(stored);
      setLoadedFor(userId);
    }).catch(() => {
      if (mounted) setLoadedFor(userId);
    });
    return () => { mounted = false; };
  }, [userId]);

  const persist = useCallback(async (updater: (current: TravelStatePrefs) => TravelStatePrefs) => {
    let nextState = DEFAULT_TRAVEL_STATE;
    setPrefs(current => {
      nextState = updater(current);
      return nextState;
    });
    if (userId !== undefined) {
      await saveTravelState(userId, nextState);
    }
  }, [userId]);

  const setTravelActive = useCallback(async (active: boolean) => {
    await persist(current => ({ ...current, active }));
  }, [persist]);

  const prepareTrip = useCallback(async (offlineSaved: boolean) => {
    await persist(current => ({ ...current, prepared: true, active: true, offlineSaved }));
  }, [persist]);

  const toggleOfflineSaved = useCallback(async () => {
    await persist(current => ({ ...current, offlineSaved: !current.offlineSaved }));
  }, [persist]);

  const setColorTheme = useCallback(async (colorTheme: TravelColorTheme) => {
    await persist(current => ({ ...current, colorTheme }));
  }, [persist]);

  const toggleSavedStop = useCallback((id: string) => {
    setSavedStops(current => (current.includes(id) ? current.filter(item => item !== id) : [...current, id]));
  }, []);

  const toggleAudienceCircle = useCallback(async (circleId: string, defaultCircleIds: string[]) => {
    await persist(current => {
      const baseCircles = current.audienceCustomized ? current.selectedCircleIds : defaultCircleIds;
      const nextCircles = baseCircles.includes(circleId)
        ? baseCircles.filter(id => id !== circleId)
        : [...baseCircles, circleId];
      return {
        ...current,
        audienceCustomized: true,
        selectedCircleIds: nextCircles,
      };
    });
  }, [persist]);

  const toggleAudienceContact = useCallback(async (contactId: string, defaultCircleIds: string[]) => {
    await persist(current => {
      const baseCircles = current.audienceCustomized ? current.selectedCircleIds : defaultCircleIds;
      const nextContacts = current.selectedContactIds.includes(contactId)
        ? current.selectedContactIds.filter(id => id !== contactId)
        : [...current.selectedContactIds, contactId];
      return {
        ...current,
        audienceCustomized: true,
        selectedCircleIds: baseCircles,
        selectedContactIds: nextContacts,
      };
    });
  }, [persist]);

  const addCustomAudienceContact = useCallback(async (
    name: string,
    phone: string | undefined,
    defaultCircleIds: string[],
  ) => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const id = `custom:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newContact: TravelPersonContact = {
      id,
      name: cleanName,
      phone: phone?.trim() || undefined,
    };
    await persist(current => {
      const baseCircles = current.audienceCustomized ? current.selectedCircleIds : defaultCircleIds;
      return {
        ...current,
        audienceCustomized: true,
        selectedCircleIds: baseCircles,
        customContacts: [...current.customContacts, newContact],
        selectedContactIds: [...current.selectedContactIds, id],
      };
    });
  }, [persist]);

  const removeCustomAudienceContact = useCallback(async (contactId: string) => {
    await persist(current => ({
      ...current,
      audienceCustomized: true,
      customContacts: current.customContacts.filter(item => item.id !== contactId),
      selectedContactIds: current.selectedContactIds.filter(id => id !== contactId),
    }));
  }, [persist]);

  const palette = TRAVEL_PALETTES[prefs.colorTheme];
  const ready = userId !== undefined && loadedFor === userId;

  const value = useMemo<TravelContextValue>(
    () => ({
      ready,
      travelActive: prefs.active,
      prepared: prefs.prepared,
      offlineSaved: prefs.offlineSaved,
      colorTheme: prefs.colorTheme,
      palette,
      stopIndex,
      savedStops,
      etaNotified,
      customContacts: prefs.customContacts,
      audienceCustomized: prefs.audienceCustomized,
      selectedCircleIds: prefs.selectedCircleIds,
      selectedContactIds: prefs.selectedContactIds,
      setTravelActive,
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
      palette,
      stopIndex,
      savedStops,
      etaNotified,
      setTravelActive,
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

    const effectiveCircleIds = audienceCustomized
      ? selectedCircleIds.filter(id => availableCircles.some(circle => circle.id === id))
      : defaultCircleIds;
    const effectiveContactIds = audienceCustomized
      ? selectedContactIds.filter(id => contactMap.has(id))
      : [];

    const selectedCircles = availableCircles.filter(circle => effectiveCircleIds.includes(circle.id));
    const selectedContacts = availableContacts.filter(contact => effectiveContactIds.includes(contact.id));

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
    };
  }, [audienceCustomized, customContacts, data?.circles, data?.emergencyContacts, data?.me.id, defaultCircleIds, selectedCircleIds, selectedContactIds]);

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
