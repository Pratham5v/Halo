import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, AppState, Platform, Pressable, ScrollView, StyleSheet, Text,
  useWindowDimensions, Vibration, View, type GestureResponderEvent,
} from 'react-native';
import Animated, {
  cancelAnimation, Easing, ReduceMotion, useAnimatedProps, useAnimatedStyle,
  useSharedValue, withDelay, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { BreathingRing } from './Motion';
import { color, Copy, Icon, Quiet, Strong, type IconName } from './ui';
import { s, sf } from '../layout';

export const SOS_INK = '#1A1736';
export const SOS_BRICK = '#AE301D';
export const SOS_CORAL = '#FF8C7C';
export const SOS_PAPER = '#FFF9F6';

const INK = SOS_INK;
const BRICK = SOS_BRICK;
const CORAL = SOS_CORAL;
const PAPER = SOS_PAPER;
const HOLD_DURATION_MS = 2000;
const HOLD_RING_LENGTH = 2 * Math.PI * 87;
const SAFE_CHECK_LENGTH = 90;
const SAFE_RING_LENGTH = 2 * Math.PI * 99;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

export function SOSHold({ size, retentionOffset, disabled, onComplete }: {
  size: number; retentionOffset: number; disabled: boolean; onComplete: () => void;
}) {
  const targetSize = size * 0.65;
  const radius = targetSize / 2;
  const progress = useSharedValue(0);
  const buttonScale = useSharedValue(1);
  const [holding, setHolding] = useState(false);
  const sequence = useRef(0);
  const attempt = useRef<{
    id: number; pressedAt: number; releasedAt?: number; centerX: number; centerY: number; holding: boolean;
  } | null>(null);
  const ring = useAnimatedProps(() => {
    const fraction = progress.get();
    return { strokeDashoffset: HOLD_RING_LENGTH * (1 - fraction), opacity: fraction > 0 ? 1 : 0 };
  });
  const compression = useAnimatedStyle(() => ({ transform: [{ scale: buttonScale.get() }] }));

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') return;
      attempt.current = null;
      cancelAnimation(progress);
      progress.set(0);
      buttonScale.set(1);
      setHolding(false);
    });
    return () => {
      subscription.remove();
      attempt.current = null;
      cancelAnimation(progress);
      cancelAnimation(buttonScale);
    };
  }, [buttonScale, progress]);

  function complete(id: number) {
    if (attempt.current?.id !== id) return;
    attempt.current = null;
    onComplete();
  }

  function finishAnimation(id: number) {
    if (attempt.current?.holding) complete(id);
  }

  function begin(event: GestureResponderEvent) {
    const id = ++sequence.current;
    const { pageX, pageY, locationX, locationY, timestamp } = event.nativeEvent;
    if (Math.hypot(locationX - radius, locationY - radius) > radius) return;
    attempt.current = {
      id, pressedAt: timestamp ?? event.timeStamp, centerX: pageX - locationX + radius,
      centerY: pageY - locationY + radius, holding: true,
    };
    setHolding(true);
    const pressInDuration = 115;
    buttonScale.set(withSequence(
      withTiming(0.955, { duration: pressInDuration, easing: Easing.out(Easing.cubic) }),
      withTiming(0.925, { duration: HOLD_DURATION_MS - pressInDuration, easing: Easing.linear }),
    ));
    progress.set(0);
    progress.set(withTiming(1, { duration: HOLD_DURATION_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never },
      finished => { if (finished) scheduleOnRN(finishAnimation, id); }));
  }

  function release(event: GestureResponderEvent) {
    const current = attempt.current;
    if (!current) return;
    // A valid release can reach JS before the animation's completion callback.
    const releasedAt = current.releasedAt ?? event.nativeEvent.timestamp ?? event.timeStamp;
    const { pageX, pageY } = event.nativeEvent;
    const outside = Math.hypot(pageX - current.centerX, pageY - current.centerY) > radius;
    if (!outside && releasedAt - current.pressedAt >= HOLD_DURATION_MS) {
      complete(current.id);
    } else {
      attempt.current = null;
    }
  }

  function stop(event?: GestureResponderEvent) {
    if (attempt.current) {
      attempt.current.holding = false;
      // On web, onPress runs on click, after the pointer has already lifted.
      if (event) attempt.current.releasedAt = event.nativeEvent.timestamp ?? event.timeStamp;
    }
    cancelAnimation(progress);
    progress.set(0);
    buttonScale.set(withTiming(1, { duration: 160, easing: Easing.out(Easing.cubic) }));
    setHolding(false);
  }

  function move(event: GestureResponderEvent) {
    const current = attempt.current;
    if (!current?.holding) return;
    const { pageX, pageY } = event.nativeEvent;
    if (Math.hypot(pageX - current.centerX, pageY - current.centerY) > radius) {
      attempt.current = null;
      stop();
    }
  }

  return <View style={[styles.hold, { width: size, height: size }]}>
    <BreathingRing size={size * 0.72} color={CORAL} duration={3000} delay={0} maxScale={1.5} peakOpacity={0.2} active={!holding && !disabled} />
    <BreathingRing size={size * 0.72} color={CORAL} duration={3000} delay={1500} maxScale={1.5} peakOpacity={0.16} active={!holding && !disabled} />
    <Svg viewBox="0 0 240 240" width="100%" height="100%" style={StyleSheet.absoluteFill} aria-hidden>
      <Circle cx="120" cy="120" r="120" fill="#F9ECE8" />
      <Circle cx="120" cy="120" r="102" fill="#F8DFD9" />
      <Circle cx="120" cy="120" r="87" stroke="#F3BAB0" strokeWidth="6" fill="none" />
      <AnimatedCircle cx="120" cy="120" r="87" stroke={BRICK} strokeWidth="6" fill="none"
        strokeLinecap="round" strokeDasharray={HOLD_RING_LENGTH} animatedProps={ring} transform="rotate(-90 120 120)" />
    </Svg>
    <Pressable accessibilityRole="button" accessibilityLabel="Hold for 2 seconds to start SOS"
      accessibilityActions={[{ name: 'activate', label: 'Start the SOS countdown' }]}
      onAccessibilityAction={event => {
        if (!disabled && event.nativeEvent.actionName === 'activate') { attempt.current = null; onComplete(); }
      }}
      onPressIn={begin} onPressMove={move} onPressOut={stop} onPress={release} disabled={disabled}
      // Keep the responder until release so coming back inside cannot start another hold.
      cancelable={false} pressRetentionOffset={retentionOffset}
      style={[styles.holdTarget, { width: targetSize, height: targetSize }]}>
      <Animated.View pointerEvents="none" style={[styles.holdButton, holding && styles.holdPressed, compression]}>
        <Strong style={styles.holdTitle}>{holding ? 'Keep holding' : 'Hold'}</Strong>
        <Strong style={styles.holdDetail}>2 seconds</Strong>
      </Animated.View>
    </Pressable>
  </View>;
}

