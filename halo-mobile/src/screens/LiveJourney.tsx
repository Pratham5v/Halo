import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useFocusEffect } from 'expo-router';
import { requireOptionalNativeModule } from 'expo';
import { ActivityIndicator, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Line } from 'react-native-svg';
import Animated, { cancelAnimation, Easing, ReduceMotion, useAnimatedProps, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import type { Journey } from '../api';
import { hapticSafe, hapticStart, hapticTap } from '../haptics';
import { fromJourney, shareTripContent, useJourneyScreenshotListener } from '../journey-share';
import { FONT_SCALE, s, sf, useResponsiveLayout } from '../layout';
import { useSeasonalTheme } from '../seasonal-theme';
import { formatTime, useSession } from '../session';
import { FloatingSOS } from '../components/FloatingSOS';
import { BreathingDot } from '../components/Motion';
import { ScreenshotShareSheet } from '../components/ScreenshotShareSheet';
import { JourneyMap } from '../components/RouteArt';
import { RealJourneyMap } from '../components/RealJourneyMap';
import { AvatarStack, Button, color, Dock, Icon, Quiet, Strong } from '../components/ui';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const ink = '#21193D';
const amber = '#8B4D09';
const sheetOverlap = 20;

export function LiveJourney({
  trip, names, sharedWith, advanced, simulated, goingHome, busy, onBack, onSos, onLate, onArrive, onRefresh, error, children,
}: {
  trip: Journey; names: string[]; sharedWith: string; advanced: boolean; simulated: boolean; goingHome: boolean; busy: boolean;
  onBack: () => void; onSos: () => void; onLate: () => void; onArrive: () => void; onRefresh: () => void; error: ReactNode; children: ReactNode;
}) {
  const { api } = useSession();
  const seasonal = useSeasonalTheme();
  const [sharingLink, setSharingLink] = useState(false);
  const [screenshotOpen, setScreenshotOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [clock, setClock] = useState(Date.now);
  const shareable = fromJourney(trip);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  useJourneyScreenshotListener(
    focused && Boolean(api && (trip.status === 'active' || trip.status === 'overdue') && !screenshotOpen && !sharingLink),
    () => {
      hapticTap();
      setScreenshotOpen(true);
    },
  );

  const shareTrackingLink = () => {
    if (!api || sharingLink) return;
    setSharingLink(true);
    void api
      .createShareLink(trip.id, shareable.include_location)
      .then(async ({ share_url }) => {
        hapticStart();
        await shareTripContent(shareable, share_url);
      })
      .catch(() => undefined)
      .finally(() => setSharingLink(false));
  };
  useEffect(() => {
    if (trip.status !== 'active') return;
    const timer = setInterval(() => setClock(Date.now()), simulated ? 500 : 5000);
    return () => clearInterval(timer);
  }, [trip.status, simulated]);
  const progress = advanced ? 1 : Math.max(0, Math.min((clock - Date.parse(trip.started_at)) / 90_000, 1));
  const { height, narrow, compact, tight } = useResponsiveLayout();
  const [holdingSOS, setHoldingSOS] = useState(false);
  const [sosEdge, setSosEdge] = useState<'left' | 'right'>('right');
  const [battery, setBattery] = useState<number | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExpoBattery')) return;
    let active = true;
    let sub: { remove: () => void } | undefined;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Battery: typeof import('expo-battery') = require('expo-battery');
      void Battery.getBatteryLevelAsync().then(level => {
        if (active && level >= 0 && level <= 1) setBattery(Math.round(level * 100));
      }).catch(() => undefined);
      sub = Battery.addBatteryLevelListener(({ batteryLevel }) => {
        if (active && batteryLevel >= 0 && batteryLevel <= 1) setBattery(Math.round(batteryLevel * 100));
      });
    } catch {}
    return () => { active = false; sub?.remove(); };
  }, []);
  const hasShareLink = Boolean(api && trip.status === 'active');
  const mapShare = hasShareLink
    ? (tight ? 0.38 : compact ? 0.42 : 0.47)
    : (tight ? 0.41 : compact ? 0.44 : 0.47);
  const mapHeight = Math.min(432, Math.max(205, Math.round(height * mapShare)));
  const due = Date.parse(trip.expected_arrival_at);
  const left = Date.parse(trip.started_at);
  const minutes = Math.max(0, Math.ceil((due - clock) / 60_000));
  const status = minutes > 0 ? (trip.uses_real_places ? 'In progress' : 'On time') : clock < Date.parse(trip.alert_at) ? 'Grace period' : 'Check-in due';
  const elapsed = Math.min(1, Math.max(0, (clock - left) / Math.max(1, due - left)));
  const origin = trip.saved_trip?.origin_label ?? 'Start';
  const destination = trip.saved_trip?.destination_label ?? 'Destination';

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.page}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} scrollEnabled={!holdingSOS}
        refreshControl={<RefreshControl refreshing={false} onRefresh={onRefresh} tintColor={color.violet} />}>
        <View>
          {trip.uses_real_places
            ? <RealJourneyMap sosEdge={sosEdge} trip={trip} height={mapHeight} />
            : <JourneyMap origin={origin} destination={destination} progress={simulated ? progress : 0} height={mapHeight} />}
          <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={onBack}
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
            <Icon name="chevron-back" size={21} tint={ink} />
          </Pressable>
          {battery !== null ? <View style={[styles.battery, compact && styles.batteryCompact]} accessible accessibilityLabel={`Battery, ${battery} percent`}>
            <Icon name="battery-outline" size={15} tint={ink} /><Strong style={styles.batteryText}>{battery}%</Strong>
          </View> : null}
          <FloatingSOS onEdgeChange={setSosEdge} mapHeight={mapHeight} bottomClearance={sheetOverlap + (trip.uses_real_places ? 36 : 12)} onPress={onSos} onHoldChange={setHoldingSOS} />
        </View>

        <View style={[styles.sheet, compact && styles.sheetCompact]}>
          <View style={styles.badges}>
            <View style={[styles.status, minutes === 0 && styles.grace]}>
              <BreathingDot size={7} color={minutes === 0 ? '#B9610A' : color.violet} duration={minutes === 0 ? 1500 : 2400} />
              <Strong numberOfLines={1} style={minutes === 0 ? styles.lateText : styles.onTime}>{status}</Strong>
            </View>
            <Pressable accessibilityRole="button" onPress={() => { hapticTap(); onLate(); }} style={({ pressed }) => [styles.late, compact && styles.lateCompact, pressed && styles.pressed]}>
              <Icon name="time-outline" size={15} tint={amber} /><Strong numberOfLines={1} style={styles.lateText}>Running late?</Strong>
            </Pressable>
          </View>
          <View style={styles.eta}>
            <Text
              accessibilityRole="header"
              maxFontSizeMultiplier={FONT_SCALE.display}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
              style={[styles.etaValue, compact && styles.etaCompact, tight && styles.etaTight]}
            >
              {minutes ? `${minutes} min` : 'Check in now'}
            </Text>
            {minutes ? <Quiet numberOfLines={1} style={styles.destination}>{trip.uses_real_places ? 'to check-in' : goingHome ? 'to home' : `to ${destination}`}</Quiet> : null}
          </View>

          <JourneyTimeline started={trip.started_at} expected={trip.expected_arrival_at} alert={trip.alert_at} elapsed={elapsed} />

          <View style={styles.sharingCard}>
            <View style={[styles.sharingRow, compact && styles.sharingRowCompact]}>
              <AvatarStack names={names} size={narrow ? 32 : 36} />
              <View style={styles.sharingCopy}>
                <Strong numberOfLines={2} ellipsizeMode="tail" style={styles.sharingTitle}>{names.length ? `Shared with ${sharedWith}` : 'Trip updates'}</Strong>
                <View style={styles.privacy}>
                  <Icon name={trip.live_recipients.length ? 'locate-outline' : 'lock-closed-outline'} size={13} tint={color.muted} />
                  <Quiet numberOfLines={1} ellipsizeMode="tail" style={styles.privacyText}>{trip.live_recipients.length ? 'Live sharing on' : trip.sharing_mode === 'demo_route' ? 'Demo route shared' : 'Live location stays private'}</Quiet>
                </View>
              </View>
            </View>
            {hasShareLink ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Share expiring tracking link"
                disabled={sharingLink}
                onPress={shareTrackingLink}
                style={({ pressed }) => [styles.shareLinkRow, compact && styles.shareLinkRowCompact, (pressed || sharingLink) && styles.pressed]}
              >
                <View style={[styles.shareLinkIcon, { backgroundColor: seasonal.accentSoft }]}>
                  <Icon name="copy-outline" size={16} tint={seasonal.accent} />
                </View>
                <View style={styles.sharingCopy}>
                  <Strong numberOfLines={1} ellipsizeMode="tail" style={styles.shareLinkTitle}>{sharingLink ? 'Creating link…' : 'Share tracking link'}</Strong>
                  <Quiet numberOfLines={1} ellipsizeMode="tail" style={styles.shareLinkSub}>Expiring web link · no app needed</Quiet>
                </View>
                {sharingLink
                  ? <ActivityIndicator size="small" color={seasonal.accent} />
                  : <Icon name="chevron-forward" size={16} tint={color.muted} />}
              </Pressable>
            ) : null}
          </View>
          {children}
        </View>
      </ScrollView>
      <Dock>
        {error}
        <Button label="I’ve arrived" icon="checkmark" busy={busy} onPress={() => { hapticSafe(); onArrive(); }} style={styles.arrive} />
      </Dock>
      <ScreenshotShareSheet
        visible={screenshotOpen}
        trip={shareable}
        onClose={() => setScreenshotOpen(false)}
      />
    </SafeAreaView>
  );
}

