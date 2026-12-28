import { Dimensions, useWindowDimensions } from 'react-native';

/**
 * Exact measured reference phone viewport from Halo's golden screenshots
 * (738x1600 px at 1.818 px/dp => 406 x 880 dp).
 * Phones at or above this baseline get UI_SCALE = 1.0 (zero visual change).
 * Narrower / Display-Size-zoomed phones (e.g. 322 x 720 dp) scale proportionally
 * so every card, chip, row, icon, avatar, and headline keeps the exact same
 * layout proportions with zero clipping or unintended wrapping.
 */
export const BASE_WIDTH = 406;
export const BASE_HEIGHT = 880;
export const MIN_UI_SCALE = 0.78;
export const MAX_UI_SCALE = 1.0;

/**
 * Shared font-scale ceilings so Android/iOS Font Size settings stay readable
 * without inflating fixed chrome, pills, or headlines past their containers.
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

export function computeUiScale(width: number, height: number): number {
  const safeW = Number.isFinite(width) && width > 0 ? width : BASE_WIDTH;
  const safeH = Number.isFinite(height) && height > 0 ? height : BASE_HEIGHT;
  const byWidth = safeW / BASE_WIDTH;
  const byHeight = (safeH / BASE_HEIGHT) * 1.02;
  const raw = Math.min(byWidth, byHeight);
  return Math.max(MIN_UI_SCALE, Math.min(MAX_UI_SCALE, raw));
}

const initialWindow = Dimensions.get('window');
export const UI_SCALE = computeUiScale(initialWindow.width, initialWindow.height);

/**
 * Proportional spacing / dimension / radius scale.
 * Returns the exact input on >= 406x880 dp phones (UI_SCALE === 1).
 * Leaves 0, tiny hairlines (<= 2), and sentinel pill radii (>= 900) untouched.
 */
export function s(value: number): number {
  if (UI_SCALE >= 0.999 || value === 0) return value;
  const abs = Math.abs(value);
  if (abs <= 2 || abs >= 900) return value;
  return Math.round(value * UI_SCALE * 10) / 10;
}

/**
 * Proportional font / line-height scale.
 * Returns the exact input on >= 406x880 dp phones (UI_SCALE === 1).
 */
export function sf(value: number): number {
  if (UI_SCALE >= 0.999 || value <= 0) return value;
  return Math.round(value * UI_SCALE * 2) / 2;
}

export type ResponsiveLayout = {
  width: number;
  height: number;
  fontScale: number;
  uiScale: number;
  effectiveWidth: number;
  effectiveHeight: number;
  narrow: boolean;
  short: boolean;
  compact: boolean;
  tight: boolean;
};

/**
 * Computes responsive layout flags from logical dp dimensions and fontScale.
 * When UI_SCALE already normalizes a narrower screen toward BASE_WIDTH,
 * narrow/tight flags only trigger for genuinely extreme or high-fontScale cases.
 */
export function useResponsiveLayout(): ResponsiveLayout {
  const { width, height, fontScale } = useWindowDimensions();
  const safeFontScale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
  const uiScale = computeUiScale(width, height);
  const virtualWidth = width / uiScale;
  const virtualHeight = height / uiScale;
  const effectiveWidth = virtualWidth / Math.max(1, Math.min(safeFontScale, 1.35));
  const effectiveHeight = virtualHeight / Math.max(1, Math.min(safeFontScale, 1.25));
  const narrow = effectiveWidth < 365;
  const short = effectiveHeight < 740;
  const compact = narrow || short || safeFontScale > 1.08;
  const tight = effectiveWidth < 330 || effectiveHeight < 680;

  return {
    width,
    height,
    fontScale: safeFontScale,
    uiScale,
    effectiveWidth,
    effectiveHeight,
    narrow,
    short,
    compact,
    tight,
  };
}
