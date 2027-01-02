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

export function ActivatingBreathView({ sent, title, subtitle, names = [] }: { sent: boolean; title: string; subtitle: string; names?: string[] }) {
  const sealScale = useSharedValue(0.92);
  const textFade = useSharedValue(0);

  useEffect(() => {
    textFade.set(0);
    textFade.set(withTiming(1, { duration: 400, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
    sealScale.set(withTiming(sent ? 1.05 : 0.97, { duration: 380, easing: Easing.out(Easing.back(1.5)), reduceMotion: ReduceMotion.System }));
  }, [sent, sealScale, textFade]);

  const sealStyle = useAnimatedStyle(() => ({
    transform: [{ scale: sealScale.get() }],
  }));
  const textStyle = useAnimatedStyle(() => ({
    opacity: textFade.get(),
    transform: [{ translateY: 8 * (1 - textFade.get()) }],
  }));

  return (
    <View style={styles.transitionCanvas}>
      <View style={styles.transitionSealStage}>
        <BreathingRing size={s(112)} color={BRICK} duration={1900} delay={0} maxScale={1.58} peakOpacity={0.18} active />
        <BreathingRing size={s(112)} color={CORAL} duration={1900} delay={950} maxScale={1.52} peakOpacity={0.16} active />
        <Animated.View style={[styles.activatingSealOuter, sealStyle]}>
          <View style={styles.activatingSealInner}>
            {sent ? (
              <Icon name="radio-wave" size={34} tint={BRICK} />
            ) : (
              <ActivityIndicator size="large" color={BRICK} />
            )}
          </View>
        </Animated.View>
      </View>

      <Animated.View style={[styles.transitionCopyWrap, textStyle]}>
        <View style={styles.transitionEyebrowRed}>
          <View style={styles.transitionDotRed} />
          <Strong style={styles.transitionEyebrowRedText}>{sent ? 'SOS ACTIVE' : 'SENDING SOS'}</Strong>
        </View>
        <Text maxFontSizeMultiplier={1.1} style={styles.transitionTitle}>{title}</Text>
        <View style={styles.transitionPillRed}>
          {names.length ? (
            <View style={styles.transitionAvatars}>
              {names.slice(0, 3).map((n, i) => (
                <View key={`${n}-${i}`} style={[styles.transitionAvatarDot, i > 0 && { marginLeft: s(-6) }]}>
                  <Text maxFontSizeMultiplier={1} style={styles.transitionAvatarText}>{n.slice(0, 1).toUpperCase()}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <Copy style={styles.transitionPillRedText}>{subtitle}</Copy>
        </View>
      </Animated.View>
    </View>
  );
}

export function ClosingBreathView({ notified, title, subtitle, names = [] }: { notified: boolean; title: string; subtitle: string; names?: string[] }) {
  const sealScale = useSharedValue(0.92);
  const textFade = useSharedValue(0);

  useEffect(() => {
    textFade.set(0);
    textFade.set(withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
    sealScale.set(withTiming(notified ? 1.05 : 0.97, { duration: 380, easing: Easing.out(Easing.back(1.5)), reduceMotion: ReduceMotion.System }));
  }, [notified, sealScale, textFade]);

  const sealStyle = useAnimatedStyle(() => ({
    transform: [{ scale: sealScale.get() }],
  }));
  const textStyle = useAnimatedStyle(() => ({
    opacity: textFade.get(),
    transform: [{ translateY: 8 * (1 - textFade.get()) }],
  }));

  return (
    <View style={styles.transitionCanvas}>
      <View style={styles.transitionSealStage}>
        <BreathingRing size={s(112)} color="#167262" duration={2200} delay={0} maxScale={1.58} peakOpacity={0.18} active />
        <BreathingRing size={s(112)} color="#48C9A9" duration={2200} delay={1100} maxScale={1.5} peakOpacity={0.14} active />
        <Animated.View style={[styles.closingSealOuter, sealStyle]}>
          <View style={styles.closingSealInner}>
            {notified ? (
              <Icon name="checkmark" size={36} tint="#167262" />
            ) : (
              <ActivityIndicator size="large" color="#167262" />
            )}
          </View>
        </Animated.View>
      </View>

      <Animated.View style={[styles.transitionCopyWrap, textStyle]}>
        <View style={styles.transitionEyebrowSafe}>
          <View style={styles.transitionDotSafe} />
          <Strong style={styles.transitionEyebrowSafeText}>{notified ? 'ALERT CLOSED' : 'CLOSING ALERT'}</Strong>
        </View>
        <Text maxFontSizeMultiplier={1.1} style={styles.transitionTitle}>{title}</Text>
        <View style={styles.transitionPillSafe}>
          {names.length ? (
            <View style={styles.transitionAvatars}>
              {names.slice(0, 3).map((n, i) => (
                <View key={`${n}-${i}`} style={[styles.transitionAvatarDotSafe, i > 0 && { marginLeft: s(-6) }]}>
                  <Text maxFontSizeMultiplier={1} style={styles.transitionAvatarText}>{n.slice(0, 1).toUpperCase()}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <Copy style={styles.transitionPillSafeText}>{subtitle}</Copy>
        </View>
      </Animated.View>
    </View>
  );
}

const DIAL_TICKS = Array.from({ length: 12 }, (_, i) => i * 30);

export function Countdown({
  remaining,
  fraction,
  busy,
  failed,
  compact = false,
}: {
  remaining: number;
  fraction: number;
  busy: boolean;
  failed: boolean;
  compact?: boolean;
}) {
  const clamped = Math.max(0, Math.min(1, fraction));
  if (compact) {
    const c = 2 * Math.PI * 24;
    return (
      <View style={styles.countdownCompact} accessibilityLabel={busy ? 'Sending SOS' : failed ? 'SOS could not be sent' : `${remaining} seconds`}>
        <Svg viewBox="0 0 56 56" width="100%" height="100%" style={StyleSheet.absoluteFill} aria-hidden>
          <Circle cx="28" cy="28" r="27" fill="#FAEDE9" />
          <Circle cx="28" cy="28" r="24" stroke="#F0D0CA" strokeWidth="3.5" fill="none" />
          <Circle
            cx="28"
            cy="28"
            r="24"
            stroke={BRICK}
            strokeWidth="3.5"
            fill="none"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - clamped)}
            transform="rotate(-90 28 28)"
          />
        </Svg>
        {busy ? (
          <ActivityIndicator size="small" color={BRICK} />
        ) : (
          <Text maxFontSizeMultiplier={1.05} style={[styles.countCompactNum, failed && { color: BRICK }]}>
            {failed ? '!' : remaining}
          </Text>
        )}
      </View>
    );
  }

  const size = s(224);
  const radius = 94;
  const circumference = 2 * Math.PI * radius;
  return (
    <View style={[styles.countdown, { width: size, height: size }]} accessibilityLabel={busy ? 'Sending SOS' : failed ? 'SOS could not be sent' : `${remaining} seconds`}>
      <BreathingRing size={size * 0.86} color={BRICK} duration={2000} delay={0} maxScale={1.24} peakOpacity={0.14} active={!busy && !failed} />
      <BreathingRing size={size * 0.86} color={CORAL} duration={2000} delay={1000} maxScale={1.18} peakOpacity={0.16} active={!busy && !failed} />
      <Svg viewBox="0 0 220 220" width="100%" height="100%" style={StyleSheet.absoluteFill} aria-hidden>
        <Circle cx="110" cy="110" r="108" fill="#FCEEEA" />
        {DIAL_TICKS.map(deg => (
          <Path
            key={deg}
            d="M110 8v6"
            stroke={deg % 90 === 0 ? '#E0B5AC' : '#EED1CB'}
            strokeWidth={deg % 90 === 0 ? 2 : 1.5}
            strokeLinecap="round"
            transform={`rotate(${deg} 110 110)`}
          />
        ))}
        <Circle cx="110" cy="110" r={radius} stroke="#F1D5CF" strokeWidth="7" fill="none" />
        <Circle
          cx="110"
          cy="110"
          r={radius}
          stroke={BRICK}
          strokeWidth="7"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped)}
          transform="rotate(-90 110 110)"
        />
      </Svg>
      <View style={styles.dialInner}>
        {busy ? (
          <ActivityIndicator size="large" color={BRICK} />
        ) : (
          <Text maxFontSizeMultiplier={1.08} style={[styles.countNumber, failed && { color: BRICK }]}>
            {failed ? '!' : remaining}
          </Text>
        )}
        <Quiet style={styles.countCaption}>
          {busy ? 'SENDING' : failed ? 'RETRY' : 'SECONDS'}
        </Quiet>
      </View>
    </View>
  );
}

const KEYPAD_KEYS: readonly { key: string; sub?: string }[] = [
  { key: '1' }, { key: '2', sub: 'ABC' }, { key: '3', sub: 'DEF' },
  { key: '4', sub: 'GHI' }, { key: '5', sub: 'JKL' }, { key: '6', sub: 'MNO' },
  { key: '7', sub: 'PQRS' }, { key: '8', sub: 'TUV' }, { key: '9', sub: 'WXYZ' },
  { key: '' }, { key: '0', sub: '+' }, { key: 'delete' },
];

export function Keypad({
  digits,
  error,
  onDigit,
  prompt,
  light = false,
  accent = 'violet',
}: {
  digits: string;
  error: string;
  onDigit: (key: string) => void;
  prompt: string;
  light?: boolean;
  accent?: 'violet' | 'red' | 'emerald';
}) {
  const { width, height } = useWindowDimensions();
  const compact = width < 360 || height < 700;
  const keySize = compact ? 60 : 70;
  const gap = compact ? 12 : 16;
  const gridWidth = keySize * 3 + gap * 2;
  const tap = (key: string) => {
    if (Platform.OS !== 'web') Vibration.vibrate(12);
    onDigit(key);
  };
  const dotFill = accent === 'emerald' ? '#167262' : accent === 'red' ? BRICK : color.ink;

  return <View style={styles.pin}>
    {prompt ? <Strong style={light ? styles.pinTitleLight : styles.pinTitle}>{prompt}</Strong> : null}
    <View style={styles.dots} accessibilityLabel={`${digits.length} of 4 digits entered`}>
      {Array.from({ length: 4 }, (_, index) => (
        <View
          key={index}
          style={[
            light ? styles.dotLight : styles.dot,
            error && styles.dotError,
            index < digits.length && (
              error
                ? styles.dotErrorOn
                : light
                  ? { backgroundColor: dotFill, borderColor: dotFill }
                  : styles.dotOn
            ),
          ]}
        />
      ))}
    </View>
    {error ? <Quiet style={light ? styles.pinErrorLight : styles.pinError}>{error}</Quiet> : <View style={styles.pinErrorSpacer} />}
    <View style={[styles.keys, { width: gridWidth, gap }]}>
      {KEYPAD_KEYS.map(({ key, sub }) => key ? (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityLabel={key === 'delete' ? 'Delete digit' : key}
          onPress={() => tap(key)}
          style={({ pressed }) => [
            light ? styles.keyLight : styles.key,
            { width: keySize, height: keySize, borderRadius: keySize / 2 },
            key === 'delete' && styles.keyClear,
            pressed && (key === 'delete' ? styles.dim : light ? styles.keyLightPressed : styles.keyPressed),
          ]}
        >
          {key === 'delete' ? (
            <Svg width={24} height={24} viewBox="0 0 24 24" aria-hidden>
              <Path
                d="M9 6h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-6-6 6-6Zm3.5 3.5 5 5m0-5-5 5"
                stroke={light ? color.ink : '#F2E6F7'}
                strokeWidth={1.8}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          ) : (
            <>
              <Text maxFontSizeMultiplier={1.12} style={[light ? styles.keyTextLight : styles.keyText, compact && { fontSize: 24, lineHeight: 28 }]}>{key}</Text>
              {sub ? <Text maxFontSizeMultiplier={1.12} style={light ? styles.keySubLight : styles.keySub}>{sub}</Text> : null}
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
  activatingSealInner: { width: s(82), height: s(82), borderRadius: s(41), backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: '#F3D4CD', alignItems: 'center', justifyContent: 'center', boxShadow: '0 10px 26px rgba(174, 48, 29, 0.14)' },
  activatingSealOuter: { width: s(112), height: s(112), borderRadius: s(56), backgroundColor: 'rgba(247, 217, 210, 0.55)', borderWidth: 1, borderColor: '#ECC7BF', alignItems: 'center', justifyContent: 'center' },
  close: { width: s(44), height: s(44), borderRadius: s(22), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFEFE', alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center' },
  closeDark: { backgroundColor: '#2C2549', borderColor: '#45395F' },
  closeText: { color: INK, fontSize: sf(26), lineHeight: sf(28) },
  closingSealInner: { width: s(82), height: s(82), borderRadius: s(41), backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: '#CFE6DA', alignItems: 'center', justifyContent: 'center', boxShadow: '0 10px 26px rgba(22, 114, 98, 0.14)' },
  closingSealOuter: { width: s(112), height: s(112), borderRadius: s(56), backgroundColor: 'rgba(216, 239, 226, 0.72)', borderWidth: 1, borderColor: '#C5E2D2', alignItems: 'center', justifyContent: 'center' },
  transitionCanvas: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: s(28), paddingHorizontal: s(24) },
  transitionSealStage: { width: s(156), height: s(156), alignItems: 'center', justifyContent: 'center' },
  transitionCopyWrap: { alignItems: 'center', gap: s(12) },
  transitionEyebrowRed: { flexDirection: 'row', alignItems: 'center', gap: s(6), backgroundColor: '#FBECE8', borderWidth: 1, borderColor: '#EED0C9', borderRadius: 999, paddingHorizontal: s(11), paddingVertical: s(5) },
  transitionDotRed: { width: 6, height: 6, borderRadius: 3, backgroundColor: BRICK },
  transitionEyebrowRedText: { color: BRICK, fontSize: sf(11), letterSpacing: 1 },
  transitionEyebrowSafe: { flexDirection: 'row', alignItems: 'center', gap: s(6), backgroundColor: '#E7F5ED', borderWidth: 1, borderColor: '#C6E3D3', borderRadius: 999, paddingHorizontal: s(11), paddingVertical: s(5) },
  transitionDotSafe: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#167262' },
  transitionEyebrowSafeText: { color: '#146353', fontSize: sf(11), letterSpacing: 1 },
  transitionTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(34), lineHeight: sf(40), letterSpacing: -0.9, color: color.ink, textAlign: 'center' },
  transitionPillRed: { flexDirection: 'row', alignItems: 'center', gap: s(8), backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: '#ECE0E6', borderRadius: 999, paddingHorizontal: s(14), paddingVertical: s(8), boxShadow: '0 4px 12px rgba(48, 19, 51, 0.04)' },
  transitionPillRedText: { color: color.muted, fontSize: sf(13.5), lineHeight: sf(18), textAlign: 'center' },
  transitionPillSafe: { flexDirection: 'row', alignItems: 'center', gap: s(8), backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: '#DAEBE1', borderRadius: 999, paddingHorizontal: s(14), paddingVertical: s(8), boxShadow: '0 4px 12px rgba(22, 114, 98, 0.05)' },
  transitionPillSafeText: { color: '#2F6658', fontSize: sf(13.5), lineHeight: sf(18), textAlign: 'center' },
  transitionAvatars: { flexDirection: 'row', alignItems: 'center' },
  transitionAvatarDot: { width: s(22), height: s(22), borderRadius: s(11), backgroundColor: color.ink, borderWidth: 1.5, borderColor: '#FFFCFA', alignItems: 'center', justifyContent: 'center' },
  transitionAvatarDotSafe: { width: s(22), height: s(22), borderRadius: s(11), backgroundColor: '#167262', borderWidth: 1.5, borderColor: '#FFFCFA', alignItems: 'center', justifyContent: 'center' },
  transitionAvatarText: { color: color.white, fontSize: sf(10), fontFamily: 'DMSans_700Bold' },
  compactContent: { justifyContent: 'flex-start', gap: s(12) },
  content: { flexGrow: 1, justifyContent: 'space-between', gap: s(12), paddingHorizontal: s(20), paddingTop: s(14), paddingBottom: s(16) },
  contentWithFooter: { paddingBottom: s(18) },
  dialInner: {
    width: s(156),
    height: s(156),
    borderRadius: s(78),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: '#F2E3DF',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(2),
    boxShadow: '0 14px 32px rgba(174, 48, 29, 0.1)',
  },
  countNumber: { fontFamily: 'PlayfairDisplay_800ExtraBold', color: color.ink, fontSize: sf(70), lineHeight: sf(74), fontVariant: ['tabular-nums'] },
  countCaption: { color: color.muted, fontSize: sf(10.5), letterSpacing: 1.6, fontFamily: 'DMSans_700Bold' },
  countdown: { alignItems: 'center', justifyContent: 'center' },
  countdownCompact: { width: s(56), height: s(56), alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  countCompactNum: { fontFamily: 'PlayfairDisplay_800ExtraBold', color: color.ink, fontSize: sf(22), lineHeight: sf(25), fontVariant: ['tabular-nums'] },
  dark: { backgroundColor: INK },
  darkCopy: { color: '#F2E8F9', textAlign: 'center', fontSize: sf(14), lineHeight: sf(19) },
  dim: { opacity: 0.65 },
  dot: { width: s(14), height: s(14), borderRadius: s(7), borderWidth: 1.5, borderColor: '#9E93BD', backgroundColor: 'transparent' },
  dotLight: { width: s(13), height: s(13), borderRadius: s(6.5), borderWidth: 1.5, borderColor: '#CABAD0', backgroundColor: 'transparent' },
  dotError: { borderColor: BRICK },
  dotErrorOn: { backgroundColor: BRICK, borderColor: BRICK },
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
  keyLight: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: '#E8DCE9',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 2px 8px rgba(48, 19, 51, 0.04)',
  },
  keyClear: { backgroundColor: 'transparent', borderWidth: 0, boxShadow: 'none' },
  keyPressed: { backgroundColor: '#3B326B', borderColor: '#6759A8', transform: [{ scale: 0.96 }] },
  keyLightPressed: { backgroundColor: color.lilac, borderColor: '#D0BDE8', transform: [{ scale: 0.96 }] },
  keySub: { fontFamily: 'DMSans_700Bold', color: '#9E93BD', fontSize: sf(9), lineHeight: sf(11), letterSpacing: 1.4, marginTop: 1 },
  keySubLight: { fontFamily: 'DMSans_700Bold', color: '#8A7691', fontSize: sf(9), lineHeight: sf(11), letterSpacing: 1.4, marginTop: 1 },
  keyText: { fontFamily: 'DMSans_400Regular', color: color.white, fontSize: sf(28), lineHeight: sf(32) },
  keyTextLight: { fontFamily: 'DMSans_400Regular', color: color.ink, fontSize: sf(27), lineHeight: sf(31) },
  keys: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  map: { minHeight: s(132), borderRadius: s(18), overflow: 'hidden', justifyContent: 'flex-end', padding: s(10) },
  mapPill: { flexDirection: 'row', alignItems: 'center', gap: s(6), alignSelf: 'flex-start', paddingHorizontal: s(10), paddingVertical: s(6), borderRadius: s(20), backgroundColor: '#FFFEFE' },
  page: { flex: 1, backgroundColor: PAPER },
  pin: { alignItems: 'center', gap: s(10) },
  pinError: { color: CORAL, textAlign: 'center', fontSize: sf(13), lineHeight: sf(18), minHeight: s(18) },
  pinErrorLight: { color: BRICK, textAlign: 'center', fontSize: sf(13), lineHeight: sf(18), minHeight: s(18) },
  pinErrorSpacer: { minHeight: s(18) },
  pinTitle: { color: '#EAE3F7', textAlign: 'center', fontSize: sf(14), lineHeight: sf(20) },
  pinTitleLight: { color: color.muted, textAlign: 'center', fontSize: sf(13.5), lineHeight: sf(19) },
  readyContent: { justifyContent: 'flex-start', paddingTop: s(12), paddingBottom: s(12), gap: s(8) },
  small: { fontSize: sf(12), lineHeight: sf(16) },
  tool: { flex: 1, minHeight: s(58), alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2, gap: s(4), backgroundColor: '#FFFEFE', borderWidth: 1, borderColor: color.line, borderRadius: s(12) },
  toolText: { textAlign: 'center', fontSize: sf(12), lineHeight: sf(16) },
  white: { color: color.white, fontSize: sf(26), lineHeight: sf(28) },
});
