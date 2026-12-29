import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';

import { CHRISTMAS_PALETTE } from '../seasonal-theme';

function useIsScreenFocused() {
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return focused;
}

type FlakeSpec = {
  id: number;
  leftPct: number;
  size: number;
  speed: number;
  phase: number;
  drift: number;
  swayFreq: number;
  opacity: number;
};

// Quiet, lightweight snowfall: pure circular GPU-composited dots driven by ONE shared clock.
const FLAKES: FlakeSpec[] = [
  { id: 1, leftPct: 6, size: 6.0, speed: 2, phase: 0.08, drift: 10, swayFreq: 2, opacity: 0.88 },
  { id: 2, leftPct: 14, size: 3.4, speed: 1, phase: 0.42, drift: -7, swayFreq: 2, opacity: 0.56 },
  { id: 3, leftPct: 23, size: 5.2, speed: 2, phase: 0.68, drift: 9, swayFreq: 2, opacity: 0.82 },
  { id: 4, leftPct: 31, size: 3.6, speed: 1, phase: 0.21, drift: -8, swayFreq: 2, opacity: 0.58 },
  { id: 5, leftPct: 40, size: 6.6, speed: 2, phase: 0.84, drift: 11, swayFreq: 2, opacity: 0.92 },
  { id: 6, leftPct: 49, size: 4.0, speed: 1, phase: 0.53, drift: -8, swayFreq: 2, opacity: 0.66 },
  { id: 7, leftPct: 58, size: 5.8, speed: 2, phase: 0.26, drift: 10, swayFreq: 2, opacity: 0.86 },
  { id: 8, leftPct: 67, size: 3.4, speed: 1, phase: 0.74, drift: -7, swayFreq: 2, opacity: 0.54 },
  { id: 9, leftPct: 76, size: 6.2, speed: 2, phase: 0.04, drift: 11, swayFreq: 2, opacity: 0.9 },
  { id: 10, leftPct: 84, size: 3.8, speed: 1, phase: 0.38, drift: -9, swayFreq: 2, opacity: 0.62 },
  { id: 11, leftPct: 92, size: 5.4, speed: 2, phase: 0.59, drift: -8, swayFreq: 2, opacity: 0.84 },
  { id: 12, leftPct: 19, size: 4.2, speed: 1, phase: 0.91, drift: 8, swayFreq: 2, opacity: 0.68 },
  { id: 13, leftPct: 62, size: 4.4, speed: 1, phase: 0.14, drift: -8, swayFreq: 2, opacity: 0.7 },
  { id: 14, leftPct: 44, size: 5.0, speed: 2, phase: 0.47, drift: 9, swayFreq: 2, opacity: 0.78 },
];

const MASTER_SNOW_MS = 17000;

function SnowFlake({
  spec,
  clock,
  height,
}: {
  spec: FlakeSpec;
  clock: SharedValue<number>;
  height: number;
}) {
  const animStyle = useAnimatedStyle(() => {
    const raw = (clock.get() * spec.speed + spec.phase) % 1;
    const fadeEdge = raw < 0.06 ? raw / 0.06 : raw > 0.88 ? (1 - raw) / 0.12 : 1;
    const x = Math.sin((raw * spec.swayFreq + spec.phase) * Math.PI * 2) * spec.drift;
    return {
      opacity: spec.opacity * fadeEdge,
      transform: [
        { translateY: -12 + raw * (height + 24) },
        { translateX: x },
      ],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          left: `${spec.leftPct}%`,
          top: 0,
          width: spec.size,
          height: spec.size,
          borderRadius: spec.size / 2,
          backgroundColor: '#FFFFFF',
        },
        animStyle,
      ]}
    />
  );
}

