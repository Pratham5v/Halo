import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

export function daybookAmbientTint(hour: number = new Date().getHours()): { glow: string; base: string; label: string } {
  if (hour >= 5 && hour < 11) {
    return { glow: '#FFE5D3', base: '#F5ECF2', label: 'Morning' };
  }
  if (hour >= 11 && hour < 17) {
    return { glow: '#DFD4FA', base: '#F1E8F5', label: 'Afternoon' };
  }
  if (hour >= 17 && hour < 21) {
    return { glow: '#F2D6EC', base: '#EFE5F3', label: 'Evening' };
  }
  return { glow: '#C9C0F0', base: '#E9E3F3', label: 'Night' };
}

export type AmbientPreviewMode = 'auto' | 'morning' | 'afternoon' | 'evening' | 'night';

const AMBIENT_HOURS: Record<Exclude<AmbientPreviewMode, 'auto'>, number> = {
  morning: 8,
  afternoon: 14,
  evening: 18,
  night: 23,
};

let ambientOverride: AmbientPreviewMode = 'auto';
const ambientListeners = new Set<() => void>();

export function getAmbientPreviewMode(): AmbientPreviewMode {
  return ambientOverride;
}

export function setAmbientPreviewMode(mode: AmbientPreviewMode) {
  ambientOverride = mode;
  for (const listener of ambientListeners) listener();
}

export function useDaybookAmbientTint(): { glow: string; base: string; label: string; mode: AmbientPreviewMode } {
  const [mode, setMode] = useState<AmbientPreviewMode>(ambientOverride);
  useEffect(() => {
    const sync = () => setMode(ambientOverride);
    ambientListeners.add(sync);
    return () => { ambientListeners.delete(sync); };
  }, []);
  const hour = mode === 'auto' ? new Date().getHours() : AMBIENT_HOURS[mode];
  return { ...daybookAmbientTint(hour), mode };
}

export function BreathingRing({
  size,
  color,
  duration = 2800,
  delay = 0,
  maxScale = 2.05,
  peakOpacity = 0.34,
  active = true,
  style,
}: {
  size: number;
  color: string;
  duration?: number;
  delay?: number;
  maxScale?: number;
  peakOpacity?: number;
  active?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const progress = useSharedValue(0);

  useEffect(() => {
    if (!active) {
      cancelAnimation(progress);
      progress.set(0);
      return;
    }
    progress.set(
      withDelay(
        delay,
        withRepeat(
          withTiming(1, {
            duration,
            easing: Easing.out(Easing.cubic),
            reduceMotion: ReduceMotion.System,
          }),
          -1,
          false,
        ),
      ),
    );
    return () => cancelAnimation(progress);
  }, [active, delay, duration, progress]);

  const animStyle = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: peakOpacity * (1 - p),
      transform: [{ scale: 1 + (maxScale - 1) * p }],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      accessible={false}
      style={[
        {
          position: 'absolute',
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
        },
        animStyle,
        style,
      ]}
    />
  );
}

export function BreathingDot({
  size = 7,
  color,
  duration = 2400,
  style,
}: {
  size?: number;
  color: string;
  duration?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[
        {
          width: size,
          height: size,
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
    >
      <BreathingRing
        size={size}
        color={color}
        duration={duration}
        maxScale={2.6}
        peakOpacity={0.44}
      />
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

export function AmbientBreath({
  duration = 5600,
  minOpacity = 0.25,
  maxOpacity = 0.62,
  style,
  children,
}: {
  duration?: number;
  minOpacity?: number;
  maxOpacity?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const opacity = useSharedValue(minOpacity);

  useEffect(() => {
    opacity.set(
      withRepeat(
        withSequence(
          withTiming(maxOpacity, {
            duration: duration / 2,
            easing: Easing.inOut(Easing.sin),
            reduceMotion: ReduceMotion.System,
          }),
          withTiming(minOpacity, {
            duration: duration / 2,
            easing: Easing.inOut(Easing.sin),
            reduceMotion: ReduceMotion.System,
          }),
        ),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(opacity);
  }, [duration, maxOpacity, minOpacity, opacity]);

  const animStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  return (
    <Animated.View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, animStyle, style]}>
      {children}
    </Animated.View>
  );
}

export function StaggerIn({
  index = 0,
  stepMs = 45,
  distance = 9,
  duration = 320,
  style,
  children,
}: {
  index?: number;
  stepMs?: number;
  distance?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(distance);

  useEffect(() => {
    const delay = Math.min(index, 7) * stepMs;
    opacity.set(
      withDelay(
        delay,
        withTiming(1, {
          duration,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        }),
      ),
    );
    translateY.set(
      withDelay(
        delay,
        withTiming(0, {
          duration,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        }),
      ),
    );
    return () => {
      cancelAnimation(opacity);
      cancelAnimation(translateY);
    };
  }, [distance, duration, index, opacity, stepMs, translateY]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: translateY.get() }],
  }));

  return <Animated.View style={[style, animStyle]}>{children}</Animated.View>;
}

export function CrossFadeSlot({
  transitionKey,
  style,
  children,
}: {
  transitionKey: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const opacity = useSharedValue(1);
  const translateY = useSharedValue(0);

  useEffect(() => {
    opacity.set(0.3);
    translateY.set(6);
    opacity.set(
      withTiming(1, {
        duration: 240,
        easing: Easing.out(Easing.cubic),
        reduceMotion: ReduceMotion.System,
      }),
    );
    translateY.set(
      withTiming(0, {
        duration: 240,
        easing: Easing.out(Easing.cubic),
        reduceMotion: ReduceMotion.System,
      }),
    );
    return () => {
      cancelAnimation(opacity);
      cancelAnimation(translateY);
    };
  }, [opacity, transitionKey, translateY]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: translateY.get() }],
  }));

  return <Animated.View style={[style, animStyle]}>{children}</Animated.View>;
}