export function RefreshGlyph({ tint }: { tint: string }) {
  return (
    <Svg width={s(15)} height={s(15)} viewBox="0 0 24 24" aria-hidden>
      <Path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" stroke={tint} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ShareGlyph({ tint }: { tint: string }) {
  return (
    <Svg width={s(15)} height={s(15)} viewBox="0 0 24 24" aria-hidden>
      <Path d="M12 15V3m0 0-4 4m4-4 4 4M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" stroke={tint} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function SOSPage({ dark = false, ready = false, compact = false, tone, scrollEnabled = true, onReadyLayout, footer, children }: {
  dark?: boolean; ready?: boolean; compact?: boolean; tone?: 'active' | 'safe'; scrollEnabled?: boolean; onReadyLayout?: (height: number) => void; footer?: ReactNode; children: ReactNode;
}) {
  const glow = ready
    ? { height: '75%' as const, top: '#F5D9D3', mid: '#F9E8E3', topOp: '0.75', midOp: '0.45' }
    : tone === 'active'
      ? { height: '34%' as const, top: '#F6DBD5', mid: '#FCEEEB', topOp: '0.72', midOp: '0.35' }
      : tone === 'safe'
        ? { height: '44%' as const, top: '#D8EFE2', mid: '#ECF7F1', topOp: '0.82', midOp: '0.4' }
        : null;
  return <SafeAreaView style={[styles.page, dark && styles.dark]} edges={['top', 'bottom']}>
    <StatusBar style={dark ? 'light' : 'dark'} />
    {glow && <Svg pointerEvents="none" width="100%" height={glow.height} style={StyleSheet.absoluteFill} aria-hidden>
      <Defs><LinearGradient id={`sosGlow-${tone ?? 'ready'}`} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={glow.top} stopOpacity={glow.topOp} />
        <Stop offset="0.55" stopColor={glow.mid} stopOpacity={glow.midOp} />
        <Stop offset="1" stopColor={PAPER} stopOpacity="0" />
      </LinearGradient></Defs>
      <Rect width="100%" height="100%" fill={`url(#sosGlow-${tone ?? 'ready'})`} />
    </Svg>}
    <ScrollView
      scrollEnabled={scrollEnabled}
      onLayout={ready ? event => onReadyLayout?.(event.nativeEvent.layout.height) : undefined}
      contentContainerStyle={[styles.content, compact && styles.compactContent, ready && styles.readyContent, footer ? styles.contentWithFooter : null]}
      keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
    {footer}
  </SafeAreaView>;
}

export function Close({ onPress, dark }: { onPress: () => void; dark?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onPress}
    style={[styles.close, dark && styles.closeDark]}><Text maxFontSizeMultiplier={1.2} style={dark ? styles.white : styles.closeText}>×</Text></Pressable>;
}

export function Tool({ label, icon, onPress, red, disabled }: {
  label: string; icon: IconName; onPress: () => void; red?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) =>
    [styles.tool, (pressed || disabled) && styles.dim]}>
    <Icon name={icon} size={17} tint={red ? BRICK : INK} /><Strong style={styles.toolText}>{label}</Strong>
  </Pressable>;
}

export function SafeCelebration({ size }: { size: number }) {
  const scale = useSharedValue(0.86);
  const ringProgress = useSharedValue(0);
  const checkProgress = useSharedValue(0);

  useEffect(() => {
    scale.set(withSpring(1, { damping: 14, stiffness: 180, reduceMotion: ReduceMotion.System }));
    ringProgress.set(withTiming(1, { duration: 680, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
    checkProgress.set(withDelay(220, withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System })));
  }, [checkProgress, ringProgress, scale]);

  const wrapStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const ringProps = useAnimatedProps(() => ({ strokeDashoffset: SAFE_RING_LENGTH * (1 - ringProgress.get()) }));
  const checkProps = useAnimatedProps(() => ({ strokeDashoffset: SAFE_CHECK_LENGTH * (1 - checkProgress.get()) }));

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center', marginBottom: s(6) }, wrapStyle]}
    >
      <BreathingRing size={size * 0.68} color="#167262" duration={3400} delay={0} maxScale={1.58} peakOpacity={0.2} active />
      <BreathingRing size={size * 0.68} color="#167262" duration={3400} delay={1700} maxScale={1.58} peakOpacity={0.13} active />
      <Svg width={size} height={size} viewBox="0 0 256 256" aria-hidden>
        <Circle cx={128} cy={128} r={128} fill="#ECF7F1" />
        <AnimatedCircle
          cx={128}
          cy={128}
          r={99}
          fill="none"
          stroke="#167262"
          strokeWidth={5}
          strokeDasharray={SAFE_RING_LENGTH}
          animatedProps={ringProps}
          strokeLinecap="round"
          transform="rotate(-90 128 128)"
        />
        <Circle cx={128} cy={128} r={84} fill="#D5ECE0" />
        <Circle cx={128} cy={128} r={55} fill="#167262" />
        <AnimatedPath
          d="m102 130 18 18 34-38"
          fill="none"
          stroke="white"
          strokeWidth={8}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={SAFE_CHECK_LENGTH}
          animatedProps={checkProps}
        />
      </Svg>
    </Animated.View>
  );
}

export function SafeSlideIn({ delay = 0, offset = 20, children }: { delay?: number; offset?: number; children: ReactNode }) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(0);
    const id = setTimeout(() => {
      progress.set(
        withTiming(1, {
          duration: 520,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        }),
      );
    }, delay);
    return () => {
      clearTimeout(id);
      cancelAnimation(progress);
    };
  }, [delay, progress]);

  const animatedStyle = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: p,
      transform: [{ translateY: offset * (1 - p) }],
    };
  });

  return <Animated.View style={animatedStyle}>{children}</Animated.View>;
}

