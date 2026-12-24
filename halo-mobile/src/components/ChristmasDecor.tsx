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
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';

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
  crystal?: boolean;
};

// Balanced calm snowfall: 12 flakes on Daybook/HomeSafe driven by ONE shared Reanimated clock.
const FLAKES: FlakeSpec[] = [
  { id: 1, leftPct: 7, size: 13, speed: 1, phase: 0.05, drift: 10, swayFreq: 2, opacity: 0.72, crystal: true },
  { id: 2, leftPct: 16, size: 5.2, speed: 2, phase: 0.36, drift: -8, swayFreq: 2, opacity: 0.65 },
  { id: 3, leftPct: 26, size: 11.5, speed: 1, phase: 0.68, drift: 11, swayFreq: 2, opacity: 0.66, crystal: true },
  { id: 4, leftPct: 36, size: 4.8, speed: 2, phase: 0.19, drift: -7, swayFreq: 2, opacity: 0.6 },
  { id: 5, leftPct: 46, size: 14, speed: 1, phase: 0.84, drift: 10, swayFreq: 2, opacity: 0.72, crystal: true },
  { id: 6, leftPct: 56, size: 5.4, speed: 2, phase: 0.49, drift: -8, swayFreq: 2, opacity: 0.64 },
  { id: 7, leftPct: 66, size: 12, speed: 1, phase: 0.24, drift: 9, swayFreq: 2, opacity: 0.68, crystal: true },
  { id: 8, leftPct: 75, size: 4.6, speed: 2, phase: 0.72, drift: -7, swayFreq: 2, opacity: 0.58 },
  { id: 9, leftPct: 84, size: 13.5, speed: 1, phase: 0.11, drift: 10, swayFreq: 2, opacity: 0.7, crystal: true },
  { id: 10, leftPct: 92, size: 5.0, speed: 2, phase: 0.55, drift: -8, swayFreq: 2, opacity: 0.62 },
  { id: 11, leftPct: 21, size: 4.6, speed: 1, phase: 0.91, drift: 8, swayFreq: 2, opacity: 0.56 },
  { id: 12, leftPct: 61, size: 5.0, speed: 1, phase: 0.41, drift: -8, swayFreq: 2, opacity: 0.6 },
];

const MASTER_SNOW_MS = 18000;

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
        { translateY: -16 + raw * (height + 32) },
        { translateX: x },
        ...(spec.crystal ? [{ rotate: `${raw * 120}deg` }] : []),
      ],
    };
  });

  if (spec.crystal) {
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
          },
          animStyle,
        ]}
      >
        <Svg width={spec.size} height={spec.size} viewBox="0 0 16 16" aria-hidden>
          <Path
            d="M8 1 V15 M1.9 4.5 L14.1 11.5 M14.1 4.5 L1.9 11.5 M6.4 2.7 L8 4.2 L9.6 2.7 M6.4 13.3 L8 11.8 L9.6 13.3 M2.8 6.4 L4.7 6.1 L4.3 4.1 M13.2 9.6 L11.3 9.9 L11.7 11.9 M11.7 4.1 L11.3 6.1 L13.2 6.4 M4.3 11.9 L4.7 9.9 L2.8 9.6"
            fill="none"
            stroke="#959FBE"
            strokeWidth={1.35}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M8 1 V15 M1.9 4.5 L14.1 11.5 M14.1 4.5 L1.9 11.5"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth={0.75}
            strokeLinecap="round"
          />
          <Circle cx="8" cy="8" r="1.45" fill="#FFFFFF" />
        </Svg>
      </Animated.View>
    );
  }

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
          backgroundColor: '#A9B2CE',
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