export const FestiveSnow = memo(function FestiveSnow({
  dense = false,
  style,
}: {
  dense?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const focused = useIsScreenFocused();
  const [height, setHeight] = useState(400);
  const clock = useSharedValue(0);

  useEffect(() => {
    if (!focused) {
      cancelAnimation(clock);
      return;
    }
    clock.set(
      withRepeat(
        withTiming(1, {
          duration: MASTER_SNOW_MS,
          easing: Easing.linear,
          reduceMotion: ReduceMotion.System,
        }),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(clock);
  }, [clock, focused]);

  const flakes = dense ? FLAKES : FLAKES.slice(0, 9);

  return (
    <View
      pointerEvents="none"
      accessible={false}
      onLayout={e => {
        const h = e.nativeEvent.layout.height;
        if (h > 40 && Math.abs(h - height) > 12) setHeight(h);
      }}
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }, style]}
    >
      {flakes.map(spec => (
        <SnowFlake key={spec.id} spec={spec} clock={clock} height={height} />
      ))}
    </View>
  );
});

// Balanced, warm festive top garland: smooth organic evergreen swag, two clean holly-and-berry bows
// at the anchor peaks, and softly glowing warm champagne-gold fairy lights on ONE shared clock.
type GarlandLight = {
  xPct: number;
  y: number;
  phase: number;
  size: number;
};

const GARLAND_LIGHTS: GarlandLight[] = [
  { xPct: 7, y: 12, phase: 0.0, size: 5.2 },
  { xPct: 19, y: 16, phase: 0.32, size: 4.8 },
  { xPct: 37, y: 14, phase: 0.64, size: 4.8 },
  { xPct: 50, y: 18, phase: 0.16, size: 5.6 },
  { xPct: 63, y: 14, phase: 0.48, size: 4.8 },
  { xPct: 81, y: 16, phase: 0.8, size: 4.8 },
  { xPct: 93, y: 12, phase: 0.22, size: 5.2 },
];

function GarlandLightDot({ spec, pulse }: { spec: GarlandLight; pulse: SharedValue<number> }) {
  const animStyle = useAnimatedStyle(() => {
    const wave = 0.5 + 0.5 * Math.sin((pulse.get() + spec.phase) * Math.PI * 2);
    return { opacity: 0.66 + 0.34 * wave };
  });
  const halo = spec.size * 3.1;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          left: `${spec.xPct}%`,
          top: spec.y,
          width: halo,
          height: halo,
          marginLeft: -halo / 2,
          marginTop: -halo / 2,
          alignItems: 'center',
          justifyContent: 'center',
        },
        animStyle,
      ]}
    >
      <View
        style={{
          position: 'absolute',
          width: halo,
          height: halo,
          borderRadius: halo / 2,
          backgroundColor: 'rgba(244, 204, 110, 0.38)',
        }}
      />
      <View
        style={{
          width: spec.size,
          height: spec.size + 1.4,
          borderRadius: spec.size / 2,
          backgroundColor: '#FFF1C6',
          borderWidth: 0.6,
          borderColor: 'rgba(220, 178, 86, 0.85)',
        }}
      />
    </Animated.View>
  );
}

function HollyBow({ x, y }: { x: number; y: number }) {
  return (
    <G transform={`translate(${x}, ${y})`}>
      {/* Soft rounded evergreen holly leaves */}
      <Path d="M0 0 C-7 -6, -14 -4, -15 2 C-10 4, -4 3, 0 0 Z" fill="#1F563F" />
      <Path d="M0 0 C7 -6, 14 -4, 15 2 C10 4, 4 3, 0 0 Z" fill="#2E7155" />
      <Path d="M0 0 C-4 5, -8 8, -10 10 C-5 9, -2 5, 0 0 Z" fill="#256248" />
      <Path d="M0 0 C4 5, 8 8, 10 10 C5 9, 2 5, 0 0 Z" fill="#1F563F" />
      {/* Tiny crimson berry cluster */}
      <Circle cx={0} cy={0.5} r={2.3} fill={CHRISTMAS_PALETTE.berry} />
      <Circle cx={-2.8} cy={2.1} r={1.7} fill="#CE4754" />
      <Circle cx={2.8} cy={2.1} r={1.7} fill={CHRISTMAS_PALETTE.berry} />
    </G>
  );
}

