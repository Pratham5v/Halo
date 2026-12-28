import { useWindowDimensions } from 'react-native';

/**
 * Shared font-scale ceilings so Android/iOS Display Size and Font Size
 * settings stay readable without inflating fixed chrome, pills, or headlines
 * into clipping or unexpected scrolling.
 */
export const FONT_SCALE = {
  /** Tight chrome: tab labels, pills, chips, badges, header buttons, SOS chip. */
  chrome: 1.08,
  /** Large editorial headlines, wordmarks, and hero timers/ETAs. */
  display: 1.1,
  /** Standard UI controls, row titles, section headers, buttons, and inputs. */
  ui: 1.15,
  /** Longer body prose, descriptions, notices, and message text. */
  body: 1.22,
} as const;

export type ResponsiveLayout = {
  width: number;
  height: number;
  fontScale: number;
  effectiveWidth: number;
  effectiveHeight: number;
  narrow: boolean;
  short: boolean;
  compact: boolean;
  tight: boolean;
};

/**
 * Computes responsive layout flags from BOTH logical dp dimensions and
 * system fontScale (Android "Display size" shrinks dp width/height while
 * "Font size" bumps fontScale).
 */
export function useResponsiveLayout(): ResponsiveLayout {
  const { width, height, fontScale } = useWindowDimensions();
  const safeFontScale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
  const effectiveWidth = width / Math.max(1, Math.min(safeFontScale, 1.35));
  const effectiveHeight = height / Math.max(1, Math.min(safeFontScale, 1.25));
  const narrow = width < 380 || effectiveWidth < 365;
  const short = height < 780 || effectiveHeight < 710;
  const compact = narrow || short || safeFontScale > 1.08;
  const tight = width < 350 || height < 700 || effectiveWidth < 330;

  return {
    width,
    height,
    fontScale: safeFontScale,
    effectiveWidth,
    effectiveHeight,
    narrow,
    short,
    compact,
    tight,
  };
}
