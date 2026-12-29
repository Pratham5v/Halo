import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

export type SeasonalThemeMode = 'auto' | 'christmas' | 'christmas_violet' | 'classic';

// Cohesive seasonal palette tokens.
// `christmas` uses the Velvet Mulled Berry / Burgundy palette + frosted lavender-blue map.
// `christmas_violet` keeps Halo's exact original #4720EA violet & #F1E8F5 map with the same Christmas touches.
export const CHRISTMAS_PALETTE = {
  paper: '#FFF8F6',
  surface: '#FFFDFA',
  accent: '#7B265B',       // Velvet Mulled Berry / Burgundy
  accentDark: '#631C48',
  accentSoft: '#F5ECF2',
  accentBorder: '#DFC6D6',
  holly: '#2A6B4F',
  hollyLight: '#3C7E62',
  gold: '#E6C472',         // Soft champagne gold (gliding sheen, arrival ring, sparkles, baubles)
  goldInk: '#C89B3C',      // Higher-contrast warm gold for the tiny dot in halo. on light paper
  goldSoft: '#FBF3E1',
  berry: '#B33A48',        // Reserved for tiny Santa hat, sleigh pack & garland baubles
  line: '#E8DCE3',
  mapBg: '#E4E2EF',        // Cool snowy lavender-blue mist
  mapGlow: '#EAE7F2',
  mapPark: '#D7DFDC',
  mapWater: '#C8D1E6',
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
  paper: activeByDefault ? CHRISTMAS_PALETTE.paper : '#FFF9F7',
  accent: activeByDefault ? CHRISTMAS_PALETTE.accent : '#4720EA',
  accentSoft: activeByDefault ? CHRISTMAS_PALETTE.accentSoft : '#F1ECF6',
  accentBorder: activeByDefault ? CHRISTMAS_PALETTE.accentBorder : '#C9B7F1',
  accentText: activeByDefault ? CHRISTMAS_PALETTE.accentDark : '#4A319F',
  cardBorder: activeByDefault ? '#E8DCE3' : '#E5DAEE',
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
    paper: useFrostMap ? CHRISTMAS_PALETTE.paper : '#FFF9F7',
    accent: useFrostMap ? CHRISTMAS_PALETTE.accent : '#4720EA',
    accentSoft: useFrostMap ? CHRISTMAS_PALETTE.accentSoft : '#EEE6FA',
    accentBorder: useFrostMap ? CHRISTMAS_PALETTE.accentBorder : '#C9B7F1',
    accentText: useFrostMap ? CHRISTMAS_PALETTE.accentDark : '#4A319F',
    cardBorder: useFrostMap ? '#E8DCE3' : '#E5DAEE',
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
