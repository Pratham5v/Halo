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
            stroke="#FFFFFF"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle cx="8" cy="8" r="1.6" fill="#FFFFFF" />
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

// Tiny glistening snow-drop that swells quietly and slips off a snowdrift edge.
function SnowDrip({
  leftPct,
  top,
  phase,
  clock,
  distance = 13,
}: {
  leftPct: number;
  top: number;
  phase: number;
  clock: SharedValue<number>;
  distance?: number;
}) {
  const dropStyle = useAnimatedStyle(() => {
    const p = (clock.get() + phase) % 1;
    // Rest quietly for most of the cycle, then gently swell, fall, and fade.
    if (p < 0.58) {
      const swell = p / 0.58;
      return {
        opacity: 0.45 + swell * 0.5,
        transform: [{ translateY: 0 }, { scale: 0.5 + swell * 0.5 }],
      };
    }
    const fall = (p - 0.58) / 0.42;
    return {
      opacity: (1 - fall) * 0.95,
      transform: [{ translateY: fall * fall * distance }, { scale: 1 - fall * 0.35 }],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          left: `${leftPct}%`,
          top,
          width: 4.5,
          height: 6,
          borderRadius: 2.5,
          backgroundColor: '#FFFFFF',
          borderBottomWidth: 0.8,
          borderBottomColor: '#B8CBE8',
        },
        dropStyle,
      ]}
    />
  );
}