export const FestiveGarland = memo(function FestiveGarland() {
  const focused = useIsScreenFocused();
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (!focused) {
      cancelAnimation(pulse);
      return;
    }
    pulse.set(
      withRepeat(
        withTiming(1, {
          duration: 3800,
          easing: Easing.linear,
          reduceMotion: ReduceMotion.System,
        }),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(pulse);
  }, [focused, pulse]);

  return (
    <View pointerEvents="none" accessible={false} style={garlandStyles.wrap}>
      <Svg width="100%" height={26} viewBox="0 0 400 26" preserveAspectRatio="none" aria-hidden>
        {/* Soft continuous warm-pine 3-swag cord */}
        <Path
          d="M-2 5 Q54 20 112 7 Q200 24 288 7 Q346 20 402 5"
          fill="none"
          stroke="#274E3E"
          strokeOpacity={0.62}
          strokeWidth={1.6}
          strokeLinecap="round"
        />
        {/* Delicate gold thread tucked right under the cord */}
        <Path
          d="M-2 6 Q54 21 112 8 Q200 25 288 8 Q346 21 402 6"
          fill="none"
          stroke={CHRISTMAS_PALETTE.gold}
          strokeOpacity={0.48}
          strokeWidth={0.9}
          strokeLinecap="round"
        />
        {/* Two symmetrical holly-and-berry bows at the swag anchor peaks */}
        <HollyBow x={112} y={7.5} />
        <HollyBow x={288} y={7.5} />
        {/* Tiny matte gold bauble dots nestled along the side swags */}
        <Circle cx={52} cy={13.5} r={2.2} fill={CHRISTMAS_PALETTE.gold} />
        <Circle cx={348} cy={13.5} r={2.2} fill={CHRISTMAS_PALETTE.gold} />
      </Svg>
      {GARLAND_LIGHTS.map((spec, idx) => (
        <GarlandLightDot key={idx} spec={spec} pulse={pulse} />
      ))}
    </View>
  );
});

// Warm, crafted interior botanical corner trim for the primary Burgundy `Start journey →` button.
// Clean rounded holly leaves & matte gold/crimson baubles tucked neatly into each upper corner.
export const FestiveButtonTrim = memo(function FestiveButtonTrim() {
  return (
    <View pointerEvents="none" accessible={false} style={garlandStyles.buttonTrim}>
      <Svg width="100%" height={30} viewBox="0 0 340 30" preserveAspectRatio="none" aria-hidden>
        {/* Subtle top warm satin highlight */}
        <Path d="M0 0 H340 V4 Q170 8 0 4 Z" fill="rgba(255, 224, 158, 0.14)" />
        {/* Left corner rounded holly cluster + warm gold & crimson baubles */}
        <G>
          <Path d="M-2 -1 C12 2, 24 8, 28 18 C16 17, 4 12, -2 -1 Z" fill="#1D503A" />
          <Path d="M8 -2 C24 -1, 38 4, 46 13 C33 14, 19 9, 8 -2 Z" fill="#2B6B4F" />
          <Path d="M-1 6 C8 12, 14 19, 16 26 C6 24, 0 18, -1 6 Z" fill="#255D45" />
          <Circle cx={18} cy={11} r={4.0} fill={CHRISTMAS_PALETTE.gold} />
          <Circle cx={16.6} cy={9.6} r={1.2} fill="#FFF7DC" />
          <Circle cx={34} cy={8.5} r={3.1} fill={CHRISTMAS_PALETTE.berry} />
          <Circle cx={33} cy={7.5} r={0.9} fill="#EE9AA3" />
          <Circle cx={26} cy={15.5} r={2.2} fill="#FFF1C6" opacity={0.9} />
        </G>
        {/* Right corner mirrored holly cluster + warm gold & crimson baubles */}
        <G>
          <Path d="M342 -1 C328 2, 316 8, 312 18 C324 17, 336 12, 342 -1 Z" fill="#1D503A" />
          <Path d="M332 -2 C316 -1, 302 4, 294 13 C307 14, 321 9, 332 -2 Z" fill="#2B6B4F" />
          <Path d="M341 6 C332 12, 326 19, 324 26 C334 24, 340 18, 341 6 Z" fill="#255D45" />
          <Circle cx={322} cy={11} r={4.0} fill={CHRISTMAS_PALETTE.gold} />
          <Circle cx={320.6} cy={9.6} r={1.2} fill="#FFF7DC" />
          <Circle cx={306} cy={8.5} r={3.1} fill={CHRISTMAS_PALETTE.berry} />
          <Circle cx={305} cy={7.5} r={0.9} fill="#EE9AA3" />
          <Circle cx={314} cy={15.5} r={2.2} fill="#FFF1C6" opacity={0.9} />
        </G>
      </Svg>
    </View>
  );
});