export function ActivatingBreathView({ sent, title, subtitle }: { sent: boolean; title: string; subtitle: string }) {
  const sealScale = useSharedValue(0.92);
  const textFade = useSharedValue(0);

  useEffect(() => {
    textFade.set(0);
    textFade.set(withTiming(1, { duration: 400, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
    sealScale.set(withTiming(sent ? 1.07 : 0.96, { duration: 380, easing: Easing.out(Easing.back(1.6)), reduceMotion: ReduceMotion.System }));
  }, [sent, sealScale, textFade]);

  const sealStyle = useAnimatedStyle(() => ({
    transform: [{ scale: sealScale.get() }],
  }));
  const textStyle = useAnimatedStyle(() => ({
    opacity: textFade.get(),
    transform: [{ translateY: 8 * (1 - textFade.get()) }],
  }));

  return (
    <View style={styles.closingCanvas}>
      <View style={styles.closingSealStage}>
        <BreathingRing size={s(104)} color={CORAL} duration={1900} delay={0} maxScale={1.6} peakOpacity={0.3} active />
        <BreathingRing size={s(104)} color={CORAL} duration={1900} delay={950} maxScale={1.6} peakOpacity={0.2} active />
        <Animated.View style={[styles.activatingSealOuter, sealStyle]}>
          <View style={styles.activatingSealInner}>
            {sent ? (
              <Icon name="radio-wave" size={34} tint={color.white} />
            ) : (
              <ActivityIndicator size="large" color={color.white} />
            )}
          </View>
        </Animated.View>
      </View>

      <Animated.View style={[styles.closingCopyWrap, textStyle]}>
        <Text maxFontSizeMultiplier={1.1} style={styles.closingTitle}>{title}</Text>
        <Copy style={styles.activatingSub}>{subtitle}</Copy>
      </Animated.View>
    </View>
  );
}

export function ClosingBreathView({ notified, title, subtitle }: { notified: boolean; title: string; subtitle: string }) {
  const sealScale = useSharedValue(0.9);
  const textFade = useSharedValue(0);

  useEffect(() => {
    textFade.set(0);
    textFade.set(withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
    sealScale.set(withTiming(notified ? 1.06 : 0.96, { duration: 380, easing: Easing.out(Easing.back(1.6)), reduceMotion: ReduceMotion.System }));
  }, [notified, sealScale, textFade]);

  const sealStyle = useAnimatedStyle(() => ({
    transform: [{ scale: sealScale.get() }],
  }));
  const textStyle = useAnimatedStyle(() => ({
    opacity: textFade.get(),
    transform: [{ translateY: 8 * (1 - textFade.get()) }],
  }));

  return (
    <View style={styles.closingCanvas}>
      <View style={styles.closingSealStage}>
        <BreathingRing size={s(104)} color="#48C9A9" duration={2200} delay={0} maxScale={1.55} peakOpacity={0.28} active />
        <BreathingRing size={s(104)} color="#48C9A9" duration={2200} delay={1100} maxScale={1.55} peakOpacity={0.18} active />
        <Animated.View style={[styles.closingSealOuter, sealStyle]}>
          <View style={styles.closingSealInner}>
            {notified ? (
              <Icon name="checkmark" size={38} tint={color.white} />
            ) : (
              <ActivityIndicator size="large" color={color.white} />
            )}
          </View>
        </Animated.View>
      </View>

      <Animated.View style={[styles.closingCopyWrap, textStyle]}>
        <Text maxFontSizeMultiplier={1.1} style={styles.closingTitle}>{title}</Text>
        <Copy style={styles.closingSub}>{subtitle}</Copy>
      </Animated.View>
    </View>
  );
}

export function Countdown({ remaining, fraction, busy, failed }: { remaining: number; fraction: number; busy: boolean; failed: boolean }) {
  const circumference = 2 * Math.PI * 60;
  return <View style={styles.countdown} accessibilityLabel={busy ? 'Sending SOS' : failed ? 'SOS could not be sent' : `${remaining} seconds`}>
    <BreathingRing size={s(164)} color={CORAL} duration={2400} delay={0} maxScale={1.34} peakOpacity={0.14} active={!busy && !failed} />
    <BreathingRing size={s(164)} color={CORAL} duration={2400} delay={1200} maxScale={1.34} peakOpacity={0.09} active={!busy && !failed} />
    <Svg viewBox="0 0 132 132" width="100%" height="100%" style={StyleSheet.absoluteFill} aria-hidden>
      <Circle cx="66" cy="66" r="60" stroke="rgba(255,140,124,0.14)" strokeWidth="10" fill="none" />
      <Circle cx="66" cy="66" r="60" stroke="#413B59" strokeWidth="6" fill="none" />
      <Circle cx="66" cy="66" r="60" stroke={CORAL} strokeWidth="6" fill="none" strokeLinecap="round"
        strokeDasharray={circumference} strokeDashoffset={circumference * (1 - Math.max(0, Math.min(1, fraction)))}
        transform="rotate(-90 66 66)" />
    </Svg>
    {busy ? <ActivityIndicator color={CORAL} /> : <Text maxFontSizeMultiplier={1.1} style={styles.countNumber}>{failed ? '!' : remaining}</Text>}
    <Quiet style={styles.darkCopy}>{busy ? 'Sending' : failed ? 'Try again' : 'seconds'}</Quiet>
  </View>;
}

const KEYPAD_KEYS: readonly { key: string; sub?: string }[] = [
  { key: '1' }, { key: '2', sub: 'ABC' }, { key: '3', sub: 'DEF' },
  { key: '4', sub: 'GHI' }, { key: '5', sub: 'JKL' }, { key: '6', sub: 'MNO' },
  { key: '7', sub: 'PQRS' }, { key: '8', sub: 'TUV' }, { key: '9', sub: 'WXYZ' },
  { key: '' }, { key: '0', sub: '+' }, { key: 'delete' },
];

export function Keypad({ digits, error, onDigit, prompt }: { digits: string; error: string; onDigit: (key: string) => void; prompt: string }) {
  const { width, height } = useWindowDimensions();
  const compact = width < 360 || height < 700;
  const keySize = compact ? 60 : 70;
  const gap = compact ? 12 : 16;
  const gridWidth = keySize * 3 + gap * 2;
  const tap = (key: string) => {
    if (Platform.OS !== 'web') Vibration.vibrate(12);
    onDigit(key);
  };
  return <View style={styles.pin}>
    <Strong style={styles.pinTitle}>{prompt}</Strong>
    <View style={styles.dots} accessibilityLabel={`${digits.length} of 4 digits entered`}>
      {Array.from({ length: 4 }, (_, index) => (
        <View
          key={index}
          style={[
            styles.dot,
            error && styles.dotError,
            index < digits.length && (error ? styles.dotErrorOn : styles.dotOn),
          ]}
        />
      ))}
    </View>
    {error ? <Quiet style={styles.pinError}>{error}</Quiet> : <View style={styles.pinErrorSpacer} />}
    <View style={[styles.keys, { width: gridWidth, gap }]}>
      {KEYPAD_KEYS.map(({ key, sub }) => key ? (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityLabel={key === 'delete' ? 'Delete digit' : key}
          onPress={() => tap(key)}
          style={({ pressed }) => [
            styles.key,
            { width: keySize, height: keySize, borderRadius: keySize / 2 },
            key === 'delete' && styles.keyClear,
            pressed && (key === 'delete' ? styles.dim : styles.keyPressed),
          ]}
        >
          {key === 'delete' ? (
            <Svg width={24} height={24} viewBox="0 0 24 24" aria-hidden>
              <Path
                d="M9 6h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-6-6 6-6Zm3.5 3.5 5 5m0-5-5 5"
                stroke="#EAE3F7"
                strokeWidth={1.8}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          ) : (
            <>
              <Text maxFontSizeMultiplier={1.12} style={[styles.keyText, compact && { fontSize: 24, lineHeight: 28 }]}>{key}</Text>
              {sub ? <Text maxFontSizeMultiplier={1.12} style={styles.keySub}>{sub}</Text> : null}
            </>
          )}
        </Pressable>
      ) : <View key="spacer" style={{ width: keySize, height: keySize }} />)}
    </View>
  </View>;
}

export function LocationPanel({ label }: { label: string }) {
  return <View style={styles.map}>
    <Svg viewBox="0 0 320 136" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" style={StyleSheet.absoluteFill} aria-hidden>
      <Rect width="320" height="136" fill="#F0EAF7" />
      <Rect x="36" y="15" width="48" height="34" rx="8" fill="#DFE6D4" />
      <Rect x="219" y="80" width="56" height="44" rx="8" fill="#DFE6D4" />
      <Path d="M-12 105 C62 71 101 124 162 106S259 112 332 81" stroke="#DAD1ED" strokeWidth="11" fill="none" />
      <Path d="M50 0v136M100 0v136M156 0v136M216 0v136M275 0v136M0 26h320M0 60h320M0 94h320M0 120h320"
        stroke="#FFFDFD" strokeWidth="5" fill="none" />
    </Svg>
    <View style={styles.mapPill}><Icon name="locate-outline" size={15} /><Strong style={styles.small}>{label}</Strong></View>
  </View>;
}


const styles = StyleSheet.create({
  activatingSealInner: { width: s(74), height: s(74), borderRadius: s(37), backgroundColor: BRICK, alignItems: 'center', justifyContent: 'center' },
  activatingSealOuter: { width: s(104), height: s(104), borderRadius: s(52), backgroundColor: 'rgba(174, 48, 29, 0.3)', borderWidth: 1, borderColor: 'rgba(255, 140, 124, 0.45)', alignItems: 'center', justifyContent: 'center' },
  activatingSub: { color: '#F5D5CE', fontSize: sf(14.5), lineHeight: sf(21), textAlign: 'center' },
  close: { width: s(44), height: s(44), borderRadius: s(22), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFEFE', alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center' },
  closeDark: { backgroundColor: '#2C2549', borderColor: '#45395F' },
  closeText: { color: INK, fontSize: sf(26), lineHeight: sf(28) },
  closingCanvas: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: s(28), paddingHorizontal: s(24) },
  closingCopyWrap: { alignItems: 'center', gap: s(8) },
  closingSealInner: { width: s(74), height: s(74), borderRadius: s(37), backgroundColor: '#167262', alignItems: 'center', justifyContent: 'center' },
  closingSealOuter: { width: s(104), height: s(104), borderRadius: s(52), backgroundColor: 'rgba(22, 114, 98, 0.28)', borderWidth: 1, borderColor: 'rgba(108, 212, 185, 0.42)', alignItems: 'center', justifyContent: 'center' },
  closingSealStage: { width: s(140), height: s(140), alignItems: 'center', justifyContent: 'center' },
  closingSub: { color: '#C8E4DC', fontSize: sf(14.5), lineHeight: sf(21), textAlign: 'center' },
  closingTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(30), lineHeight: sf(36), letterSpacing: -0.7, color: color.white, textAlign: 'center' },
  compactContent: { justifyContent: 'flex-start', gap: s(12) },
  content: { flexGrow: 1, justifyContent: 'space-between', gap: s(12), paddingHorizontal: s(20), paddingTop: s(14), paddingBottom: s(16) },
  contentWithFooter: { paddingBottom: s(18) },
  countNumber: { fontFamily: 'PlayfairDisplay_800ExtraBold', color: color.white, fontSize: sf(66), lineHeight: sf(70), fontVariant: ['tabular-nums'] },
  countdown: { width: s(188), height: s(188), alignItems: 'center', justifyContent: 'center' },
  dark: { backgroundColor: INK },
  darkCopy: { color: '#F2E8F9', textAlign: 'center', fontSize: sf(14), lineHeight: sf(19) },
  dim: { opacity: 0.65 },
  dot: { width: s(14), height: s(14), borderRadius: s(7), borderWidth: 1.5, borderColor: '#9E93BD', backgroundColor: 'transparent' },
  dotError: { borderColor: CORAL },
  dotErrorOn: { backgroundColor: CORAL, borderColor: CORAL },
  dotOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  dots: { flexDirection: 'row', gap: s(18), paddingVertical: s(4) },
  hold: { flexShrink: 0, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  holdButton: { flex: 1, borderRadius: 1000, borderWidth: 5, borderColor: '#D6614C', backgroundColor: BRICK, alignItems: 'center', justifyContent: 'center' },
  holdDetail: { color: color.white, fontSize: sf(13), lineHeight: sf(17) },
  holdPressed: { backgroundColor: '#8D2315', borderColor: '#F4A192' },
  holdTarget: { alignSelf: 'center', borderRadius: 1000 },
  holdTitle: { color: color.white, fontSize: sf(23), lineHeight: sf(30), textAlign: 'center' },
  key: {
    backgroundColor: '#262047',
    borderWidth: 1,
    borderColor: '#3A3264',
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyClear: { backgroundColor: 'transparent', borderWidth: 0 },
  keyPressed: { backgroundColor: '#3B326B', borderColor: '#6759A8', transform: [{ scale: 0.96 }] },
  keySub: { fontFamily: 'DMSans_700Bold', color: '#9E93BD', fontSize: sf(9), lineHeight: sf(11), letterSpacing: 1.4, marginTop: 1 },
  keyText: { fontFamily: 'DMSans_400Regular', color: color.white, fontSize: sf(28), lineHeight: sf(32) },
  keys: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  map: { minHeight: s(132), borderRadius: s(18), overflow: 'hidden', justifyContent: 'flex-end', padding: s(10) },
  mapPill: { flexDirection: 'row', alignItems: 'center', gap: s(6), alignSelf: 'flex-start', paddingHorizontal: s(10), paddingVertical: s(6), borderRadius: s(20), backgroundColor: '#FFFEFE' },
  page: { flex: 1, backgroundColor: PAPER },
  pin: { alignItems: 'center', gap: s(10) },
  pinError: { color: CORAL, textAlign: 'center', fontSize: sf(13), lineHeight: sf(18), minHeight: s(18) },
  pinErrorSpacer: { minHeight: s(18) },
  pinTitle: { color: '#EAE3F7', textAlign: 'center', fontSize: sf(14), lineHeight: sf(20) },
  readyContent: { justifyContent: 'flex-start', paddingTop: s(12), paddingBottom: s(12), gap: s(8) },
  small: { fontSize: sf(12), lineHeight: sf(16) },
  tool: { flex: 1, minHeight: s(58), alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2, gap: s(4), backgroundColor: '#FFFEFE', borderWidth: 1, borderColor: color.line, borderRadius: s(12) },
  toolText: { textAlign: 'center', fontSize: sf(12), lineHeight: sf(16) },
  white: { color: color.white, fontSize: sf(26), lineHeight: sf(28) },
});