// Soft, refined shaded snow cushions & subtle drifts (no harsh grey outline).
export const FestiveSnowCap = memo(function FestiveSnowCap({
  variant = 'button',
  style,
}: {
  variant?: 'card' | 'button' | 'chip';
  style?: StyleProp<ViewStyle>;
}) {
  if (variant === 'card') {
    return (
      <View pointerEvents="none" accessible={false} style={[styles.snowCard, style]}>
        <Svg width="100%" height={18} viewBox="0 0 320 18" preserveAspectRatio="none" aria-hidden>
          <Defs>
            <LinearGradient id="snow-card-grad" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor="#FFFFFF" />
              <Stop offset="65%" stopColor="#F5F6FC" />
              <Stop offset="100%" stopColor="#DFE4F2" />
            </LinearGradient>
          </Defs>
          <Path
            d="M4 10 C22 2.5, 48 1.5, 76 5.5 C106 2, 134 5.5, 162 6.5 C192 4, 220 1.5, 250 4.5 C276 1.5, 300 3, 316 10 C304 14, 286 10, 266 12 C240 14, 212 10.5, 184 11.5 C154 12.5, 126 10, 98 12 C72 14, 48 10.5, 26 12.5 C15 13.5, 8 12.5, 4 10 Z"
            fill="url(#snow-card-grad)"
          />
        </Svg>
      </View>
    );
  }

  if (variant === 'chip') {
    return (
      <View pointerEvents="none" accessible={false} style={[styles.snowChip, style]}>
        <Svg width="100%" height={12} viewBox="0 0 140 12" preserveAspectRatio="none" aria-hidden>
          <Defs>
            <LinearGradient id="snow-chip-grad" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor="#FFFFFF" />
              <Stop offset="65%" stopColor="#F4F6FC" />
              <Stop offset="100%" stopColor="#D3DCEF" />
            </LinearGradient>
          </Defs>
          {/* Left shoulder pillow */}
          <Path
            d="M0 9 C2 2.5, 14 0.5, 28 2.5 C36 3.5, 42 5.5, 44 8 C38 10.5, 28 9.5, 18 10.5 C8 11.5, 2 11, 0 9 Z"
            fill="url(#snow-chip-grad)"
          />
          <Path
            d="M2 7.8 C5 2.5, 15 1, 28 2.6 C35 3.6, 40 5.4, 43 7.4"
            fill="none"
            stroke="#C2CBE0"
            strokeWidth={0.85}
          />
          {/* Right smaller corner puff */}
          <Path
            d="M104 7.5 C109 3, 120 1.2, 132 3.2 C136 4, 139 6, 140 8.5 C134 10.6, 124 9.5, 114 10 C108 10.2, 105 9, 104 7.5 Z"
            fill="url(#snow-chip-grad)"
          />
          <Path
            d="M105 7.2 C110 3.2, 120 1.6, 131 3.3 C135 4.2, 138 5.8, 139 7.8"
            fill="none"
            stroke="#C2CBE0"
            strokeWidth={0.85}
          />
        </Svg>
      </View>
    );
  }

  // Two plush snow mounds settled naturally on the rounded top-left & top-right button corners.
  return (
    <View pointerEvents="none" accessible={false} style={[styles.snowButton, style]}>
      <Svg width="100%" height={15} viewBox="0 0 320 15" preserveAspectRatio="none" aria-hidden>
        <Defs>
          <LinearGradient id="snow-btn-grad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor="#FFFFFF" />
            <Stop offset="62%" stopColor="#F5F7FC" />
            <Stop offset="100%" stopColor="#D2DAEE" />
          </LinearGradient>
        </Defs>
        {/* Left lush corner drift wrapping softly down onto the Burgundy radius */}
        <Path
          d="M-1 11.5 C1 3.5, 14 0.5, 32 1.8 C52 0.8, 70 3.8, 80 8 C84 10, 78 12, 70 11 C62 10.2, 54 12.2, 44 12.8 C30 13.6, 18 11.5, 9 13.8 C3 15, -1 14, -1 11.5 Z"
          fill="url(#snow-btn-grad)"
        />
        <Path
          d="M0 10.5 C2 3.8, 15 1, 32 2 C51 1, 69 3.8, 79 7.8"
          fill="none"
          stroke="#C2CBE0"
          strokeWidth={0.9}
        />
        {/* Right balanced corner drift */}
        <Path
          d="M250 8.2 C258 3.5, 274 1.2, 294 2.2 C308 1, 319 4, 321 11.5 C321 13.8, 316 14.6, 311 13 C304 10.8, 294 12.6, 282 12 C268 11.4, 256 12, 250 8.2 Z"
          fill="url(#snow-btn-grad)"
        />
        <Path
          d="M251 8 C259 3.8, 274 1.6, 294 2.4 C307 1.4, 318 4.2, 320 10.5"
          fill="none"
          stroke="#C2CBE0"
          strokeWidth={0.9}
        />
      </Svg>
    </View>
  );
});