const garlandStyles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 26,
    zIndex: 0,
  },
  buttonTrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 30,
    zIndex: 0,
  },
});

// Halo's signature seasonal touch: a tiny tilted Santa hat on the map avatar pin.
export const FestiveSantaHat = memo(function FestiveSantaHat({
  size = 24,
  style,
}: {
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View pointerEvents="none" accessible={false} style={[{ width: size, height: size * 0.78 }, style]}>
      <Svg width={size} height={size * 0.78} viewBox="0 0 28 22" aria-hidden>
        <Path
          d="M4 16 C6 6, 15 2, 24 7 C20 10, 21 13, 21 16 Z"
          fill={CHRISTMAS_PALETTE.berry}
          stroke="#FFFFFF"
          strokeWidth={1.1}
          strokeLinejoin="round"
        />
        <Path
          d="M2.5 15.5 C7 14, 17 14, 22.5 15.5 C23.5 16, 23.5 19, 21.5 19.5 C16 18.8, 8 18.8, 3.5 19.5 C1.5 19, 1.5 16, 2.5 15.5 Z"
          fill="#FFFFFF"
          stroke="#D7D1DE"
          strokeWidth={0.8}
        />
        <Circle cx="24.5" cy="8" r="2.7" fill="#FFFFFF" stroke="#D7D1DE" strokeWidth={0.8} />
      </Svg>
    </View>
  );
});

