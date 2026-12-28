import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { JourneyHistory, JourneySummary } from '../api';
import { Button, color, Icon, Notice, Quiet, Strong, Title, type IconName } from '../components/ui';
import { SessionNotice } from '../components/SessionNotice';
import { errorMessage, formatTime, useAction, useSession } from '../session';
import { journeyChipLabel } from '../saved-journeys';
import { useSeasonalTheme } from '../seasonal-theme';
import { useSavedDeparture } from '../use-saved-departure';

import { s, sf } from '../layout';
const AnimatedSheet = Animated.createAnimatedComponent(SafeAreaView);
const webDragStyle = Platform.OS === 'web' ? { touchAction: 'none' } : {};

export default function AllJourneys() {
  const { api, data, refresh } = useSession();
  const depart = useSavedDeparture(true);
  const save = useAction();
  const [history, setHistory] = useState<JourneyHistory | null>(null);
  const [showAll, setShowAll] = useState(false);
  const historyRequest = useRef(0);
  const [historyError, setHistoryError] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [offset] = useState(() => new Animated.Value(0));
  const { height } = useWindowDimensions();
  const close = useCallback(() => router.canGoBack() ? router.back() : router.replace('/'), []);

  const loadHistory = useCallback(() => {
    if (!api) return;
    const request = ++historyRequest.current;
    setLoadingHistory(true);
    setHistoryError('');
    void api.journeyHistory(showAll).then(result => {
      if (historyRequest.current === request) setHistory(result);
    }).catch(error => {
      if (historyRequest.current === request) setHistoryError(errorMessage(error));
    }).finally(() => {
      if (historyRequest.current === request) setLoadingHistory(false);
    });
  }, [api, showAll]);

  useFocusEffect(useCallback(() => {
    loadHistory();
    return () => { historyRequest.current += 1; };
  }, [loadHistory]));

  const drag = useMemo(() => {
    const native = Platform.OS !== 'web';
    const reset = () => Animated.spring(offset, {
      toValue: 0, speed: 22, bounciness: 0, useNativeDriver: native,
    }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) => dy > 8 && dy > Math.abs(dx),
      onPanResponderGrant: () => offset.stopAnimation(),
      onPanResponderMove: (_, { dy }) => offset.setValue(Math.max(0, dy)),
      onPanResponderRelease: (_, { dy, vy }) => {
        if (dy < 84 && (dy < 28 || vy < 0.65)) {
          reset();
          return;
        }
        Animated.timing(offset, { toValue: height, duration: 180, useNativeDriver: native })
          .start(({ finished }) => { if (finished) close(); });
      },
      onPanResponderTerminate: reset,
    });
  }, [close, height, offset]);

  function saveTrip(journey: JourneySummary) {
    if (!api) return;
    void save.run(async () => {
      const saved = await api.saveRecentJourney(journey.id);
      setHistory(current => current && {
        ...current, journeys: current.journeys.map(item => item.id === journey.id ? { ...item, saved_trip_id: saved.id } : item),
      });
      await refresh();
    });
  }

  return <View style={styles.overlay}>
    <Pressable accessibilityRole="button" accessibilityLabel="Dismiss All journeys" onPress={close} style={StyleSheet.absoluteFill} />
    <AnimatedSheet edges={['bottom']} style={[styles.sheet, { transform: [{ translateY: offset }] }]} accessibilityViewIsModal>
      <View style={styles.header} {...drag.panHandlers}>
        <View style={styles.grabber} />
        <View style={styles.titleLine}>
          <Title compact>All journeys</Title>
          <Button label="Close" variant="link" onPress={close} />
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <SessionNotice />
        <Notice text={depart.action.error || save.error} />
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Strong style={styles.eyebrow}>SAVED</Strong>
            {data?.trips.length ? <SheetLink label="Edit" accessibilityLabel="Edit saved journeys"
              onPress={() => router.push('/saved-journeys')} /> : null}
          </View>
          {data?.trips.map(trip => {
            const circleName = data.circles.find(circle => circle.id === trip.default_circle_id)?.name;
            return <View key={trip.id} style={styles.savedRow}>
              <RowIcon name="route-outline" />
              <View style={styles.rowText}>
                <Strong>{journeyChipLabel(trip)}</Strong>
                <Quiet style={styles.detail}>{trip.estimated_minutes} min{circleName ? ` · ${circleName}` : ''}</Quiet>
              </View>
              <SheetLink label={depart.active ? 'Open' : 'Start'} accessibilityLabel={depart.active ? 'Open active journey' : `Start ${trip.name}`}
                disabled={depart.action.busy} onPress={() => depart.start(trip)} />
            </View>;
          })}
          {data && !data.trips.length ? <Quiet>Save a recent journey to reuse it here.</Quiet> : null}
        </View>
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Strong style={styles.eyebrow}>{showAll ? 'HISTORY' : 'RECENT'}</Strong>
            {history?.has_more && !showAll ? <SheetLink label="Show all" accessibilityLabel="Show all recent journeys"
              onPress={() => setShowAll(true)} /> : null}
          </View>
          <Notice text={historyError} onRetry={loadHistory} />
          {history?.journeys.map(journey => {
            const isSaved = Boolean(journey.saved_trip_id);
            const title = journey.route ? `${journey.route.origin_label} to ${journey.route.destination_label}` :
              journey.is_checkin ? 'Quick check-in' : 'Journey';
            return <View key={journey.id} style={styles.recentRow}>
              <Pressable accessibilityRole="button" accessibilityLabel={`Open ${title}`} style={styles.recentDetails}
                onPress={() => router.push({ pathname: '/journey/[id]', params: { id: journey.id } })}>
                <RowIcon name="time-outline" />
                <View style={styles.rowText}>
                  <Strong>{title}</Strong>
                  <Quiet style={styles.detail}>{new Date(journey.started_at).toLocaleDateString(undefined, { weekday: 'short' })} {formatTime(journey.started_at)}</Quiet>
                </View>
              </Pressable>
              {journey.route && !journey.is_checkin ? isSaved ? <Quiet style={styles.savedLabel}>Saved</Quiet> :
                <SheetLink label="Save" accessibilityLabel={`Save ${title}`} disabled={save.busy} onPress={() => saveTrip(journey)} /> : null}
            </View>;
          })}
          {loadingHistory ? <Quiet>Loading journeys…</Quiet> : null}
          {history && !history.journeys.length && !loadingHistory ? <Quiet>Your finished journeys will appear here.</Quiet> : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Quick check-in" style={styles.checkin}
          onPress={() => depart.active ? router.push({ pathname: '/journey/[id]', params: { id: depart.active.id } })
            : router.push('/quick-checkin')}>
          <RowIcon name="time-outline" />
          <View style={styles.rowText}>
            <Strong>Quick check-in</Strong><Quiet style={styles.detail}>Set a timer to check in.</Quiet>
          </View>
          <Icon name="chevron-forward" size={16} tint={color.muted} />
        </Pressable>
      </ScrollView>
      <View style={styles.footer}><Button label="New journey" icon="add" onPress={() => depart.plan()} /></View>
    </AnimatedSheet>
  </View>;
}

