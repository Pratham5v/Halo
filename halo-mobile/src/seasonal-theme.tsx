import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

export type SeasonalThemeMode = 'auto' | 'christmas' | 'christmas_violet' | 'classic';

// Cohesive seasonal palette tokens.
// `christmas` uses deep winter indigo-plum + frosted lavender map so white dot snow pops.
// `christmas_violet` keeps Halo's exact original #4720EA violet & #F1E8F5 map with the same minimal Christmas touches.
export const CHRISTMAS_PALETTE = {
  paper: '#FFF9F7',
  surface: '#FFFDFA',
  accent: '#3A2B66',       // Deep winter indigo-plum
  accentDark: '#261C49',
  accentSoft: '#EFEAF7',
  accentBorder: '#D8CEE8',
  gold: '#E6C472',         // Soft champagne gold (gliding sheen, arrival ring, sparkles, sleigh runners)
  goldInk: '#C89B3C',      // Higher-contrast warm gold for the tiny dot in halo. on light paper
  goldSoft: '#FBF3E1',
  berry: '#B33A48',        // Reserved exclusively for tiny Santa hat & sleigh pack accent
  line: '#E8DFEE',
  mapBg: '#DAD7EA',        // Frosted dusk-lavender for `christmas`
  mapGlow: '#E7E2F3',
  mapPark: '#CCD7D5',
  mapWater: '#BFC9E2',
  logNight: '#261C49',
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
  useFrostMap: boolean;
  setMode: (next: SeasonalThemeMode) => void;
  paper: string;
  accent: string;
  accentSoft: string;
  accentBorder: string;
  accentText: string;
  cardBorder: string;
  logNight: string;
  gold: string;
  goldInk: string;
};

const activeByDefault = isChristmasSeason();

const defaultValue: SeasonalThemeContextValue = {
  mode: 'auto',
  isChristmas: activeByDefault,
  useFrostMap: activeByDefault,
  setMode: () => undefined,
  paper: '#FFF9F7',
  accent: activeByDefault ? CHRISTMAS_PALETTE.accent : '#4720EA',
  accentSoft: activeByDefault ? CHRISTMAS_PALETTE.accentSoft : '#F1ECF6',
  accentBorder: activeByDefault ? CHRISTMAS_PALETTE.accentBorder : '#C9B7F1',
  accentText: activeByDefault ? CHRISTMAS_PALETTE.accentDark : '#4A319F',
  cardBorder: activeByDefault ? '#E8DFEE' : '#E5DAEE',
  logNight: activeByDefault ? CHRISTMAS_PALETTE.logNight : '#231340',
  gold: CHRISTMAS_PALETTE.gold,
  goldInk: CHRISTMAS_PALETTE.goldInk,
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
  const useFrostMap = isChristmas && mode !== 'christmas_violet';

  const value = useMemo<SeasonalThemeContextValue>(() => ({
    mode,
    isChristmas,
    useFrostMap,
    setMode,
    paper: '#FFF9F7',
    accent: useFrostMap ? CHRISTMAS_PALETTE.accent : '#4720EA',
    accentSoft: useFrostMap ? CHRISTMAS_PALETTE.accentSoft : '#EEE6FA',
    accentBorder: useFrostMap ? CHRISTMAS_PALETTE.accentBorder : '#C9B7F1',
    accentText: useFrostMap ? CHRISTMAS_PALETTE.accentDark : '#4A319F',
    cardBorder: useFrostMap ? '#E8DFEE' : '#E5DAEE',
    logNight: useFrostMap ? CHRISTMAS_PALETTE.logNight : '#231340',
    gold: CHRISTMAS_PALETTE.gold,
    goldInk: CHRISTMAS_PALETTE.goldInk,
  }), [isChristmas, mode, setMode, useFrostMap]);

  return (
    <SeasonalThemeContext.Provider value={value}>
      {children}
    </SeasonalThemeContext.Provider>
  );
}

export function useSeasonalTheme() {
  return useContext(SeasonalThemeContext);
}