// Minimal reindeer & sleigh marker for active journeys (Halo's playful seasonal tracker, like Uber's sleigh).
export const FestiveSleigh = memo(function FestiveSleigh({
  size = 44,
  accent = CHRISTMAS_PALETTE.accent,
  style,
}: {
  size?: number;
  accent?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const height = Math.round(size * 0.56);
  return (
    <View pointerEvents="none" accessible={false} style={[{ width: size, height, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Svg width={size} height={height} viewBox="0 0 56 31" aria-hidden>
        {/* Crisp white outer glow so the silhouette reads cleanly on any map street */}
        <Path
          d="M6 25 H26 M20 20 L35 16"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth={5.2}
          strokeLinecap="round"
        />
        {/* Reindeer body & antlers (right-facing) */}
        <Path
          d="M35 18 C37 14, 42 13.5, 45 15 L47 10.5 C47.6 9.5, 49.4 9.6, 50.2 10.8 L51.4 12.2 C51.8 12.8, 51.3 13.6, 50.5 13.6 L48 13.5 L46.2 17.5 L48.2 24.5 M44 17.5 L44.4 24.5 M38.2 17.5 L36.6 24.5 M36.2 17.5 L34.2 23.5"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth={4.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d="M46.8 10.2 L45.5 6.4 M46.1 8.1 L44.1 7.6 M47.5 10.0 L48.8 6.2"
          fill="none"
          stroke={accent}
          strokeWidth={1.35}
          strokeLinecap="round"
        />
        {/* Gold harness */}
        <Path
          d="M21 19.5 Q29 18.8 36.2 16.4"
          fill="none"
          stroke={CHRISTMAS_PALETTE.gold}
          strokeWidth={1.7}
          strokeLinecap="round"
        />
        {/* Sleigh gold runner */}
        <Path
          d="M4.5 22.8 C4.5 25.2, 6.2 26, 9 26 H25 C27.2 26, 28.5 24.8, 29.2 22.5"
          fill="none"
          stroke={CHRISTMAS_PALETTE.gold}
          strokeWidth={2.3}
          strokeLinecap="round"
        />
        <Path d="M10.5 21.5 V25.8 M21.5 21.5 V25.8" stroke={CHRISTMAS_PALETTE.gold} strokeWidth={1.5} strokeLinecap="round" />
        {/* Sleigh body */}
        <Path
          d="M5 13.5 C7.5 13.5, 9 15.5, 9.5 17.5 H19.5 C21.5 17.5, 22.8 15.5, 23.8 13.8 C24.6 15.8, 24.6 21.5, 21.5 22 H9.5 C6.5 22, 4.5 19.5, 4.5 15.5 C4.5 14.2, 4.8 13.5, 5 13.5 Z"
          fill={accent}
          stroke="#FFFFFF"
          strokeWidth={1.3}
          strokeLinejoin="round"
        />
        {/* Tiny berry gift/cap accent */}
        <Circle cx="13.5" cy="14.6" r="2.8" fill={CHRISTMAS_PALETTE.berry} stroke="#FFFFFF" strokeWidth={0.9} />
        {/* Reindeer silhouette */}
        <Path
          d="M35.5 17.2 C37.2 14.5, 41.8 13.8, 44.5 15.2 L46.6 10.7 C47.3 9.7, 49.0 9.8, 49.8 11.0 L51.0 12.4 L48.2 13.2 L46.0 17.2 L48.0 24.2 M43.8 17.4 L44.3 24.2 M38.2 17.4 L36.5 24.2 M36.2 17.4 L34.2 23.4"
          fill="none"
          stroke={accent}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d="M36 16.4 C38 14.2, 42.5 13.8, 45.2 15.4 L44.6 18.2 C41.8 18.8, 38.2 18.8, 36 17.8 Z"
          fill={accent}
        />
        {/* Tiny festive glowing nose */}
        <Circle cx="51.4" cy="12.6" r="1.45" fill={CHRISTMAS_PALETTE.berry} />
      </Svg>
    </View>
  );
});

// Quiet champagne-gold sparkle reserved for the Home safe. arrival moment.
export const FestiveStarSparkle = memo(function FestiveStarSparkle({
  size = 14,
  delay = 0,
  color = CHRISTMAS_PALETTE.gold,
  style,
}: {
  size?: number;
  delay?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const focused = useIsScreenFocused();
  const opacity = useSharedValue(0.4);

  useEffect(() => {
    if (!focused) {
      cancelAnimation(opacity);
      return;
    }
    const timer = setTimeout(() => {
      opacity.set(
        withRepeat(
          withSequence(
            withTiming(0.95, { duration: 1850, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }),
            withTiming(0.3, { duration: 1850, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }),
          ),
          -1,
          false,
        ),
      );
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelAnimation(opacity);
    };
  }, [delay, focused, opacity]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ scale: 0.88 + 0.16 * opacity.get() }],
  }));

  return (
    <Animated.View pointerEvents="none" style={[animStyle, style]}>
      <Svg width={size} height={size} viewBox="0 0 16 16" aria-hidden>
        <Path d="M8 0 L9.8 6.2 L16 8 L9.8 9.8 L8 16 L6.2 9.8 L0 8 L6.2 6.2 Z" fill={color} />
      </Svg>
    </Animated.View>
  );
});

export const FESTIVE_TEXT_RE =
  /merry\s*christmas|happy\s*holidays|happy\s*christmas|xmas|christmas|winter\s*eve|🎄|❄|🎅|☃|🎁/i;

export function isFestiveMessageText(text?: string | null): boolean {
  return Boolean(text && FESTIVE_TEXT_RE.test(text));
}

export function isFestivePostcard(
  postcard: { moment?: string | null; note?: string | null } | null | undefined,
  sentAt: string | undefined,
  christmasThemeOn: boolean,
): boolean {
  if (!postcard) return false;
  if (isFestiveMessageText(postcard.moment) || isFestiveMessageText(postcard.note)) return true;
  if (!christmasThemeOn) return false;
  if (!sentAt) return true;
  const d = new Date(sentAt);
  if (Number.isNaN(d.getTime())) return true;
  const month = d.getMonth();
  const day = d.getDate();
  return (month === 11 && day >= 18) || (month === 0 && day <= 2);
}

// Delicate gold-ink letterpress postmark for December postcards ("DEC '26" + snowflake + cancel waves).
export const WinterPostcardStamp = memo(function WinterPostcardStamp({
  size = 58,
  ink = '#C49A3E',
  label = "DEC '26",
  style,
}: {
  size?: number;
  ink?: string;
  label?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const width = Math.round(size * 1.48);
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={[{ width, height: size, opacity: 0.92, transform: [{ rotate: '-9deg' }] }, style]}
    >
      <Svg width={width} height={size} viewBox="0 0 96 64" aria-hidden>
        <Path
          d="M52 17 Q60 12 68 17 T84 17 T94 16 M55 27 Q63 22 71 27 T87 27 T94 26 M55 37 Q63 32 71 37 T87 37 T94 36 M52 47 Q60 42 68 47 T84 47 T94 46"
          fill="none"
          stroke={ink}
          strokeOpacity={0.45}
          strokeWidth={1.15}
          strokeLinecap="round"
        />
        <Circle cx={30} cy={32} r={27} fill="none" stroke={ink} strokeWidth={1.4} strokeOpacity={0.86} />
        <Circle cx={30} cy={32} r={23} fill="none" stroke={ink} strokeWidth={0.85} strokeOpacity={0.62} />
        <G stroke={ink} strokeWidth={1.35} strokeLinecap="round">
          <Path d="M30 22 V34 M24.8 25 L35.2 31 M35.2 25 L24.8 31" />
          <Path d="M28.2 23.6 L30 25 L31.8 23.6 M28.2 32.4 L30 31 L31.8 32.4" strokeWidth={0.95} />
        </G>
        <SvgText
          x={30}
          y={17.5}
          textAnchor="middle"
          fontSize={6.5}
          fontWeight="700"
          letterSpacing={1.4}
          fill={ink}
        >
          HALO
        </SvgText>
        <SvgText
          x={30}
          y={45.5}
          textAnchor="middle"
          fontSize={8.2}
          fontWeight="700"
          letterSpacing={0.6}
          fill={ink}
        >
          {label}
        </SvgText>
      </Svg>
    </View>
  );
});

type BurstFlake = {
  id: number;
  leftPct: number;
  size: number;
  delay: number;
  drift: number;
  gold?: boolean;
};

const BURST_FLAKES: BurstFlake[] = [
  { id: 1, leftPct: 5, size: 6.5, delay: 0.0, drift: 14 },
  { id: 2, leftPct: 12, size: 4.5, delay: 0.08, drift: -10, gold: true },
  { id: 3, leftPct: 19, size: 7.2, delay: 0.03, drift: 12 },
  { id: 4, leftPct: 26, size: 4.2, delay: 0.14, drift: -12 },
  { id: 5, leftPct: 33, size: 6.0, delay: 0.05, drift: 16, gold: true },
  { id: 6, leftPct: 40, size: 7.5, delay: 0.11, drift: -11 },
  { id: 7, leftPct: 47, size: 4.8, delay: 0.02, drift: 13 },
  { id: 8, leftPct: 54, size: 6.4, delay: 0.16, drift: -14 },
  { id: 9, leftPct: 61, size: 5.0, delay: 0.06, drift: 11, gold: true },
  { id: 10, leftPct: 68, size: 7.0, delay: 0.09, drift: -13 },
  { id: 11, leftPct: 75, size: 4.6, delay: 0.18, drift: 10 },
  { id: 12, leftPct: 82, size: 6.6, delay: 0.04, drift: -15 },
  { id: 13, leftPct: 89, size: 5.4, delay: 0.12, drift: 12, gold: true },
  { id: 14, leftPct: 95, size: 6.2, delay: 0.07, drift: -10 },
  { id: 15, leftPct: 16, size: 5.2, delay: 0.22, drift: 11 },
  { id: 16, leftPct: 37, size: 5.8, delay: 0.25, drift: -12 },
  { id: 17, leftPct: 58, size: 6.8, delay: 0.2, drift: 14 },
  { id: 18, leftPct: 79, size: 5.0, delay: 0.24, drift: -11, gold: true },
  { id: 19, leftPct: 29, size: 6.2, delay: 0.28, drift: 13 },
  { id: 20, leftPct: 71, size: 5.6, delay: 0.21, drift: -12 },
];

function BurstParticle({
  spec,
  progress,
  height,
}: {
  spec: BurstFlake;
  progress: SharedValue<number>;
  height: number;
}) {
  const animStyle = useAnimatedStyle(() => {
    const raw = (progress.get() - spec.delay) / (1 - spec.delay);
    if (raw <= 0 || raw >= 1) return { opacity: 0 };
    const fade = raw < 0.12 ? raw / 0.12 : raw > 0.72 ? (1 - raw) / 0.28 : 1;
    const x = Math.sin(raw * Math.PI * 2.5 + spec.id) * spec.drift;
    return {
      opacity: (spec.gold ? 0.92 : 0.9) * fade,
      transform: [
        { translateY: -18 + raw * (height * 0.85 + 24) },
        { translateX: x },
        { scale: 0.85 + 0.2 * fade },
      ],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          left: `${spec.leftPct}%`,
          top: 0,
          width: spec.size,
          height: spec.size,
          borderRadius: spec.size / 2,
          backgroundColor: spec.gold ? CHRISTMAS_PALETTE.gold : '#FFFFFF',
          borderWidth: spec.gold ? 0 : 0.8,
          borderColor: spec.gold ? 'transparent' : 'rgba(155, 148, 185, 0.45)',
        },
        animStyle,
      ]}
    />
  );
}

// One-shot Telegram-style snowfall burst for chat threads. Zero cost when idle.
export const FestiveSnowBurst = memo(function FestiveSnowBurst({ trigger }: { trigger: number }) {
  const [height, setHeight] = useState(520);
  const [finishedKey, setFinishedKey] = useState(0);
  const progress = useSharedValue(0);

  useEffect(() => {
    if (trigger <= 0) return;
    progress.set(0);
    progress.set(
      withTiming(1, {
        duration: 2800,
        easing: Easing.out(Easing.quad),
        reduceMotion: ReduceMotion.System,
      }),
    );
    const timer = setTimeout(() => setFinishedKey(trigger), 2950);
    return () => {
      clearTimeout(timer);
      cancelAnimation(progress);
    };
  }, [progress, trigger]);

  if (trigger <= 0 || finishedKey === trigger) return null;

  return (
    <View
      pointerEvents="none"
      accessible={false}
      onLayout={e => {
        const h = e.nativeEvent.layout.height;
        if (h > 80 && Math.abs(h - height) > 16) setHeight(h);
      }}
      style={[StyleSheet.absoluteFill, { overflow: 'hidden', zIndex: 20 }]}
    >
      {BURST_FLAKES.map(spec => (
        <BurstParticle key={`${trigger}-${spec.id}`} spec={spec} progress={progress} height={height} />
      ))}
    </View>
  );
});
