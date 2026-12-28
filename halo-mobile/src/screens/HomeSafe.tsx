import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import type { Journey } from '../api';
import { hapticSafe } from '../haptics';
import { s, sf, useResponsiveLayout } from '../layout';
import { CHRISTMAS_PALETTE, useSeasonalTheme } from '../seasonal-theme';
import { FestiveSnow, FestiveStarSparkle } from '../components/ChristmasDecor';
import { BreathingRing, StaggerIn } from '../components/Motion';
import { TravelPostcardSheet } from '../components/TravelPostcardSheet';
import { AvatarStack, Button, Dock, Icon } from '../components/ui';
import { useSession } from '../session';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const CHECK_LENGTH = 90;
const RING_LENGTH = 2 * Math.PI * 99;

const ink = '#121936';
const muted = '#565373';
const violet = '#4527E7';
const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

export function HomeSafe({ trip, onDone }: { trip: Journey; onDone: () => void }) {
  const { api, data, refresh } = useSession();
  const seasonal = useSeasonalTheme();
  const [postcardOpen, setPostcardOpen] = useState(false);
  const [postcardSent, setPostcardSent] = useState(false);
  const autoSavedRef = useRef(false);
  const { width, height, compact: layoutCompact } = useResponsiveLayout();

  useEffect(() => {
    hapticSafe();
  }, []);

  // For new users, automatically save their first 2 unique completed trips as Daybook quick chips.
  useEffect(() => {
    if (autoSavedRef.current || !api || !data) return;
    if (trip.is_checkin || trip.saved_trip) return;
    const quickTrips = data.trips.filter(t => t.quick_access !== false);
    if (quickTrips.length >= 2) return;
    autoSavedRef.current = true;
    void api
      .saveRecentJourney(trip.id)
      .then(() => refresh())
      .catch(() => {
        autoSavedRef.current = false;
      });
  }, [api, data, refresh, trip.id, trip.is_checkin, trip.saved_trip]);
  const compact = layoutCompact || height < 740;
  const room = Math.min(1.1, Math.max(0, (height - 740) / 140));
  const size = Math.min(compact ? 142 : 186 + room * 16, width * 0.52);
  const detailSpacing = { minHeight: 54 + room * 10, paddingVertical: 10 + room * 3 };
  const closedAt = trip.closed_at ?? trip.updated_at;
  const arrivedAt = clockTime(closedAt);
  const difference = Math.round((Date.parse(closedAt) - Date.parse(trip.expected_arrival_at)) / 60_000);
  const offset = Math.abs(difference);
  const arrivalRemark = difference === 0 ? 'right on time' : `${words[offset] ?? offset} ${offset === 1 ? 'minute' : 'minutes'} ${difference < 0 ? 'early' : 'late'}`;
  const duration = Math.max(0, Math.round((Date.parse(closedAt) - Date.parse(trip.started_at)) / 60_000));
  const names = trip.recipients.map(person => person.name.trim() || 'Circle member');
  const sharedWith = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  const routeShared = trip.sharing_mode === 'demo_route';
  const extraUpdates = trip.events.some(event => event.kind !== 'departed' && event.kind !== 'arrived');
  const origin = trip.saved_trip?.origin_label.trim();
  const dest = trip.saved_trip?.destination_label.trim();
  const isQuick = Boolean(trip.is_checkin);
  const isHome = !isQuick && (!dest || dest.toLowerCase() === 'home');
  const heroTitle = isQuick ? 'Checked in safe.' : isHome ? 'Home safe.' : 'Arrived safe.';
  const leftLabel = origin?.toLowerCase() === 'work' ? 'Left work' : 'Departed';

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.page, { backgroundColor: seasonal.paper }]}>
      {seasonal.isChristmas ? <FestiveSnow dense /> : null}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[
        styles.content, compact ? styles.contentCompact : { paddingTop: 22 + room * 6, gap: 16 + room * 4 },
      ]}>
        <View style={[styles.hero, { gap: 4 }]}>
          <Celebration size={size} festive={seasonal.isChristmas} accent={seasonal.accent} accentSoft={seasonal.accentSoft} />
          <Text maxFontSizeMultiplier={1.1} accessibilityRole="header" style={[styles.title, width < 350 && styles.titleNarrow]}>{heroTitle}</Text>
          <Text maxFontSizeMultiplier={1.1} style={styles.subtitle}>
            {dest && !isHome && !isQuick
              ? `You reached ${dest} at ${arrivedAt}, ${arrivalRemark}.`
              : `You arrived at ${arrivedAt}, ${arrivalRemark}.`}
          </Text>
        </View>

        <StaggerIn index={1} style={styles.actionBar}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setPostcardOpen(true)}
            style={({ pressed }) => [
              styles.actionPill,
              seasonal.isChristmas && { borderColor: seasonal.accentBorder, backgroundColor: seasonal.accentSoft },
              postcardSent && styles.actionPillSent,
              pressed && { opacity: 0.74 },
            ]}
          >
            <Icon name={postcardSent ? 'checkmark' : 'image-outline'} size={16} tint={postcardSent ? '#177365' : seasonal.isChristmas ? seasonal.accent : violet} />
            <Text maxFontSizeMultiplier={1.12} style={[styles.actionPillText, seasonal.isChristmas && { color: seasonal.accent }, postcardSent && { color: '#177365' }]}>
              {postcardSent ? 'Postcard sent' : 'Send postcard'}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/travel-pocket-check', params: { mode: 'daily' } })}
            style={({ pressed }) => [
              styles.actionPill,
              seasonal.isChristmas && { borderColor: seasonal.accentBorder, backgroundColor: seasonal.accentSoft },
              pressed && { opacity: 0.74 },
            ]}
          >
            <Icon name="checkmark-circle-outline" size={16} tint={seasonal.isChristmas ? seasonal.accent : violet} />
            <Text maxFontSizeMultiplier={1.12} style={[styles.actionPillText, seasonal.isChristmas && { color: seasonal.accent }]}>Pocket check</Text>
          </Pressable>
        </StaggerIn>

        <StaggerIn index={2} style={{ gap: 9 + room * 3 }}>
          {sharedWith ? (
            <View style={[styles.card, styles.detail, detailSpacing, width < 350 && styles.detailNarrow]}>
              <View style={styles.avatars} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                <AvatarStack names={names.slice(0, 2)} size={28} />
              </View>
              <View style={styles.copy}>
                <Text maxFontSizeMultiplier={1.1} style={styles.cardTitle}>{sharedWith} {names.length === 1 ? 'was' : 'were'} told</Text>
                <Text maxFontSizeMultiplier={1.2} style={styles.cardBody}>Arrival update sent at {arrivedAt}</Text>
              </View>
              <View style={styles.receipt}><Icon name="checkmark" size={13} tint="#177365" /></View>
            </View>
          ) : null}

          <View style={[styles.card, styles.detail, detailSpacing, width < 350 && styles.detailNarrow]}>
            <View style={[styles.privacyIcon, seasonal.isChristmas && { backgroundColor: seasonal.accentSoft }]}>
              <Icon name={routeShared ? 'checkmark' : 'lock-closed-outline'} size={17} tint={seasonal.isChristmas ? seasonal.accent : violet} />
            </View>
            <View style={styles.copy}>
              <Text maxFontSizeMultiplier={1.1} style={styles.cardTitle}>{trip.had_live_sharing ? 'Live sharing ended' : routeShared ? 'Demo route sharing ended' : 'Your live location stayed private'}</Text>
              <Text maxFontSizeMultiplier={1.2} style={styles.cardBody}>{trip.had_live_sharing ? 'Your contacts can no longer see your location.' : routeShared ? 'Your Circle can no longer view the demo route.'
                : extraUpdates || !sharedWith ? 'Live location was off for the entire trip.' : 'Only your departure and arrival were shared.'}</Text>
            </View>
          </View>

          <View style={[styles.card, styles.stats, { minHeight: 62 + room * 8, paddingVertical: 10 + room * 2 }]}>
            <Stat value={duration ? `${duration} min` : '<1 min'} label="Trip time" />
            <Stat value={clockTime(trip.started_at)} label={leftLabel} divided />
            <Stat value={arrivedAt} label="Arrived" divided />
          </View>
        </StaggerIn>
      </ScrollView>
      <Dock><Button label="Done" icon="checkmark" style={styles.done} onPress={onDone} /></Dock>
      <TravelPostcardSheet
        visible={postcardOpen}
        mode="daily"
        defaultArea={trip.saved_trip?.destination_label ?? ''}
        defaultCircleId={trip.circle_id}
        onClose={() => setPostcardOpen(false)}
        onSent={() => setPostcardSent(true)}
      />
    </SafeAreaView>
  );
}

function clockTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

function Stat({ value, label, divided }: { value: string; label: string; divided?: boolean }) {
  return (
    <View style={[styles.stat, divided && styles.statDivider]}>
      <Text maxFontSizeMultiplier={1.12} style={styles.statValue}>{value}</Text>
      <Text maxFontSizeMultiplier={1.2} style={styles.cardBody}>{label}</Text>
    </View>
  );
}

function Celebration({
  size,
  festive = false,
  accent = violet,
  accentSoft = '#E5DCF7',
}: {
  size: number;
  festive?: boolean;
  accent?: string;
  accentSoft?: string;
}) {
  const scale = useSharedValue(0.86);
  const ringProgress = useSharedValue(0);
  const checkProgress = useSharedValue(0);

  useEffect(() => {
    scale.set(withSpring(1, { damping: 14, stiffness: 180, reduceMotion: ReduceMotion.System }));
    ringProgress.set(withTiming(1, { duration: 680, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
    checkProgress.set(withDelay(220, withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System })));
  }, [checkProgress, ringProgress, scale]);

  const wrapStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const ringProps = useAnimatedProps(() => ({ strokeDashoffset: RING_LENGTH * (1 - ringProgress.get()) }));
  const checkProps = useAnimatedProps(() => ({ strokeDashoffset: CHECK_LENGTH * (1 - checkProgress.get()) }));

  const outerFill = festive ? CHRISTMAS_PALETTE.goldSoft : '#F3EEF8';
  const ringStroke = festive ? CHRISTMAS_PALETTE.gold : violet;
  const innerHalo = festive ? accentSoft : '#E5DCF7';
  const coreFill = festive ? accent : violet;
  const dotA = festive ? '#B9B2D6' : '#AD98EE';
  const dotB = festive ? CHRISTMAS_PALETTE.gold : '#B8A6F0';

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, wrapStyle]}
    >
      <BreathingRing size={size * 0.68} color={festive ? CHRISTMAS_PALETTE.gold : '#AD98EE'} duration={3600} maxScale={1.55} peakOpacity={festive ? 0.24 : 0.18} />
      {festive ? (
        <>
          <FestiveStarSparkle size={18} delay={150} style={{ position: 'absolute', top: 14, right: 16 }} />
          <FestiveStarSparkle size={13} delay={850} style={{ position: 'absolute', bottom: 26, left: 10 }} />
          <FestiveStarSparkle size={11} delay={1450} style={{ position: 'absolute', top: 38, left: 22 }} />
        </>
      ) : null}
      <Svg width={size} height={size} viewBox="0 0 256 256" aria-hidden>
        <Circle cx={128} cy={128} r={128} fill={outerFill} />
        <AnimatedCircle
          cx={128} cy={128} r={99} fill="none" stroke={ringStroke} strokeWidth={5}
          strokeDasharray={RING_LENGTH} animatedProps={ringProps}
          strokeLinecap="round" transform="rotate(-90 128 128)"
        />
        <Circle cx={128} cy={128} r={84} fill={innerHalo} />
        <Circle cx={128} cy={128} r={55} fill={coreFill} />
        <AnimatedPath
          d="m102 130 18 18 34-38" fill="none" stroke="white" strokeWidth={8}
          strokeLinecap="round" strokeLinejoin="round"
          strokeDasharray={CHECK_LENGTH} animatedProps={checkProps}
        />
        <Circle cx={34} cy={55} r={4.5} fill={dotA} />
        <Circle cx={230} cy={68} r={3.5} fill={dotB} />
        <Circle cx={17} cy={179} r={3.5} fill={dotB} />
        <Circle cx={241} cy={170} r={5.5} fill={dotA} />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FCF9F7' },
  content: { paddingHorizontal: s(22), paddingBottom: s(24) },
  contentCompact: { paddingTop: s(16), paddingBottom: s(14), gap: s(14) },
  hero: { alignItems: 'center' },
  title: { color: ink, fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(42), lineHeight: sf(48), letterSpacing: -1.4, textAlign: 'center' },
  titleNarrow: { fontSize: sf(38), lineHeight: sf(44) },
  subtitle: { color: muted, fontFamily: 'DMSans_400Regular', fontSize: sf(14.5), lineHeight: sf(20), textAlign: 'center' },
  actionBar: { flexDirection: 'row', gap: s(10) },
  actionPill: {
    flex: 1,
    minHeight: s(46),
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#DFD2F2',
    backgroundColor: '#F3ECFB',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(7),
    paddingHorizontal: s(12),
  },
  actionPillSent: { borderColor: '#C5E1D3', backgroundColor: '#E8F4EE' },
  actionPillText: { color: violet, fontFamily: 'DMSans_700Bold', fontSize: sf(13.5) },
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#ECE5F2', borderRadius: s(18) },
  detail: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: s(14), gap: s(10) },
  detailNarrow: { paddingHorizontal: s(10), gap: s(8) },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  cardTitle: { color: ink, fontFamily: 'DMSans_700Bold', fontSize: sf(14), lineHeight: sf(19) },
  cardBody: { color: muted, fontFamily: 'DMSans_400Regular', fontSize: sf(12), lineHeight: sf(16) },
  avatars: { flexShrink: 0 },
  receipt: { width: s(24), height: s(24), borderRadius: s(12), backgroundColor: '#E0F2EB', alignItems: 'center', justifyContent: 'center' },
  privacyIcon: { width: s(33), height: s(33), borderRadius: s(17), backgroundColor: '#EEE8FC', alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', alignItems: 'stretch' },
  stat: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: s(3) },
  statDivider: { borderLeftWidth: 1, borderLeftColor: '#EEE9F4' },
  statValue: { color: ink, fontFamily: 'DMSans_700Bold', fontSize: sf(18), lineHeight: sf(24), fontVariant: ['tabular-nums'] },
  done: { minHeight: s(55), borderRadius: s(16), backgroundColor: violet },
});
