import { memo } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import type { NearbyTravelPlace } from '../api';
import type { Coordinate } from '../directions';
import type { TravelPalette } from '../travel-mode';
import { s, sf, useResponsiveLayout } from '../layout';
import { TravelMapCanvas, hasTravelRealMaps } from './TravelRealMap';
import { Icon, Strong, color } from './ui';

export type TravelGlyphName =
  | 'route'
  | 'signal'
  | 'fuel'
  | 'food'
  | 'rest'
  | 'lock'
  | 'pin'
  | 'navigation'
  | 'bookmark'
  | 'map'
  | 'home'
  | 'phone'
  | 'check'
  | 'menu'
  | 'arrow-right'
  | 'car'
  | 'tyre'
  | 'medical'
  | 'shield'
  | 'dots'
  | 'expand'
  | 'speaker'
  | 'stop'
  | 'camera';

export function TravelGlyph({
  name,
  tint = color.ink,
  size = 18,
  filled = false,
}: {
  name: TravelGlyphName;
  tint?: string;
  size?: number;
  filled?: boolean;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {name === 'route' ? (
        <>
          <Path d="M5 19c0-3 2-5 5-5h4a5 5 0 0 0 5-5" stroke={tint} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
          <Circle cx={5} cy={5} r={2} stroke={tint} strokeWidth={1.9} />
          <Circle cx={19} cy={9} r={2} stroke={tint} strokeWidth={1.9} />
        </>
      ) : name === 'signal' ? (
        <>
          <Path d="M3 7.5A14.5 14.5 0 0 1 21 7" stroke={tint} strokeWidth={1.9} strokeLinecap="round" />
          <Path d="M6 11a9.5 9.5 0 0 1 12 0" stroke={tint} strokeWidth={1.9} strokeLinecap="round" />
          <Path d="M9 14a5 5 0 0 1 6 0" stroke={tint} strokeWidth={1.9} strokeLinecap="round" />
          <Circle cx={12} cy={18} r={1.2} fill={tint} />
        </>
      ) : name === 'fuel' ? (
        <>
          <Path d="M4 21V4h10v17M3 21h12M7 8h4m9 13V9l-3-3m3 7h-3m1 3v1a1 1 0 0 0 2 0V9" stroke={tint} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
          <Path d="M14 6h2a2 2 0 0 1 2 2v1" stroke={tint} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : name === 'food' ? (
        <Path d="M4 10h13v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-5Zm13 1h2a2 2 0 0 1 0 4h-2M7 4v3M11 4v3" stroke={tint} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      ) : name === 'rest' ? (
        <>
          <Circle cx={12} cy={12} r={9} stroke={tint} strokeWidth={1.8} />
          <Path d="M12 7v5l3 2" stroke={tint} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : name === 'lock' ? (
        <>
          <Rect x={5} y={10} width={14} height={11} rx={2} stroke={tint} strokeWidth={1.8} />
          <Path d="M8 10V7a4 4 0 0 1 8 0v3" stroke={tint} strokeWidth={1.8} strokeLinecap="round" />
        </>
      ) : name === 'pin' ? (
        <>
          <Path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" stroke={tint} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
          <Circle cx={12} cy={10} r={2.5} stroke={tint} strokeWidth={1.8} />
        </>
      ) : name === 'navigation' ? (
        <Path d="m3 11 18-8-8 18-2.5-7.5L3 11Z" stroke={tint} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
      ) : name === 'bookmark' ? (
        <Path
          d="M5 4h14v17l-7-4-7 4V4Z"
          stroke={tint}
          fill={filled ? tint : 'none'}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : name === 'map' ? (
        <Path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15" stroke={tint} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      ) : name === 'home' ? (
        <Path d="m3 10 9-7 9 7v10H3V10Zm6 10v-6h6v6" stroke={tint} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      ) : name === 'phone' ? (
        <Path d="M8 4H4v3a13 13 0 0 0 13 13h3v-4l-5-2-2 2a10 10 0 0 1-5-5l2-2-2-5Z" stroke={tint} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      ) : name === 'check' ? (
        <Path d="m5 12 4 4L19 6" stroke={tint} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      ) : name === 'menu' ? (
        <Path d="M4 6h16M4 12h16M4 18h16" stroke={tint} strokeWidth={1.9} strokeLinecap="round" />
      ) : name === 'car' ? (
        <>
          <Path d="M5 16v2a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-2m8 0v2a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-2M4 16h16v-4l-2-5H6l-2 5v4Z" stroke={tint} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
          <Circle cx={7.5} cy={13.5} r={0.9} fill={tint} />
          <Circle cx={16.5} cy={13.5} r={0.9} fill={tint} />
        </>
      ) : name === 'tyre' ? (
        <>
          <Circle cx={12} cy={12} r={8.5} stroke={tint} strokeWidth={1.7} />
          <Circle cx={12} cy={12} r={3} stroke={tint} strokeWidth={1.7} />
        </>
      ) : name === 'medical' ? (
        <Path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6V4Z" stroke={tint} strokeWidth={1.7} strokeLinejoin="round" />
      ) : name === 'shield' ? (
        <Path d="M12 3 5 6v6c0 4.6 3 8.1 7 9 4-.9 7-4.4 7-9V6l-7-3Z" stroke={tint} strokeWidth={1.7} strokeLinejoin="round" />
      ) : name === 'dots' ? (
        <>
          <Circle cx={6.5} cy={12} r={1.4} fill={tint} />
          <Circle cx={12} cy={12} r={1.4} fill={tint} />
          <Circle cx={17.5} cy={12} r={1.4} fill={tint} />
        </>
      ) : name === 'expand' ? (
        <Path
          d="M4 9V5a1 1 0 0 1 1-1h4m6 0h4a1 1 0 0 1 1 1v4m0 6v4a1 1 0 0 1-1 1h-4m-6 0H5a1 1 0 0 1-1-1v-4"
          stroke={tint}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : name === 'camera' ? (
        <>
          <Path
            d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.3-1.8h5.2L15.9 6h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-8Z"
            stroke={tint}
            strokeWidth={1.7}
            strokeLinejoin="round"
          />
          <Circle cx={12} cy={12.5} r={3.2} stroke={tint} strokeWidth={1.7} />
        </>
      ) : name === 'speaker' ? (
        <>
          <Path
            d="M11 5 6 9H3v6h3l5 4V5Z"
            stroke={tint}
            strokeWidth={1.8}
            strokeLinejoin="round"
          />
          <Path
            d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"
            stroke={tint}
            strokeWidth={1.7}
            strokeLinecap="round"
          />
        </>
      ) : name === 'stop' ? (
        <Rect x={7} y={7} width={10} height={10} rx={2} fill={tint} />
      ) : (
        <Path d="M4 12h15m-6-6 6 6-6 6" stroke={tint} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      )}
    </Svg>
  );
}

export function TravelHeader({
  modeTag,
  palette,
  onBack,
  onSos,
  onModePress,
}: {
  modeTag: string;
  palette: TravelPalette;
  onBack?: () => void;
  onSos?: () => void;
  onModePress?: () => void;
}) {
  const { narrow } = useResponsiveLayout();
  const formatTag = (raw: string) =>
    raw
      .toLowerCase()
      .replace(/\b\w/g, ch => ch.toUpperCase());

  const label = onModePress ? (
    <Pressable
      onPress={onModePress}
      accessibilityRole="button"
      hitSlop={8}
      style={({ pressed }) => [styles.modeLabelTap, pressed && { opacity: 0.65 }]}
    >
      <Text maxFontSizeMultiplier={1.12} style={styles.modeText}>{formatTag(modeTag)}</Text>
      <Icon name="chevron-down" size={13} tint={color.muted} />
    </Pressable>
  ) : (
    <Text maxFontSizeMultiplier={1.12} style={styles.modeText}>{formatTag(modeTag)}</Text>
  );

  return (
    <View style={styles.header}>
      <View style={styles.brandGroup}>
        {onBack ? (
          <>
            <Pressable
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.65 }]}
            >
              <Icon name="chevron-back" size={20} tint={color.ink} />
            </Pressable>
            {label}
          </>
        ) : (
          <Text maxFontSizeMultiplier={1.1} style={[styles.brand, narrow && { fontSize: 33, lineHeight: 40, letterSpacing: -1.6 }]}>
            halo<Text maxFontSizeMultiplier={1.2} style={{ color: palette.accent }}>.</Text>
          </Text>
        )}
      </View>
      <View style={styles.headRight}>
        {!onBack ? label : null}
        {onSos ? (
          <Pressable
            onPress={onSos}
            accessibilityRole="button"
            accessibilityLabel="SOS"
            style={({ pressed }) => [styles.sosBtn, narrow && { minWidth: 74, height: 42, paddingHorizontal: 14 }, pressed && styles.sosPressed]}
          >
            <Text maxFontSizeMultiplier={1.12} style={[styles.sosLabel, narrow && { fontSize: 15, lineHeight: 20, letterSpacing: 1.3 }]}>SOS</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function TravelPrimaryButton({
  label,
  icon = 'arrow-right',
  palette,
  onPress,
  style,
}: {
  label: string;
  icon?: TravelGlyphName;
  palette: TravelPalette;
  onPress: () => void;
  style?: ViewStyle;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.primaryBtn,
        { backgroundColor: palette.accent },
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      <Strong style={styles.primaryBtnLabel}>{label}</Strong>
      <TravelGlyph name={icon} tint={color.white} size={17} />
    </Pressable>
  );
}

export const MiniTripMap = memo(function MiniTripMap({
  palette,
  fromLabel,
  toLabel,
  originCoord,
  destinationCoord,
  routePoints,
  destinationOnly = false,
}: {
  palette: TravelPalette;
  fromLabel: string;
  toLabel: string;
  originCoord?: Coordinate | null;
  destinationCoord?: Coordinate | null;
  routePoints?: Coordinate[] | null;
  destinationOnly?: boolean;
}) {
  const svgFallback = (
    <Svg width="100%" height={128} viewBox="0 0 350 100" preserveAspectRatio="xMidYMid slice">
      <Rect width={350} height={100} fill={palette.mapBg} />
      <Path
        d="M-10 23H370M-10 53H370M-10 82H370M55-10v130M115-10v120M184-10v120M260-10v120M320-10v120"
        stroke="#FFFFFF"
        strokeWidth={5}
      />
      <Path
        d="M-8 74c44-24 60-12 97-27s57 11 95-2 66-16 117-3 59-1 68-10"
        fill="none"
        stroke={palette.mapBlock}
        strokeWidth={12}
      />
      {destinationOnly ? (
        <>
          <Circle cx={175} cy={50} r={22} fill={palette.accent} opacity={0.14} />
          <Circle cx={175} cy={50} r={8} fill={palette.accent} stroke="#FFFFFF" strokeWidth={3} />
        </>
      ) : (
        <>
          <Path
            d="M28 76c36-2 50-21 78-22 32-2 40 18 71 12 35-6 45-39 82-38 23 1 33 8 54 7"
            fill="none"
            stroke={palette.accent}
            strokeWidth={3.5}
            strokeLinecap="round"
          />
          <Circle cx={28} cy={76} r={6} fill="#FFFFFF" stroke={palette.accent} strokeWidth={3} />
          <Circle cx={313} cy={35} r={8} fill={palette.accent} stroke="#FFFFFF" strokeWidth={3} />
          <Path d="M313 31v8m-3-4h6" stroke="#FFFFFF" strokeWidth={1.6} strokeLinecap="round" />
        </>
      )}
    </Svg>
  );

  return (
    <View style={styles.miniMapBox}>
      <TravelMapCanvas
        palette={palette}
        height={100}
        origin={destinationOnly ? null : originCoord}
        destination={destinationCoord}
        routePoints={destinationOnly ? null : routePoints}
        bottomPadding={destinationOnly ? 16 : 26}
        fallback={svgFallback}
      />
      {!destinationOnly && fromLabel ? (
        <View style={[styles.mapCornerLabel, { left: 8, bottom: 8 }]}>
          <Text maxFontSizeMultiplier={1.2} style={styles.mapCornerText}>{fromLabel.toUpperCase()}</Text>
        </View>
      ) : null}
      <View style={[styles.mapCornerLabel, { right: 8, top: 8 }]}>
        <Text maxFontSizeMultiplier={1.2} style={styles.mapCornerText}>
          {destinationOnly ? `IN ${toLabel.toUpperCase()}` : toLabel.toUpperCase()}
        </Text>
      </View>
    </View>
  );
});

export const DaybookCityMap = memo(function DaybookCityMap({
  palette,
  dayPill,
  activeStopLabel,
  stopIndex,
  height = 306,
  originCoord,
  destinationCoord,
  userLocation,
  stopMarkers = [],
  routePoints,
  offlineBadgeLabel,
  onNeedHand,
  bottomOffset = 40,
}: {
  palette: TravelPalette;
  dayPill: string;
  stopsPlannedLabel?: string;
  activeStopLabel: string;
  updatedLabel?: string;
  stopIndex: number;
  height?: number;
  originCoord?: Coordinate | null;
  destinationCoord?: Coordinate | null;
  userLocation?: Coordinate | null;
  stopMarkers?: { id: string; coordinate: Coordinate; selected?: boolean }[];
  routePoints?: Coordinate[] | null;
  offlineBadgeLabel?: string | null;
  onNeedHand?: () => void;
  bottomOffset?: number;
}) {
  const pinCoords =
    stopIndex === 1
      ? { left: '64%' as const, top: '23%' as const, labelLeft: '36%' as const, labelTop: '25%' as const }
      : stopIndex === 2
        ? { left: '54%' as const, top: '42%' as const, labelLeft: '24%' as const, labelTop: '44%' as const }
        : { left: '70%' as const, top: '27%' as const, labelLeft: '41%' as const, labelTop: '29%' as const };

  const showSvgOverlays = !hasTravelRealMaps || (!routePoints?.length && !destinationCoord && !stopMarkers.length);

  const svgFallback = (
    <>
      <Svg width="100%" height="100%" viewBox="0 0 374 346" preserveAspectRatio="xMidYMid slice">
        <Rect width={374} height={346} fill={palette.mapBg} />
        <Path
          d="M-25 61H410M-25 116H410M-25 172H410M-25 232H410M-25 290H410M39-20V380M97-20V380M153-20V380M215-20V380M274-20V380M334-20V380"
          stroke="#FFFFFF"
          strokeWidth={6}
        />
        <Path
          d="M0 264c42-22 79-34 123-22 45 12 68 7 98-10s58-29 153-7v121H0Z"
          fill={palette.mapBlock}
        />
        <Path
          d="M-12 65c45 0 55-16 95-18 41-3 58 18 101 15 54-4 57-41 113-35 27 3 45 14 89 3"
          fill="none"
          stroke={palette.mapRiver}
          strokeWidth={20}
        />
        <Path
          d="M44 313c31-13 36-33 50-45 18-16 42-5 56-20 12-12 6-41 27-52 19-10 34 2 55-14 20-15 30-48 50-61 18-13 42-8 75-36"
          fill="none"
          stroke={palette.mapCasing}
          strokeWidth={9}
          strokeLinecap="round"
        />
        <Path
          d="M44 313c31-13 36-33 50-45 18-16 42-5 56-20 12-12 6-41 27-52 19-10 34 2 55-14"
          fill="none"
          stroke={palette.accent}
          strokeWidth={4}
          strokeLinecap="round"
        />
        <Path d="M48 298 73 272" stroke="#FFFFFF" strokeWidth={2} strokeDasharray="3 5" />
        <Circle cx={44} cy={313} r={9} fill="#FFFFFF" stroke={palette.accent} strokeWidth={4} />
        <Circle cx={232} cy={182} r={7} fill={palette.accent} stroke="#FFFFFF" strokeWidth={3} />
        <Path d="M30 91h53M243 80h90M117 236h62M245 270h86M12 199h40" stroke="#DED8E5" strokeWidth={1.2} />
        <Circle cx={323} cy={60} r={14} fill="#FFFFFF" opacity={0.78} />
        <Path d="M323 51v18m-9-9h18" stroke="#705D73" strokeWidth={1.6} />
      </Svg>

      <Text maxFontSizeMultiplier={1.12} pointerEvents="none" style={[styles.streetLabel, { left: '6%', top: '41%' }]}>C-SCHEME</Text>
      <Text maxFontSizeMultiplier={1.12} pointerEvents="none" style={[styles.streetLabel, { left: '66%', top: '48%' }]}>MI ROAD</Text>
      <Text maxFontSizeMultiplier={1.12} pointerEvents="none" style={[styles.streetLabel, { left: '24%', top: '57%' }]}>AJMERI GATE</Text>
      <Text maxFontSizeMultiplier={1.12} pointerEvents="none" style={[styles.streetLabel, { left: '68%', top: '86%' }]}>OLD CITY</Text>

      <View style={[styles.mapPinWrap, { left: pinCoords.left, top: pinCoords.top }]}>
        <View style={[styles.mapPinCircle, { borderColor: palette.accent }]}>
          <TravelGlyph name="home" tint={palette.accent} size={17} />
        </View>
      </View>

      <View style={[styles.mapLandmarkTag, { left: pinCoords.labelLeft, top: pinCoords.labelTop }]}>
        <Text maxFontSizeMultiplier={1.2} style={styles.mapLandmarkText}>{activeStopLabel}</Text>
      </View>
    </>
  );

  return (
    <View style={[styles.dayMap, { height }]}>
      <TravelMapCanvas
        palette={palette}
        height={height}
        origin={originCoord}
        destination={destinationCoord}
        userLocation={userLocation}
        markers={stopMarkers.map(item => ({ ...item, kind: 'stop' as const }))}
        routePoints={routePoints}
        interactive
        bottomPadding={Math.max(56, Math.min(260, bottomOffset + 16))}
        fallback={svgFallback}
      />

      <View style={styles.tripMetaRow}>
        <View style={styles.tripMetaPill}>
          <View style={[styles.tripDot, { backgroundColor: palette.accent }]} />
          <Text maxFontSizeMultiplier={1.1} style={styles.tripMetaText}>{dayPill}</Text>
        </View>
        {!showSvgOverlays ? (
          <View style={styles.tripMetaPill}>
            <Text maxFontSizeMultiplier={1.1} numberOfLines={1} style={styles.tripMetaNextText}>
              NEXT · {activeStopLabel}
            </Text>
          </View>
        ) : null}
      </View>

      <View pointerEvents="box-none" style={[styles.mapBottomRow, { bottom: bottomOffset }]}>
        {offlineBadgeLabel ? (
          <View style={[styles.mapCaptionPill, styles.offlineCaptionPill]}>
            <View style={styles.offlineDot} />
            <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={[styles.mapCaptionText, styles.offlineCaptionText]}>
              {offlineBadgeLabel}
            </Text>
          </View>
        ) : (
          <View />
        )}
        {onNeedHand ? (
          <Pressable
            onPress={onNeedHand}
            accessibilityRole="button"
            accessibilityLabel="Need a hand"
            style={({ pressed }) => [
              styles.needHandPill,
              {
                backgroundColor: palette.mist,
                borderColor: palette.dashBorder,
              },
              pressed && { opacity: 0.78 },
            ]}
          >
            <TravelGlyph name="shield" tint={palette.mistInk} size={14} />
            <Text maxFontSizeMultiplier={1.2} style={[styles.needHandText, { color: palette.mistInk }]}>
              Need a hand?
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
});

export const DisruptionRouteMap = memo(function DisruptionRouteMap({
  palette,
  originLabel,
  aheadLabel,
  routeBadge,
  userLocation,
  stopCoord,
  destinationCoord,
  routePoints,
}: {
  palette: TravelPalette;
  originLabel: string;
  aheadLabel: string;
  routeBadge: string;
  userLocation?: Coordinate | null;
  stopCoord?: Coordinate | null;
  destinationCoord?: Coordinate | null;
  routePoints?: Coordinate[] | null;
}) {
  const showSvgText = !hasTravelRealMaps || !stopCoord;

  const svgFallback = (
    <>
      <Svg width="100%" height={172} viewBox="0 0 350 150" preserveAspectRatio="xMidYMid slice">
        <Rect width={350} height={150} fill={palette.mapBg} />
        <Path
          d="M-20 27H370M-20 67H370M-20 111H370M41-20v190M96-20v190M159-20v190M224-20v190M289-20v190"
          stroke="#FFFFFF"
          strokeWidth={5}
        />
        <Path
          d="M3 123c45 2 51-33 88-37 39-3 52 26 87 14 28-10 37-47 70-47 30 0 48 25 96 5"
          fill="none"
          stroke={palette.mapCasing}
          strokeWidth={10}
          strokeLinecap="round"
        />
        <Path
          d="M3 123c45 2 51-33 88-37 39-3 52 26 87 14 28-10 37-47 70-47"
          fill="none"
          stroke={palette.accent}
          strokeWidth={4}
          strokeLinecap="round"
        />
        <Circle cx={3} cy={123} r={6} fill="#FFFFFF" stroke={palette.accent} strokeWidth={3} />
        <Circle cx={261} cy={46} r={11} fill={palette.accent} stroke="#FFFFFF" strokeWidth={3} />
        <Path d="M261 39v14m-5-7h10" stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" />
        <Circle cx={326} cy={58} r={9} fill="#16745D" stroke="#FFFFFF" strokeWidth={3} />
      </Svg>
      {showSvgText ? (
        <>
          <Text maxFontSizeMultiplier={1.12} pointerEvents="none" style={[styles.streetLabel, { left: 14, top: 14, color: color.muted }]}>
            {originLabel}
          </Text>
          <Text maxFontSizeMultiplier={1.12} pointerEvents="none" style={[styles.streetLabel, { right: 16, top: 72, color: color.muted }]}>
            {aheadLabel}
          </Text>
        </>
      ) : null}
    </>
  );

  return (
    <View style={styles.disruptionMapBox}>
      <TravelMapCanvas
        palette={palette}
        height={172}
        userLocation={userLocation}
        destination={destinationCoord}
        markers={stopCoord ? [{ id: 'fuel-option', coordinate: stopCoord, selected: true, kind: 'fuel' }] : []}
        routePoints={routePoints}
        bottomPadding={36}
        fallback={svgFallback}
      />
      <View style={[styles.alongBadge, { borderColor: color.line }]}>
        <Text maxFontSizeMultiplier={1.12} style={styles.alongBadgeText}>{routeBadge}</Text>
      </View>
    </View>
  );
});

const FALLBACK_POSITIONS: [number, number][] = [
  [245, 53],
  [286, 116],
  [89, 76],
  [116, 152],
  [192, 48],
  [68, 134],
];

export const NearbyPlacesMap = memo(function NearbyPlacesMap({
  palette,
  places,
  selectedId,
  onSelect,
  userLocation,
  routePoints,
}: {
  palette: TravelPalette;
  places: NearbyTravelPlace[];
  selectedId: string;
  onSelect: (id: string) => void;
  userLocation?: Coordinate | null;
  routePoints?: Coordinate[] | null;
}) {
  const markers = places.map((place, index) => {
    const pos = FALLBACK_POSITIONS[index % FALLBACK_POSITIONS.length];
    return {
      ...place,
      markerX: pos[0],
      markerY: pos[1],
    };
  });

  const svgFallback = (
    <Svg width="100%" height={225} viewBox="0 0 350 205" preserveAspectRatio="xMidYMid slice">
      <Rect width={350} height={205} fill={palette.mapBg} />
      <Path
        d="M-20 55h395M-20 109h395M-20 161h395M32-15v250M89-15v250M148-15v250M211-15v250M274-15v250M325-15v250"
        stroke="#FFFFFF"
        strokeWidth={6}
      />
      <Path
        d="M0 128c40-20 70-18 105-5s65 18 105 0 82-21 140-12v29c-55-10-89-8-132 10s-78 14-116 1S39 138 0 158z"
        fill={palette.mapBlock}
      />
      <Path
        d="M-8 179c43-12 59-25 87-41 33-18 60-18 89-40 25-19 41-35 65-40 38-9 69-2 125-33"
        fill="none"
        stroke={palette.mapCasing}
        strokeWidth={8}
        strokeLinecap="round"
      />
      <Path
        d="M-8 179c43-12 59-25 87-41 33-18 60-18 89-40 25-19 41-35 65-40"
        fill="none"
        stroke={palette.accent}
        strokeWidth={4}
        strokeLinecap="round"
      />

      {markers.map(place => {
        const active = place.id === selectedId;
        return (
          <Circle
            key={place.id}
            cx={place.markerX}
            cy={place.markerY}
            r={active ? 16 : 14}
            fill={active ? palette.accent : '#FFFDFA'}
            stroke={active ? '#FFFFFF' : color.line}
            strokeWidth={active ? 3 : 1.5}
            onPress={() => onSelect(place.id)}
          />
        );
      })}

      {markers.map(place => {
        const active = place.id === selectedId;
        if (active) {
          return (
            <Path
              key={`sel-${place.id}`}
              d={`M${place.markerX - 5} ${place.markerY + 3}l5-8 5 8-5-2z`}
              fill="#FFFFFF"
              onPress={() => onSelect(place.id)}
            />
          );
        }
        if (place.category === 'food') {
          return (
            <Path
              key={`ic-${place.id}`}
              d={`M${place.markerX - 5} ${place.markerY - 5}v10m5-10v10m4-10v10m-9-6h5`}
              stroke={palette.mistInk}
              strokeWidth={1.6}
              strokeLinecap="round"
              onPress={() => onSelect(place.id)}
            />
          );
        }
        return (
          <Path
            key={`ic-${place.id}`}
            d={`M${place.markerX - 5} ${place.markerY + 6}V${place.markerY - 6}h7v12`}
            stroke={palette.mistInk}
            strokeWidth={1.6}
            strokeLinecap="round"
            fill="none"
            onPress={() => onSelect(place.id)}
          />
        );
      })}

      <Circle cx={150} cy={110} r={15} fill={palette.accent} opacity={0.14} />
      <Circle cx={150} cy={110} r={6} fill={palette.accent} stroke="#FFFFFF" strokeWidth={3} />
    </Svg>
  );

  return (
    <View style={styles.nearMapBox}>
      <TravelMapCanvas
        palette={palette}
        height={225}
        userLocation={userLocation}
        routePoints={routePoints}
        interactive
        markers={places.map(place => ({
          id: place.id,
          coordinate: [place.longitude, place.latitude],
          selected: place.id === selectedId,
          kind:
            place.category === 'police' || place.category === 'public_place'
              ? 'stop'
              : place.category === 'hospital'
                ? 'medical'
                : place.category,
        }))}
        onMarkerPress={onSelect}
        bottomPadding={40}
        fallback={svgFallback}
      />

      <View style={styles.mapKeyPill}>
        <View style={[styles.mapKeyDot, { backgroundColor: palette.accent }]} />
        <Text maxFontSizeMultiplier={1.12} style={styles.mapKeyText}>Your location</Text>
      </View>
    </View>
  );
});

export const OfflineKitHero = memo(function OfflineKitHero({
  palette,
  packTitle,
  savedDetail,
}: {
  palette: TravelPalette;
  packTitle: string;
  savedDetail: string;
}) {
  return (
    <View style={[styles.kitHero, { backgroundColor: palette.heroBg, borderColor: palette.heroBorder }]}>
      <View style={styles.kitSvgWrap}>
        <Svg width={175} height={150} viewBox="0 0 180 150">
          <Path
            d="M-8 97c29-24 49-25 72-50 24-26 49-24 70-45M-8 112c29-24 55-27 81-55 22-23 48-25 73-52M-8 129c36-26 63-29 89-58 26-27 48-26 76-58M-8 146c41-27 68-33 97-63 24-25 53-29 83-61M-8 162c46-30 75-35 105-66 24-26 52-31 89-67"
            fill="none"
            stroke={palette.mapCasing}
            strokeWidth={2}
          />
          <Path
            d="M53 117c22-8 29-26 50-39s33-14 56-42"
            fill="none"
            stroke={palette.accent}
            strokeWidth={4}
            strokeLinecap="round"
          />
          <Circle cx={53} cy={117} r={6} fill="#FFFFFF" stroke={palette.accent} strokeWidth={3} />
          <Circle cx={159} cy={36} r={9} fill={palette.accent} stroke="#FFFFFF" strokeWidth={3} />
        </Svg>
      </View>
      <Text maxFontSizeMultiplier={1.12} style={styles.kitEyebrow}>DOWNLOADED</Text>
      <Text maxFontSizeMultiplier={1.1} style={styles.kitTitle}>{packTitle}</Text>
      <Text maxFontSizeMultiplier={1.1} style={styles.kitMeta}>{savedDetail}</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: s(22),
    minHeight: s(64),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: color.paper,
  },
  brandGroup: { flexDirection: 'row', alignItems: 'center', gap: s(4) },
  backBtn: {
    width: s(40),
    height: s(44),
    borderRadius: s(20),
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: s(-10),
  },
  brand: {
    fontFamily: 'PlayfairDisplay_800ExtraBold',
    fontSize: sf(38),
    lineHeight: sf(46),
    color: color.ink,
    letterSpacing: -2,
  },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: s(8) },
  modeLabelTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
    paddingVertical: s(4),
  },
  modeText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(16),
    lineHeight: sf(20),
    color: '#5E536E',
    letterSpacing: 0.1,
  },
  sosBtn: {
    minWidth: s(84),
    height: s(44),
    paddingHorizontal: s(18),
    borderRadius: s(22),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#B52E1C',
    boxShadow: '0 8px 17px rgba(181, 46, 28, 0.28)',
  },
  sosPressed: { backgroundColor: '#972717' },
  sosLabel: {
    fontFamily: 'DMSans_700Bold',
    color: color.white,
    fontSize: sf(16),
    lineHeight: sf(22),
    letterSpacing: 1.5,
  },
  primaryBtn: {
    minHeight: s(54),
    borderRadius: s(14),
    paddingHorizontal: s(18),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
  },
  streetLabel: {
    position: 'absolute',
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(9),
    color: '#8A7D8C',
    letterSpacing: 0.4,
  },
  primaryBtnLabel: {
    color: color.white,
    fontSize: sf(16),
  },
  miniMapBox: {
    height: s(128),
    borderRadius: s(14),
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#EFEAF6',
    position: 'relative',
  },
  mapCornerLabel: {
    position: 'absolute',
    backgroundColor: 'rgba(255, 250, 248, 0.94)',
    paddingHorizontal: s(8),
    paddingVertical: s(3),
    borderRadius: s(8),
  },
  mapCornerText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10),
    color: color.muted,
    letterSpacing: 0.3,
  },
  dayMap: {
    height: s(306),
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: '#F0EDF5',
  },
  tripMetaRow: {
    position: 'absolute',
    top: 14,
    left: 14,
    right: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: s(8),
  },
  tripMetaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(11),
    paddingVertical: s(6),
    borderRadius: 999,
    backgroundColor: 'rgba(255, 252, 250, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(231, 220, 232, 0.9)',
  },
  tripDot: {
    width: s(7),
    height: s(7),
    borderRadius: s(4),
  },
  tripMetaText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
    color: color.ink,
  },
  tripMetaNextText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    letterSpacing: 0.4,
    color: color.ink,
    maxWidth: s(185),
  },
  mapPinWrap: {
    position: 'absolute',
    width: s(44),
    height: s(44),
    borderRadius: s(22),
    backgroundColor: 'rgba(255, 252, 250, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapPinCircle: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    backgroundColor: '#FFFCFA',
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapLandmarkTag: {
    position: 'absolute',
    backgroundColor: 'rgba(255, 252, 250, 0.94)',
    paddingHorizontal: s(9),
    paddingVertical: s(4),
    borderRadius: s(8),
  },
  mapLandmarkText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    color: color.ink,
    letterSpacing: 0.4,
  },
  mapBottomRow: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(10),
  },
  mapCaptionPill: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(10),
    paddingVertical: s(5),
    borderRadius: 999,
    backgroundColor: 'rgba(255, 252, 250, 0.92)',
  },
  offlineCaptionPill: {
    backgroundColor: '#FEF4E2',
    borderWidth: 1,
    borderColor: '#EBD1A0',
  },
  offlineDot: {
    width: s(6),
    height: s(6),
    borderRadius: s(3),
    backgroundColor: '#A96B11',
  },
  mapCaptionText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    color: color.muted,
  },
  offlineCaptionText: {
    color: '#7A4C09',
  },
  needHandPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(13),
    paddingVertical: s(8),
    borderRadius: 999,
    backgroundColor: 'rgba(255, 252, 250, 0.97)',
    borderWidth: 1,
    borderColor: color.line,
    boxShadow: '0 6px 16px rgba(48, 19, 51, 0.10)',
  },
  needHandText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12.5),
    color: color.ink,
  },
  disruptionMapBox: {
    height: s(172),
    borderRadius: s(18),
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#EFEAF6',
    position: 'relative',
  },
  alongBadge: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    paddingHorizontal: s(10),
    paddingVertical: s(5),
    borderRadius: 999,
    backgroundColor: 'rgba(255, 252, 250, 0.94)',
    borderWidth: 1,
  },
  alongBadgeText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10),
    color: color.ink,
    letterSpacing: 0.5,
  },
  nearMapBox: {
    height: s(225),
    borderRadius: s(20),
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#EFEAF6',
    position: 'relative',
  },
  mapKeyPill: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(10),
    paddingVertical: s(5),
    borderRadius: 999,
    backgroundColor: 'rgba(255, 252, 250, 0.94)',
  },
  mapKeyDot: {
    width: s(7),
    height: s(7),
    borderRadius: s(4),
  },
  mapKeyText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    color: color.ink,
  },
  kitHero: {
    borderRadius: s(20),
    borderWidth: 1,
    paddingHorizontal: s(20),
    paddingVertical: s(24),
    minHeight: s(178),
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  kitSvgWrap: {
    position: 'absolute',
    right: -12,
    top: 0,
    bottom: 0,
    width: s(175),
    justifyContent: 'center',
  },
  kitEyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    color: color.muted,
    letterSpacing: 0.8,
  },
  kitTitle: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(23),
    lineHeight: sf(27),
    letterSpacing: -0.7,
    color: color.ink,
    marginTop: s(6),
  },
  kitMeta: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12.5),
    color: color.muted,
    marginTop: s(6),
  },
});