// Soft, refined shaded snow cushions & subtle drifts with delicate live snow-drops.
export const FestiveSnowCap = memo(function FestiveSnowCap({
  variant = 'button',
  style,
}: {
  variant?: 'card' | 'button' | 'chip';
  style?: StyleProp<ViewStyle>;
}) {
  const focused = useIsScreenFocused();
  const dripClock = useSharedValue(0);

  useEffect(() => {
    if (variant === 'chip' || !focused) {
      cancelAnimation(dripClock);
      return;
    }
    dripClock.set(
      withRepeat(
        withTiming(1, {
          duration: 4600,
          easing: Easing.linear,
          reduceMotion: ReduceMotion.System,
        }),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(dripClock);
  }, [dripClock, focused, variant]);

  if (variant === 'card') {
    return (
      <View pointerEvents="none" accessible={false} style={[styles.snowCard, style]}>
        <Svg width="100%" height={20} viewBox="0 0 320 20" preserveAspectRatio="none" aria-hidden>
          <Defs>
            <LinearGradient id="snow-card-grad" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor="#FFFFFF" />
              <Stop offset="52%" stopColor="#F0F4FC" />
              <Stop offset="100%" stopColor="#C4D1EB" />
            </LinearGradient>
          </Defs>
          <Path
            d="M4 11 C22 3.5, 48 2.5, 76 6.5 C106 3, 134 6.5, 162 7.5 C192 5, 220 2.5, 250 5.5 C276 2.5, 300 4, 316 11 C304 16.5, 286 12, 266 14.5 C240 16.5, 212 12.5, 184 14 C154 15, 126 12, 98 14.5 C72 16.5, 48 12.5, 26 15 C15 16, 8 14.5, 4 11 Z"
            fill="rgba(16, 12, 42, 0.28)"
          />
          <Path
            d="M4 9.5 C22 2, 48 1, 76 5 C106 1.5, 134 5, 162 6 C192 3.5, 220 1, 250 4 C276 1, 300 2.5, 316 9.5 C304 14.2, 286 10, 266 12.2 C240 14, 212 10.2, 184 11.5 C154 12.5, 126 9.8, 98 12 C72 14, 48 10.2, 26 12.5 C15 13.5, 8 12, 4 9.5 Z"
            fill="url(#snow-card-grad)"
          />
          <Path
            d="M12 7 C28 3, 52 2.5, 72 5.5 M218 4 C238 2, 268 2, 294 5"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </Svg>
        <SnowDrip leftPct={82} top={11} phase={0.25} clock={dripClock} distance={14} />
      </View>
    );
  }

  if (variant === 'chip') {
    return (
      <View pointerEvents="none" accessible={false} style={[styles.snowChip, style]}>
        <Svg width="100%" height={14} viewBox="0 0 140 14" preserveAspectRatio="none" aria-hidden>
          <Defs>
            <LinearGradient id="snow-chip-grad" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor="#FFFFFF" />
              <Stop offset="52%" stopColor="#EDF2FC" />
              <Stop offset="100%" stopColor="#C1CFE9" />
            </LinearGradient>
          </Defs>
          {/* Contact shadow onto dark chip */}
          <Path
            d="M0 10 C3 3.5, 15 1.5, 30 3.5 C39 4.5, 45 7, 46 9.8 C39 12.5, 29 11.2, 18 12.5 C8 13.5, 2 12.5, 0 10 Z"
            fill="rgba(12, 14, 34, 0.25)"
          />
          <Path
            d="M0 8.5 C2.5 2.2, 14 0.5, 29 2.4 C38 3.4, 44 5.8, 45.5 8.5 C39 11, 29 9.8, 18 11 C8 12, 2 11, 0 8.5 Z"
            fill="url(#snow-chip-grad)"
          />
          <Path
            d="M102 9 C108 4.2, 120 2.2, 132 4.2 C137 5.2, 140 7.2, 140 10 C134 12.2, 123 11, 113 11.6 C106 11.8, 103 10.6, 102 9 Z"
            fill="rgba(12, 14, 34, 0.25)"
          />
          <Path
            d="M102 7.6 C108 3, 120 1, 132 3 C137 4, 140 6, 140 8.6 C134 10.8, 123 9.6, 113 10.2 C106 10.4, 103 9.2, 102 7.6 Z"
            fill="url(#snow-chip-grad)"
          />
        </Svg>
      </View>
    );
  }

  // Sculpted 3D snow drifts with cool ice-blue underside shadows & contact shadow onto the dark button.
  return (
    <View pointerEvents="none" accessible={false} style={[styles.snowButton, style]}>
      <Svg width="100%" height={19} viewBox="0 0 320 19" preserveAspectRatio="none" aria-hidden>
        <Defs>
          <LinearGradient id="snow-btn-grad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor="#FFFFFF" />
            <Stop offset="48%" stopColor="#EEF3FC" />
            <Stop offset="100%" stopColor="#BCCCE8" />
          </LinearGradient>
        </Defs>
        {/* Left drift contact shadow on dark button */}
        <Path
          d="M-1 13.5 C2 5, 16 1.8, 36 3.2 C58 2, 76 5.5, 86 10.5 C90 13, 83 15.2, 74 14 C64 12.8, 55 15.5, 43 16.5 C29 17.5, 16 14.8, 7 17.5 C2 19, -1 17.5, -1 13.5 Z"
          fill="rgba(12, 14, 38, 0.30)"
        />
        {/* Left lush sculpted snow mound */}
        <Path
          d="M-1 11.8 C1.5 3.5, 15 0.5, 35 1.8 C57 0.8, 75 4.2, 85 9 C89 11.2, 82 13.4, 73 12.2 C63 11, 54 13.6, 42 14.5 C28 15.4, 16 13, 7 15.5 C2 17, -1 15.5, -1 11.8 Z"
          fill="url(#snow-btn-grad)"
        />
        {/* Left cool-ice rim for crisp separation against light paper */}
        <Path
          d="M0 10.5 C2.5 3.6, 15.5 0.9, 35 2.0 C56 1.0, 74 4.2, 84 8.8"
          fill="none"
          stroke="#AFC0DF"
          strokeWidth={0.95}
        />
        {/* Left sunlit top highlight */}
        <Path
          d="M12 5.2 C26 2.8, 48 2.8, 66 5.8"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth={1.8}
          strokeLinecap="round"
        />

        {/* Right drift contact shadow on dark button */}
        <Path
          d="M242 10.5 C251 5.2, 269 2.5, 291 3.6 C307 2.2, 319 5.5, 321 13.5 C321 16.5, 315 17.5, 309 15.5 C301 13, 290 15.2, 276 14.5 C261 13.8, 249 14.8, 242 10.5 Z"
          fill="rgba(12, 14, 38, 0.30)"
        />
        {/* Right balanced sculpted snow mound */}
        <Path
          d="M242 9 C251 3.8, 269 1.2, 291 2.2 C307 0.8, 319 4, 321 11.8 C321 14.6, 315 15.6, 309 13.6 C301 11.2, 290 13.2, 276 12.6 C261 12, 249 12.8, 242 9 Z"
          fill="url(#snow-btn-grad)"
        />
        {/* Right cool-ice rim */}
        <Path
          d="M243 8.6 C252 4.0, 270 1.6, 291 2.4 C306 1.2, 318 4.2, 320 10.8"
          fill="none"
          stroke="#AFC0DF"
          strokeWidth={0.95}
        />
        {/* Right sunlit top highlight */}
        <Path
          d="M258 5.4 C274 3.0, 294 3.0, 310 5.8"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      </Svg>
      <SnowDrip leftPct={13} top={12} phase={0.08} clock={dripClock} distance={15} />
      <SnowDrip leftPct={88} top={11} phase={0.56} clock={dripClock} distance={14} />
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
    top: -8,
    left: 0,
    right: 0,
    height: 20,
    zIndex: 3,
  },
  snowButton: {
    position: 'absolute',
    top: -7,
    left: 0,
    right: 0,
    height: 19,
    zIndex: 3,
  },
  snowChip: {
    position: 'absolute',
    top: -6,
    left: 0,
    right: 0,
    height: 14,
    zIndex: 3,
  },
});
