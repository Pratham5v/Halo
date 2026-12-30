import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { FONT_SCALE, s, sf, useResponsiveLayout } from '../layout';

const SOS_RED = '#B52E1C';
const SOS_DEEP = '#991E12';
const SOS_PRESSED = '#82190F';

function formatElapsed(startedAt: string | null, now: number): string {
  const startMs = startedAt ? Date.parse(startedAt) : now;
  const totalSec = Math.max(0, Math.floor((now - (Number.isFinite(startMs) ? startMs : now)) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h${String(mins % 60).padStart(2, '0')}m`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function PulseRing({ borderRadius }: { borderRadius: number }) {
  const pulse = useSharedValue(0);
  useEffect(() => {
    pulse.set(
      withRepeat(
        withTiming(1, { duration: 1500, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(pulse);
  }, [pulse]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: (1 - pulse.get()) * 0.45,
    transform: [{ scaleX: 1 + pulse.get() * 0.14 }, { scaleY: 1 + pulse.get() * 0.28 }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.ring, { borderRadius }, animatedStyle]}
    />
  );
}

function LiveDot({ size = 7 }: { size?: number }) {
  const pulse = useSharedValue(1);
  useEffect(() => {
    pulse.set(
      withRepeat(
        withTiming(0.35, { duration: 900, easing: Easing.inOut(Easing.ease), reduceMotion: ReduceMotion.System }),
        -1,
        true,
      ),
    );
    return () => cancelAnimation(pulse);
  }, [pulse]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: pulse.get() }));
  return (
    <Animated.View
      style={[
        { width: size, height: size, borderRadius: size / 2, backgroundColor: '#FFFFFF' },
        animatedStyle,
      ]}
    />
  );
}

export function ActiveSosButton({
  active,
  startedAt,
  onPress,
  held = false,
  compact = false,
}: {
  active: boolean;
  startedAt: string | null;
  onPress: () => void;
  held?: boolean;
  compact?: boolean;
}) {
  const { narrow } = useResponsiveLayout();
  const isCompact = compact || narrow;
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);

  if (!active) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel="SOS"
        style={({ pressed }) => [
          styles.idlePill,
          isCompact && styles.idlePillNarrow,
          (pressed || held) && styles.pressed,
        ]}
      >
        <Text maxFontSizeMultiplier={FONT_SCALE.chrome} style={[styles.idleLabel, isCompact && styles.idleLabelNarrow]}>
          SOS
        </Text>
      </Pressable>
    );
  }

  const elapsed = formatElapsed(startedAt, now);
  return (
    <View style={styles.anchor}>
      <PulseRing borderRadius={s(22)} />
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`SOS active, ${elapsed}. Tap to open.`}
        style={({ pressed }) => [
          styles.activePill,
          isCompact && styles.activePillCompact,
          (pressed || held) && styles.pressed,
        ]}
      >
        <LiveDot size={isCompact ? 6 : 7} />
        <Text maxFontSizeMultiplier={FONT_SCALE.chrome} style={[styles.activeSosText, isCompact && styles.activeSosTextCompact]}>
          SOS
        </Text>
        <View style={styles.pillDotDivider} />
        <Text maxFontSizeMultiplier={FONT_SCALE.chrome} style={[styles.timerText, isCompact && styles.timerTextCompact]}>
          {elapsed}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: {
    position: 'relative',
    zIndex: 3,
    alignSelf: 'center',
  },
  ring: {
    ...StyleSheet.absoluteFill,
    backgroundColor: SOS_RED,
  },
  idlePill: {
    minWidth: s(84),
    minHeight: s(44),
    paddingHorizontal: s(18),
    borderRadius: s(22),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: SOS_RED,
    boxShadow: '0 8px 17px rgba(181, 46, 28, 0.28)',
  },
  idlePillNarrow: {
    minWidth: s(74),
    minHeight: s(42),
    paddingHorizontal: s(14),
  },
  idleLabel: {
    fontFamily: 'DMSans_700Bold',
    color: '#FFFFFF',
    fontSize: sf(17),
    lineHeight: sf(22),
    letterSpacing: 1.6,
  },
  idleLabelNarrow: {
    fontSize: sf(15),
    lineHeight: sf(20),
    letterSpacing: 1.3,
  },
  pressed: {
    backgroundColor: SOS_PRESSED,
  },
  activePill: {
    minHeight: s(42),
    paddingHorizontal: s(13),
    borderRadius: s(21),
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    backgroundColor: SOS_DEEP,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    boxShadow: '0 6px 16px rgba(153, 30, 18, 0.34)',
  },
  activePillCompact: {
    minHeight: s(38),
    paddingHorizontal: s(10),
    gap: s(5),
  },
  activeSosText: {
    fontFamily: 'DMSans_700Bold',
    color: '#FFFFFF',
    fontSize: sf(14),
    lineHeight: sf(18),
    letterSpacing: 1.1,
  },
  activeSosTextCompact: {
    fontSize: sf(13),
    lineHeight: sf(17),
    letterSpacing: 0.9,
  },
  pillDotDivider: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
  },
  timerText: {
    fontFamily: 'DMSans_700Bold',
    color: '#FFFFFF',
    fontSize: sf(13),
    lineHeight: sf(17),
    fontVariant: ['tabular-nums'],
  },
  timerTextCompact: {
    fontSize: sf(11.5),
    lineHeight: sf(15),
  },
});
