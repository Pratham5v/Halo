import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, Icon, Quiet, Strong, color } from './ui';

import { s, sf } from '../layout';
type Phase = 'setup' | 'waiting' | 'ringing' | 'connected';

const PRESET_CALLERS = ['Mom', 'Dad', 'Riya', 'Dev', 'Home'];
const DELAYS = [
  { seconds: 0, label: 'Now' },
  { seconds: 10, label: '10 sec' },
  { seconds: 30, label: '30 sec' },
] as const;

function callerKey(userId: number) {
  return `halo.fake-call-caller.${userId}`;
}

async function readSavedCaller(userId: number): Promise<string> {
  try {
    const raw =
      Platform.OS === 'web'
        ? globalThis.localStorage?.getItem(callerKey(userId))
        : await SecureStore.getItemAsync(callerKey(userId));
    return raw && raw.trim() ? raw.trim() : 'Mom';
  } catch {
    return 'Mom';
  }
}

async function writeSavedCaller(userId: number, name: string): Promise<void> {
  const clean = name.trim() || 'Mom';
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(callerKey(userId), clean);
    else await SecureStore.setItemAsync(callerKey(userId), clean);
  } catch {
    // Non-blocking.
  }
}

function formatCallDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function FakeCallFlow({
  userId,
  suggestedNames,
  onClose,
}: {
  userId?: number;
  suggestedNames: string[];
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>('setup');
  const [callerName, setCallerName] = useState('Mom');
  const [delaySeconds, setDelaySeconds] = useState<0 | 10 | 30>(10);
  const [remaining, setRemaining] = useState(0);
  const [callSeconds, setCallSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false);
  const [pulse] = useState(() => new Animated.Value(0));
  const waitTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const callTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const callerOptions = [
    ...new Set([...suggestedNames.filter(Boolean).slice(0, 3), ...PRESET_CALLERS]),
  ].slice(0, 5);

  useEffect(() => {
    let active = true;
    if (userId === undefined) return;
    void readSavedCaller(userId).then(saved => {
      if (active) setCallerName(saved);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    return () => {
      if (waitTimer.current) clearInterval(waitTimer.current);
      if (callTimer.current) clearInterval(callTimer.current);
      if (Platform.OS !== 'web') Vibration.cancel();
    };
  }, []);

  useEffect(() => {
    if (phase !== 'ringing') {
      if (Platform.OS !== 'web') Vibration.cancel();
      return;
    }
    if (Platform.OS !== 'web') {
      Vibration.vibrate([0, 700, 500, 700, 1200], true);
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 950, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 950, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
      if (Platform.OS !== 'web') Vibration.cancel();
    };
  }, [phase, pulse]);

  useEffect(() => {
    if (phase !== 'connected') return;
    callTimer.current = setInterval(() => {
      setCallSeconds(s => s + 1);
    }, 1000);
    return () => {
      if (callTimer.current) clearInterval(callTimer.current);
    };
  }, [phase]);

  const startCall = async () => {
    const clean = callerName.trim() || 'Mom';
    setCallerName(clean);
    if (userId !== undefined) void writeSavedCaller(userId, clean);
    if (delaySeconds === 0) {
      setPhase('ringing');
      return;
    }
    setRemaining(delaySeconds);
    setPhase('waiting');
    if (waitTimer.current) clearInterval(waitTimer.current);
    waitTimer.current = setInterval(() => {
      setRemaining(prev => {
        if (prev <= 1) {
          if (waitTimer.current) clearInterval(waitTimer.current);
          setPhase('ringing');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const endOrCancel = () => {
    if (waitTimer.current) clearInterval(waitTimer.current);
    if (callTimer.current) clearInterval(callTimer.current);
    if (Platform.OS !== 'web') Vibration.cancel();
    onClose();
  };

  if (phase === 'setup') {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={styles.setupPage}>
        <View style={styles.setupTop}>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close fake call"
            style={styles.backBtn}
          >
            <Icon name="chevron-back" size={20} tint={color.ink} />
          </Pressable>
          <Text maxFontSizeMultiplier={1.12} style={styles.setupTag}>FAKE CALL</Text>
          <View style={styles.backSpacer} />
        </View>

        <View style={styles.setupBody}>
          <Text maxFontSizeMultiplier={1.1} style={styles.setupTitle}>Set up a quick exit call.</Text>
          <Quiet style={styles.setupSub}>
            Choose who appears on screen and when it starts ringing so you can slip your phone away.
          </Quiet>

          <View style={styles.fieldGroup}>
            <Text maxFontSizeMultiplier={1.12} style={styles.label}>CALLER NAME</Text>
            <TextInput
              value={callerName}
              onChangeText={setCallerName}
              placeholder="Mom"
              placeholderTextColor={color.muted}
              maxLength={32}
              style={styles.input}
            />
            <View style={styles.chipRow}>
              {callerOptions.map(name => {
                const selected = callerName.trim() === name;
                return (
                  <Pressable
                    key={name}
                    onPress={() => setCallerName(name)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    <Text maxFontSizeMultiplier={1.12} style={[styles.chipText, selected && styles.chipTextSelected]}>
                      {name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text maxFontSizeMultiplier={1.12} style={styles.label}>RING IN</Text>
            <View style={styles.delayRow}>
              {DELAYS.map(option => {
                const selected = delaySeconds === option.seconds;
                return (
                  <Pressable
                    key={option.seconds}
                    onPress={() => setDelaySeconds(option.seconds)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={[styles.delayBtn, selected && styles.delayBtnSelected]}
                  >
                    <Strong
                      style={
                        selected
                          ? { fontSize: 14, color: color.violet }
                          : { fontSize: 14, color: color.ink }
                      }
                    >
                      {option.label}
                    </Strong>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>

        <View style={styles.setupFooter}>
          <Pressable
            onPress={() => void startCall()}
            accessibilityRole="button"
            style={({ pressed }) => [styles.startBtn, pressed && { opacity: 0.85 }]}
          >
            <Icon name="call-outline" size={18} tint={color.white} />
            <Strong style={styles.startText}>
              {delaySeconds === 0 ? 'Ring now' : `Start ${delaySeconds}s timer`}
            </Strong>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (phase === 'waiting') {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={styles.callPage}>
        <View style={styles.waitingBody}>
          <Text maxFontSizeMultiplier={1.12} style={styles.callEyebrow}>GET READY</Text>
          <Text maxFontSizeMultiplier={1.12} style={styles.waitingCount}>{remaining}</Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.waitingSub}>
            Incoming call from {callerName.trim() || 'Mom'} in {remaining}s
          </Text>
          <Pressable
            onPress={() => {
              if (waitTimer.current) clearInterval(waitTimer.current);
              setPhase('ringing');
            }}
            accessibilityRole="button"
            style={styles.ringNowLink}
          >
            <Text maxFontSizeMultiplier={1.2} style={styles.ringNowText}>Ring now instead</Text>
          </Pressable>
        </View>
        <Pressable
          onPress={endOrCancel}
          accessibilityRole="button"
          style={styles.cancelWaitBtn}
        >
          <Strong style={{ color: '#EAE3F7', fontSize: 15 }}>Cancel</Strong>
        </Pressable>
      </SafeAreaView>
    );
  }

  const displayName = callerName.trim() || 'Mom';
  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.38] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] });

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.callPage}>
      <View style={styles.callHeader}>
        <Text maxFontSizeMultiplier={1.12} style={styles.callEyebrow}>
          {phase === 'ringing' ? 'INCOMING CALL' : formatCallDuration(callSeconds)}
        </Text>
        <Text maxFontSizeMultiplier={1.1} style={styles.callerTitle}>{displayName}</Text>
        <Text maxFontSizeMultiplier={1.2} style={styles.callerSub}>Mobile</Text>
      </View>

      <View style={styles.avatarStage}>
        {phase === 'ringing' ? (
          <Animated.View
            style={[
              styles.pulseRing,
              { transform: [{ scale: ringScale }], opacity: ringOpacity },
            ]}
          />
        ) : null}
        <Avatar name={displayName} size={96} />
      </View>

      {phase === 'ringing' ? (
        <View style={styles.ringActions}>
          <View style={styles.actionSlot}>
            <Pressable
              onPress={endOrCancel}
              accessibilityRole="button"
              accessibilityLabel="Decline call"
              style={[styles.circleBtn, styles.declineBtn]}
            >
              <View style={{ transform: [{ rotate: '135deg' }] }}>
                <Icon name="call-outline" size={26} tint={color.white} />
              </View>
            </Pressable>
            <Text maxFontSizeMultiplier={1.12} style={styles.actionLabel}>Decline</Text>
          </View>

          <View style={styles.actionSlot}>
            <Pressable
              onPress={() => {
                setCallSeconds(0);
                setPhase('connected');
              }}
              accessibilityRole="button"
              accessibilityLabel="Answer call"
              style={[styles.circleBtn, styles.answerBtn]}
            >
              <Icon name="call-outline" size={26} tint={color.white} />
            </Pressable>
            <Text maxFontSizeMultiplier={1.12} style={styles.actionLabel}>Answer</Text>
          </View>
        </View>
      ) : (
        <View style={styles.connectedWrap}>
          <View style={styles.connectedTools}>
            <Pressable
              onPress={() => setMuted(m => !m)}
              accessibilityRole="button"
              style={[styles.toolCircle, muted && styles.toolCircleOn]}
            >
              <Icon
                name="microphone-outline"
                size={22}
                tint={muted ? '#1A1736' : '#EAE3F7'}
              />
            </Pressable>
            <Pressable
              onPress={() => setSpeaker(s => !s)}
              accessibilityRole="button"
              style={[styles.toolCircle, speaker && styles.toolCircleOn]}
            >
              <Icon
                name="radio-wave"
                size={22}
                tint={speaker ? '#1A1736' : '#EAE3F7'}
              />
            </Pressable>
          </View>

          <Pressable
            onPress={endOrCancel}
            accessibilityRole="button"
            accessibilityLabel="End call"
            style={[styles.circleBtn, styles.declineBtn]}
          >
            <View style={{ transform: [{ rotate: '135deg' }] }}>
              <Icon name="call-outline" size={26} tint={color.white} />
            </View>
          </Pressable>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  setupPage: { flex: 1, backgroundColor: '#FFF9F6', paddingHorizontal: s(22), paddingVertical: s(12) },
  setupTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backBtn: {
    width: s(42),
    height: s(42),
    borderRadius: s(21),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backSpacer: { width: s(42) },
  setupTag: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.4,
    color: color.muted,
  },
  setupBody: { flex: 1, justifyContent: 'center', gap: s(18) },
  setupTitle: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(34),
    lineHeight: sf(38),
    letterSpacing: -0.9,
    color: color.ink,
  },
  setupSub: { fontSize: sf(14.5), lineHeight: sf(21) },
  fieldGroup: { gap: s(10) },
  label: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1,
    color: color.muted,
  },
  input: {
    minHeight: s(50),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(15),
    paddingHorizontal: s(16),
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(16),
    color: color.ink,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: s(8) },
  chip: {
    paddingHorizontal: s(13),
    paddingVertical: s(8),
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
  },
  chipSelected: { backgroundColor: color.violet, borderColor: color.violet },
  chipText: { fontFamily: 'DMSans_700Bold', fontSize: sf(13), color: color.ink },
  chipTextSelected: { color: color.white },
  delayRow: { flexDirection: 'row', gap: s(9) },
  delayBtn: {
    flex: 1,
    minHeight: s(46),
    borderRadius: s(14),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  delayBtnSelected: { backgroundColor: '#EEE6FA', borderColor: color.violet },
  setupFooter: { paddingBottom: s(6) },
  startBtn: {
    minHeight: s(54),
    borderRadius: s(16),
    backgroundColor: '#1A1736',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
  },
  startText: { color: color.white, fontSize: sf(15.5) },
  callPage: {
    flex: 1,
    backgroundColor: '#141225',
    paddingHorizontal: s(28),
    paddingVertical: s(32),
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  waitingBody: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: s(14) },
  waitingCount: {
    fontFamily: 'PlayfairDisplay_800ExtraBold',
    fontSize: sf(82),
    lineHeight: sf(90),
    color: color.white,
  },
  waitingSub: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(15),
    color: '#CFC6E8',
    textAlign: 'center',
  },
  ringNowLink: { marginTop: s(8), paddingVertical: s(8), paddingHorizontal: s(14) },
  ringNowText: { fontFamily: 'DMSans_700Bold', fontSize: sf(14), color: '#9D8AE0' },
  cancelWaitBtn: {
    minHeight: s(48),
    width: '100%',
    borderRadius: s(15),
    borderWidth: 1,
    borderColor: '#3A3260',
    alignItems: 'center',
    justifyContent: 'center',
  },
  callHeader: { alignItems: 'center', gap: s(6), marginTop: s(18) },
  callEyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
    letterSpacing: 1.8,
    color: '#A99EC9',
  },
  callerTitle: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(42),
    lineHeight: sf(48),
    color: color.white,
    letterSpacing: -0.6,
  },
  callerSub: { fontFamily: 'DMSans_400Regular', fontSize: sf(15), color: '#B8ADD4' },
  avatarStage: {
    width: s(150),
    height: s(150),
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: s(110),
    height: s(110),
    borderRadius: s(55),
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  ringActions: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingBottom: s(16),
  },
  actionSlot: { alignItems: 'center', gap: s(10) },
  circleBtn: {
    width: s(72),
    height: s(72),
    borderRadius: s(36),
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineBtn: { backgroundColor: '#C23828' },
  answerBtn: { backgroundColor: '#1E8A5C' },
  actionLabel: { fontFamily: 'DMSans_700Bold', fontSize: sf(13), color: '#EAE3F7' },
  connectedWrap: { alignItems: 'center', gap: s(28), paddingBottom: s(12) },
  connectedTools: { flexDirection: 'row', gap: s(26) },
  toolCircle: {
    width: s(58),
    height: s(58),
    borderRadius: s(29),
    borderWidth: 1,
    borderColor: '#3E3762',
    backgroundColor: '#252040',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolCircleOn: { backgroundColor: '#F5EAF9', borderColor: '#F5EAF9' },
});