export function FocusSettle({
  style,
  children,
}: {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const opacity = useSharedValue(1);
  const translateY = useSharedValue(0);

  useFocusEffect(
    useCallback(() => {
      opacity.set(0.88);
      translateY.set(4);
      opacity.set(
        withTiming(1, {
          duration: 190,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        }),
      );
      translateY.set(
        withTiming(0, {
          duration: 190,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        }),
      );
      return () => {
        cancelAnimation(opacity);
        cancelAnimation(translateY);
      };
    }, [opacity, translateY]),
  );

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: translateY.get() }],
  }));

  return <Animated.View style={[{ flex: 1 }, style, animStyle]}>{children}</Animated.View>;
}

export function PressScale({
  onPress,
  onPressIn,
  onPressOut,
  disabled,
  accessibilityRole = 'button',
  accessibilityLabel,
  accessibilityState,
  scaleTo = 0.968,
  style,
  children,
}: {
  onPress?: (event: GestureResponderEvent) => void;
  onPressIn?: () => void;
  onPressOut?: () => void;
  disabled?: boolean;
  accessibilityRole?: 'button' | 'tab' | 'radio' | 'checkbox';
  accessibilityLabel?: string;
  accessibilityState?: { selected?: boolean; checked?: boolean; disabled?: boolean };
  scaleTo?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const scale = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  return (
    <Animated.View style={animStyle}>
      <Pressable
        accessibilityRole={accessibilityRole}
        accessibilityLabel={accessibilityLabel}
        accessibilityState={accessibilityState}
        disabled={disabled}
        onPress={onPress}
        onPressIn={() => {
          scale.set(withSpring(scaleTo, { damping: 18, stiffness: 320, reduceMotion: ReduceMotion.System }));
          onPressIn?.();
        }}
        onPressOut={() => {
          scale.set(withSpring(1, { damping: 15, stiffness: 260, reduceMotion: ReduceMotion.System }));
          onPressOut?.();
        }}
        style={style}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

export function SlidingPill({
  count,
  activeIndex,
  inset = 3,
  pillStyle,
  containerStyle,
  onLayout,
  children,
}: {
  count: number;
  activeIndex: number;
  inset?: number;
  pillStyle?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  onLayout?: (e: LayoutChangeEvent) => void;
  children: ReactNode;
}) {
  const [width, setWidth] = useState(0);
  const translateX = useSharedValue(0);
  const itemWidth = width > 0 && count > 0 ? (width - inset * 2) / count : 0;

  useEffect(() => {
    if (itemWidth <= 0) return;
    const clamped = Math.max(0, Math.min(count - 1, activeIndex));
    translateX.set(
      withSpring(clamped * itemWidth, {
        damping: 28,
        stiffness: 280,
        mass: 0.8,
        reduceMotion: ReduceMotion.System,
      }),
    );
  }, [activeIndex, count, itemWidth, translateX]);

  const animPill = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.get() }],
  }));

  return (
    <View
      style={containerStyle}
      onLayout={e => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - width) > 0.5) setWidth(w);
        onLayout?.(e);
      }}
    >
      {itemWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              top: inset,
              bottom: inset,
              left: inset,
              width: itemWidth,
            },
            pillStyle,
            animPill,
          ]}
        />
      ) : null}
      {children}
    </View>
  );
}