function RowIcon({ name }: { name: IconName }) {
  const seasonal = useSeasonalTheme();
  return <View style={[styles.icon, seasonal.isChristmas && { backgroundColor: seasonal.accentSoft }]}><Icon name={name} size={17} tint={seasonal.accent} /></View>;
}

function SheetLink({ label, accessibilityLabel, disabled, onPress }: { label: string; accessibilityLabel: string; disabled?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel}
    disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.link, (pressed || disabled) && styles.pressed]}>
    <Strong style={styles.linkText}>{label}</Strong>
  </Pressable>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#211732BB' },
  sheet: { maxHeight: '91%', minHeight: '76%', borderTopLeftRadius: s(25), borderTopRightRadius: s(25), backgroundColor: color.paper, overflow: 'hidden' },
  header: { paddingHorizontal: s(18), paddingTop: s(9), paddingBottom: s(6), gap: s(6), ...webDragStyle },
  grabber: { alignSelf: 'center', width: s(35), height: s(4), borderRadius: s(3), backgroundColor: '#D9CCDE' },
  titleLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(6) },
  body: { gap: s(16), paddingHorizontal: s(18), paddingBottom: s(12) },
  section: { gap: s(6) },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: s(24) },
  eyebrow: { color: color.muted, fontSize: sf(11), letterSpacing: 1.5, lineHeight: sf(16) },
  savedRow: { minHeight: s(61), flexDirection: 'row', alignItems: 'center', gap: s(3), borderWidth: 1, borderColor: color.line, borderRadius: s(14), paddingHorizontal: s(7), paddingVertical: s(5), backgroundColor: '#FFFCFA' },
  rowText: { minWidth: 0, flex: 1, gap: 1 },
  icon: { width: s(31), height: s(31), borderRadius: s(16), marginRight: s(4), alignItems: 'center', justifyContent: 'center', backgroundColor: color.lilac },
  detail: { fontSize: sf(12), lineHeight: sf(17) },
  link: { minHeight: s(44), minWidth: s(44), paddingHorizontal: s(3), alignItems: 'center', justifyContent: 'center' },
  linkText: { color: color.violet, fontSize: sf(13) },
  savedLabel: { fontSize: sf(12), paddingHorizontal: s(3) },
  pressed: { opacity: 0.62 },
  recentRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: s(4), borderBottomWidth: StyleSheet.hairlineWidth, borderColor: color.line },
  recentDetails: { flex: 1, minHeight: s(54), flexDirection: 'row', alignItems: 'center', gap: s(3) },
  checkin: { minHeight: s(58), flexDirection: 'row', alignItems: 'center', gap: s(5), padding: s(8), borderRadius: s(13), borderColor: '#DFB177', borderWidth: 1, backgroundColor: '#FFF4E4' },
  footer: { paddingHorizontal: s(18), paddingVertical: s(12), borderTopWidth: StyleSheet.hairlineWidth, borderColor: color.line },
});