// Delicate evergreen holly sprig + cranberry berries + tiny gold star for the halo. wordmark
export const FestiveHollyMark = memo(function FestiveHollyMark({
  size = 21,
  animated = true,
}: {
  size?: number;
  animated?: boolean;
}) {
  const focused = useIsScreenFocused();
  const twinkle = useSharedValue(0.82);

  useEffect(() => {
    if (!animated || !focused) {
      cancelAnimation(twinkle);
      return;
    }
    twinkle.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }),
          withTiming(0.55, { duration: 1800, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }),
        ),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(twinkle);
  }, [animated, focused, twinkle]);

  const starStyle = useAnimatedStyle(() => ({
    opacity: twinkle.get(),
  }));

  return (
    <View pointerEvents="none" style={{ width: size + 9, height: size, flexDirection: 'row', alignItems: 'center' }}>
      <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        <Path d="M12 13 C8 12, 3.5 8.5, 3.5 4.5 C7 4.5, 10 6.8, 12 11 Z" fill={CHRISTMAS_PALETTE.holly} />
        <Path d="M12 13 C16 12, 20.5 8.5, 20.5 4.5 C17 4.5, 14 6.8, 12 11 Z" fill={CHRISTMAS_PALETTE.hollyLight} />
        <Circle cx="12" cy="13.5" r="2.3" fill={CHRISTMAS_PALETTE.berry} />
        <Circle cx="9.4" cy="15.3" r="1.8" fill="#C64655" />
        <Circle cx="14.6" cy="15.3" r="1.8" fill={CHRISTMAS_PALETTE.berry} />
      </Svg>
      <Animated.View style={[{ marginLeft: -5, marginTop: -11 }, starStyle]}>
        <Svg width={10} height={10} viewBox="0 0 12 12" aria-hidden>
          <Path d="M6 0 L7.3 4.7 L12 6 L7.3 7.3 L6 12 L4.7 7.3 L0 6 L4.7 4.7 Z" fill={CHRISTMAS_PALETTE.gold} />
        </Svg>
      </Animated.View>
    </View>
  );
});

// Playful tiny Santa hat perched atop the user's avatar pin on the Daybook map.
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

// Ultra-subtle champagne gold star sparkle that twinkles quietly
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
            withTiming(0.96, { duration: 1800, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }),
            withTiming(0.28, { duration: 1800, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }),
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
    transform: [{ scale: 0.86 + 0.18 * opacity.get() }],
  }));

  return (
    <Animated.View pointerEvents="none" style={[animStyle, style]}>
      <Svg width={size} height={size} viewBox="0 0 16 16" aria-hidden>
        <Path d="M8 0 L9.8 6.2 L16 8 L9.8 9.8 L8 16 L6.2 9.8 L0 8 L6.2 6.2 Z" fill={color} />
      </Svg>
    </Animated.View>
  );
});

// Small static holly sprig for gently tying lower cards into the top festive chrome.
export const FestiveHollyCorner = memo(function FestiveHollyCorner({
  size = 18,
  style,
}: {
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View pointerEvents="none" accessible={false} style={[{ width: size, height: size }, style]}>
      <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        <Path d="M12 13 C8 12, 3.5 8.5, 3.5 4.5 C7 4.5, 10 6.8, 12 11 Z" fill={CHRISTMAS_PALETTE.holly} />
        <Path d="M12 13 C16 12, 20.5 8.5, 20.5 4.5 C17 4.5, 14 6.8, 12 11 Z" fill={CHRISTMAS_PALETTE.hollyLight} />
        <Circle cx="12" cy="13.5" r="2.3" fill={CHRISTMAS_PALETTE.berry} />
        <Circle cx="9.4" cy="15.3" r="1.8" fill="#C64655" />
        <Circle cx="14.6" cy="15.3" r="1.8" fill={CHRISTMAS_PALETTE.berry} />
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({
  snowCard: {
    position: 'absolute',
    top: -7,
    left: 0,
    right: 0,
    height: 18,
    zIndex: 3,
  },
  snowButton: {
    position: 'absolute',
    top: -6,
    left: 0,
    right: 0,
    height: 15,
    zIndex: 3,
  },
  snowChip: {
    position: 'absolute',
    top: -5,
    left: 0,
    right: 0,
    height: 12,
    zIndex: 3,
  },
});