function JourneyTimeline({ started, expected, alert, elapsed }: { started: string; expected: string; alert: string; elapsed: number }) {
  const [width, setWidth] = useState(312);
  const pulse = useSharedValue(0);
  useEffect(() => {
    pulse.set(
      withRepeat(
        withTiming(1, { duration: 2400, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(pulse);
  }, [pulse]);
  const dotHaloProps = useAnimatedProps(() => {
    const p = pulse.get();
    return {
      r: 5 + 9 * p,
      fillOpacity: 0.35 * (1 - p),
    };
  });
  const start = 8;
  const due = width / 2;
  const deadline = width - 8;
  const position = start + elapsed * (due - start);
  return (
    <View style={styles.timeline}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onLayout={event => {
        const measured = event.nativeEvent.layout.width;
        if (measured > 16) setWidth(measured);
      }}>
        <Svg width="100%" height="18" viewBox={`0 0 ${width} 18`} preserveAspectRatio="xMidYMid meet" aria-hidden>
          <Line x1={start} y1="9" x2={due} y2="9" stroke="#DCD3EF" strokeWidth="3" />
          <Line x1={start} y1="9" x2={position} y2="9" stroke={color.violet} strokeWidth="3" />
          <Line x1={due} y1="9" x2={deadline} y2="9" stroke="#B9610A" strokeWidth="2" strokeDasharray="4 3" />
          <Circle cx={start} cy="9" r="6" fill={color.violet} />
          <Circle cx={due} cy="9" r="6" fill={color.paper} stroke={color.violet} strokeWidth="2" />
          <Circle cx={deadline} cy="9" r="6" fill={color.paper} stroke="#B9610A" strokeWidth="2" />
          {position > start + 12 && position < due - 12 ? <>
            <AnimatedCircle cx={position} cy="9" fill={color.violet} animatedProps={dotHaloProps} />
            <Circle cx={position} cy="9" r="6" fill={color.paper} stroke={color.violet} strokeWidth="2" />
            <Circle cx={position} cy="9" r="3" fill={color.violet} />
          </> : null}
        </Svg>
      </View>
      <View style={styles.times}>
        <View style={styles.time}><Quiet style={styles.timeLabel}>Left</Quiet><Strong style={styles.timeValue}>{formatTime(started)}</Strong></View>
        <View style={[styles.time, styles.timeMiddle]}><Quiet style={styles.timeLabel}>Due</Quiet><Strong style={styles.timeValue}>{formatTime(expected)}</Strong></View>
        <View style={[styles.time, styles.timeEnd]}><Quiet style={styles.timeLabel}>Halo alerts</Quiet><Strong style={styles.alertTime}>{formatTime(alert)}</Strong></View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  scrollContent: { flexGrow: 1 },
  back: { position: 'absolute', top: 14, left: 20, width: s(44), height: s(44), borderRadius: s(22), backgroundColor: color.white, alignItems: 'center', justifyContent: 'center' },
  battery: { position: 'absolute', top: 18, right: 20, flexDirection: 'row', alignItems: 'center', gap: s(5), minHeight: s(34), paddingHorizontal: s(10), borderRadius: s(18), backgroundColor: color.white },
  batteryCompact: { top: 9, minHeight: s(28) },
  batteryText: { color: ink, fontSize: sf(12) },
  sheet: { flexGrow: 1, marginTop: -sheetOverlap, borderTopLeftRadius: s(28), borderTopRightRadius: s(28), backgroundColor: color.paper, paddingHorizontal: s(22), paddingTop: s(17), paddingBottom: s(16), gap: s(13) },
  sheetCompact: { paddingHorizontal: s(18), paddingTop: s(11), paddingBottom: s(10), gap: s(8) },
  badges: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: s(8) },
  status: { minHeight: s(32), paddingHorizontal: s(11), borderRadius: s(20), backgroundColor: '#EEE8FC', flexDirection: 'row', alignItems: 'center', gap: s(6) },
  statusDot: { width: s(7), height: s(7), borderRadius: s(4), backgroundColor: color.violet },
  onTime: { color: '#4320BD', fontSize: sf(13) },
  grace: { backgroundColor: '#FFF0D7' },
  graceDot: { backgroundColor: '#B9610A' },
  late: { minHeight: s(42), paddingHorizontal: s(11), borderRadius: s(21), backgroundColor: '#FFF0D7', flexDirection: 'row', alignItems: 'center', gap: s(6) },
  lateCompact: { minHeight: s(38), paddingHorizontal: s(10) },
  lateText: { color: amber, fontSize: sf(13) },
  pressed: { opacity: 0.7 },
  eta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: s(9) },
  etaValue: { color: ink, fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(50), lineHeight: sf(56), letterSpacing: -1, flexShrink: 1 },
  etaCompact: { fontSize: sf(40), lineHeight: sf(46) },
  etaTight: { fontSize: sf(36), lineHeight: sf(42) },
  destination: { fontSize: sf(15), flexShrink: 1 },
  timeline: { gap: s(4) },
  times: { flexDirection: 'row', paddingHorizontal: 1 },
  time: { flex: 1, gap: 1 },
  timeMiddle: { alignItems: 'center' },
  timeEnd: { alignItems: 'flex-end' },
  timeLabel: { fontSize: sf(11), lineHeight: sf(15) },
  timeValue: { color: ink, fontSize: sf(13), lineHeight: sf(18), fontVariant: ['tabular-nums'] },
  alertTime: { color: amber, fontSize: sf(13), lineHeight: sf(18), fontVariant: ['tabular-nums'] },
  sharingCard: { backgroundColor: '#FFFEFE', borderColor: '#ECE5F3', borderWidth: 1, borderRadius: s(17), overflow: 'hidden' },
  sharingRow: { minHeight: s(58), paddingHorizontal: s(12), paddingVertical: s(9), flexDirection: 'row', alignItems: 'center', gap: s(10) },
  sharingRowCompact: { minHeight: s(52), paddingHorizontal: s(10), paddingVertical: s(7), gap: s(8) },
  sharingCopy: { flex: 1, minWidth: 0, gap: 1 },
  sharingTitle: { color: ink, fontSize: sf(13.5), lineHeight: sf(18) },
  privacy: { flexDirection: 'row', alignItems: 'center', gap: s(5) },
  privacyText: { fontSize: sf(12), lineHeight: sf(16), flexShrink: 1 },
  shareLinkRow: { minHeight: s(52), paddingHorizontal: s(12), paddingVertical: s(8), borderTopWidth: 1, borderTopColor: '#F0EAF6', flexDirection: 'row', alignItems: 'center', gap: s(10) },
  shareLinkRowCompact: { minHeight: s(48), paddingHorizontal: s(10), paddingVertical: s(7), gap: s(8) },
  shareLinkIcon: { width: s(34), height: s(34), borderRadius: s(17), alignItems: 'center', justifyContent: 'center' },
  shareLinkTitle: { color: ink, fontSize: sf(13.5) },
  shareLinkSub: { fontSize: sf(11.5), lineHeight: sf(16) },
  arrive: { minHeight: s(54), borderRadius: s(15) },
});
