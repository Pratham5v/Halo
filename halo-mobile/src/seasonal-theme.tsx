import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

export type SeasonalThemeMode = 'auto' | 'christmas' | 'christmas_violet' | 'classic';

// Stays unmistakably Halo (warm paper + calm berry-shifted violet, far from SOS red #B52E1C).
// Pine green and bright berry are reserved strictly for tiny festive ornaments (holly, garland, hat).
export const CHRISTMAS_PALETTE = {
  paper: '#FFF8F6',
  surface: '#FFFDFA',
  accent: '#7B265B',       // Velvet Mulled Berry — slight warm shift from Halo Violet toward Christmas red
  accentDark: '#631C48',
  accentSoft: '#F5ECF2',
  accentBorder: '#DFC6D6',
  holly: '#2A6B4F',        // Tiny holly leaves / garland cord only
  hollyLight: '#358060',
  berry: '#B33A48',        // Tiny holly berries, Santa hat, fairy lights only
  berrySoft: '#F9ECEE',
  gold: '#D4A24C',         // Twinkling stars, fairy lights, route sheen
  goldSoft: '#FBF2DF',
  line: '#E8DCE3',
  mapBg: '#E4E2EF',        // Cool snowy lavender-blue mist (Halo character + winter crispness)
  mapGlow: '#E4E2EF',
  mapPark: '#D7DFDC',
  mapWater: '#C8D1E6',
  snow: '#FFFFFF',
  snowEdge: 'rgba(170, 162, 198, 0.6)',
  logNight: '#2C1532',     // Deep mulled-plum card for Your Halo log
} as const;

const STORAGE_KEY = 'halo.seasonal-theme.v1';

export function isChristmasSeason(date: Date = new Date()): boolean {
  const month = date.getMonth(); // 0-indexed: 11 = Dec, 0 = Jan
  const day = date.getDate();
  return (month === 11 && day >= 18) || (month === 0 && day <= 2);
}

async function readStoredMode(): Promise<SeasonalThemeMode> {
  try {
    const raw = Platform.OS === 'web'
      ? globalThis.localStorage?.getItem(STORAGE_KEY)
      : await SecureStore.getItemAsync(STORAGE_KEY);
    if (raw === 'auto' || raw === 'christmas' || raw === 'christmas_violet' || raw === 'classic') return raw;
  } catch {
    // Default safely to auto.
  }
  return 'auto';
}

async function writeStoredMode(mode: SeasonalThemeMode): Promise<void> {
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(STORAGE_KEY, mode);
    else await SecureStore.setItemAsync(STORAGE_KEY, mode);
  } catch {
    // Non-blocking storage preference.
  }
}

type SeasonalThemeContextValue = {
  mode: SeasonalThemeMode;
  isChristmas: boolean;
  setMode: (next: SeasonalThemeMode) => void;
  paper: string;
  accent: string;
  accentSoft: string;
  accentBorder: string;
  accentText: string;
  cardBorder: string;
  logNight: string;
  berry: string;
  gold: string;
};

const defaultValue: SeasonalThemeContextValue = {
  mode: 'auto',
  isChristmas: isChristmasSeason(),
  setMode: () => undefined,
  paper: isChristmasSeason() ? CHRISTMAS_PALETTE.paper : '#FFF9F7',
  accent: isChristmasSeason() ? CHRISTMAS_PALETTE.accent : '#4720EA',
  accentSoft: isChristmasSeason() ? CHRISTMAS_PALETTE.accentSoft : '#F1ECF6',
  accentBorder: isChristmasSeason() ? CHRISTMAS_PALETTE.accentBorder : '#C9B7F1',
  accentText: isChristmasSeason() ? CHRISTMAS_PALETTE.accentDark : '#4A319F',
  cardBorder: isChristmasSeason() ? '#E3CDD8' : '#E5DAEE',
  logNight: isChristmasSeason() ? CHRISTMAS_PALETTE.logNight : '#231340',
  berry: CHRISTMAS_PALETTE.berry,
  gold: CHRISTMAS_PALETTE.gold,
};

const SeasonalThemeContext = createContext<SeasonalThemeContextValue>(defaultValue);

export function SeasonalThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<SeasonalThemeMode>('auto');

  useEffect(() => {
    let active = true;
    void readStoredMode().then(saved => {
      if (active) setModeState(saved);
    });
    return () => { active = false; };
  }, []);

  const setMode = useCallback((next: SeasonalThemeMode) => {
    setModeState(next);
    void writeStoredMode(next);
  }, []);

  const isChristmas = mode === 'christmas' || mode === 'christmas_violet' || (mode === 'auto' && isChristmasSeason());
  const useBurgundy = isChristmas && mode !== 'christmas_violet';

  const value = useMemo<SeasonalThemeContextValue>(() => ({
    mode,
    isChristmas,
    setMode,
    paper: useBurgundy ? CHRISTMAS_PALETTE.paper : '#FFF9F7',
    accent: useBurgundy ? CHRISTMAS_PALETTE.accent : '#4720EA',
    accentSoft: useBurgundy ? CHRISTMAS_PALETTE.accentSoft : '#F1ECF6',
    accentBorder: useBurgundy ? CHRISTMAS_PALETTE.accentBorder : '#C9B7F1',
    accentText: useBurgundy ? CHRISTMAS_PALETTE.accentDark : '#4A319F',
    cardBorder: useBurgundy ? '#E3CDD8' : '#E5DAEE',
    logNight: useBurgundy ? CHRISTMAS_PALETTE.logNight : '#231340',
    berry: CHRISTMAS_PALETTE.berry,
    gold: CHRISTMAS_PALETTE.gold,
  }), [isChristmas, mode, setMode, useBurgundy]);

  return (
    <SeasonalThemeContext.Provider value={value}>
      {children}
    </SeasonalThemeContext.Provider>
  );
}

export function useSeasonalTheme() {
  return useContext(SeasonalThemeContext);
}
