import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import type { Journey } from '../api';
import { AvatarStack, Button, Dock, Icon } from '../components/ui';

const ink = '#121936';
const muted = '#565373';
const violet = '#4527E7';
const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

export function HomeSafe({ trip, onDone }: { trip: Journey; onDone: () => void }) {
  const { width, height } = useWindowDimensions();
  const compact = height < 720;
  const room = Math.min(1.4, Math.max(0, (height - 724) / 120));
  const size = Math.min(compact ? 188 : 256 + room * 14, width * 0.72);
  const detailSpacing = { minHeight: 59 + room * 19, paddingVertical: 11 + room * 6 };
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
  const leftLabel = origin?.toLowerCase() === 'work' ? 'Left work' : 'Departed';

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.page}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[
        styles.content, compact ? styles.contentCompact : { paddingTop: 42 + room * 4, gap: 22 + room * 7 },
      ]}>
        <View style={[styles.hero, { gap: 3 + room * 4 }]}>
          <Celebration size={size} />
          <Text accessibilityRole="header" style={[styles.title, width < 350 && styles.titleNarrow]}>Home safe.</Text>
          <Text style={styles.subtitle}>You arrived at {arrivedAt}, {arrivalRemark}.</Text>
        </View>

        <View style={{ gap: 10 + room * 9 }}>
          {sharedWith ? (
            <View style={[styles.card, styles.detail, detailSpacing, width < 350 && styles.detailNarrow]}>
              <View style={styles.avatars} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                <AvatarStack names={names.slice(0, 2)} size={28} />
              </View>
              <View style={styles.copy}>
                <Text style={styles.cardTitle}>{sharedWith} {names.length === 1 ? 'was' : 'were'} told</Text>
                <Text style={styles.cardBody}>Arrival update sent at {arrivedAt}</Text>
              </View>
              <View style={styles.receipt}><Icon name="checkmark" size={13} tint="#177365" /></View>
            </View>
          ) : null}

          <View style={[styles.card, styles.detail, detailSpacing, width < 350 && styles.detailNarrow]}>
            <View style={styles.privacyIcon}>
              <Icon name={routeShared ? 'checkmark' : 'lock-closed-outline'} size={17} tint={violet} />
            </View>
            <View style={styles.copy}>
              <Text style={styles.cardTitle}>{trip.had_live_sharing ? 'Live sharing ended' : routeShared ? 'Demo route sharing ended' : 'Your live location stayed private'}</Text>
              <Text style={styles.cardBody}>{trip.had_live_sharing ? 'Your contacts can no longer see your location.' : routeShared ? 'Your Circle can no longer view the demo route.'
                : extraUpdates || !sharedWith ? 'Live location was off for the entire trip.' : 'Only your departure and arrival were shared.'}</Text>
            </View>
          </View>

          <View style={[styles.card, styles.stats, { minHeight: 68 + room * 20, paddingVertical: 11 + room * 6 }]}>
            <Stat value={duration ? `${duration} min` : '<1 min'} label="Trip time" />
            <Stat value={clockTime(trip.started_at)} label={leftLabel} divided />
            <Stat value={arrivedAt} label="Arrived" divided />
          </View>
        </View>
      </ScrollView>
      <Dock><Button label="Done" icon="checkmark" style={styles.done} onPress={onDone} /></Dock>
    </SafeAreaView>
  );
}

function clockTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

function Stat({ value, label, divided }: { value: string; label: string; divided?: boolean }) {
  return (
    <View style={[styles.stat, divided && styles.statDivider]}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.cardBody}>{label}</Text>
    </View>
  );
}

function Celebration({ size }: { size: number }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 256 256" aria-hidden>
        <Circle cx={128} cy={128} r={128} fill="#F3EEF8" />
        <Circle cx={128} cy={128} r={99} fill="none" stroke={violet} strokeWidth={5} />
        <Circle cx={128} cy={128} r={84} fill="#E5DCF7" />
        <Circle cx={128} cy={128} r={55} fill={violet} />
        <Path d="m102 130 18 18 34-38" fill="none" stroke="white" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={34} cy={55} r={4.5} fill="#AD98EE" />
        <Circle cx={230} cy={68} r={3.5} fill="#B8A6F0" />
        <Circle cx={17} cy={179} r={3.5} fill="#B9A7F0" />
        <Circle cx={241} cy={170} r={5.5} fill="#CBBDF4" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FCF9F7' },
  content: { paddingHorizontal: 22, paddingBottom: 24 },
  contentCompact: { paddingTop: 22, paddingBottom: 17, gap: 17 },
  hero: { alignItems: 'center' },
  title: { color: ink, fontFamily: 'PlayfairDisplay_700Bold', fontSize: 48, lineHeight: 56, letterSpacing: -1.6, textAlign: 'center' },
  titleNarrow: { fontSize: 43, lineHeight: 51 },
  subtitle: { color: muted, fontFamily: 'DMSans_400Regular', fontSize: 15, lineHeight: 21, textAlign: 'center' },
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#ECE5F2', borderRadius: 18 },
  detail: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 10 },
  detailNarrow: { paddingHorizontal: 10, gap: 8 },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  cardTitle: { color: ink, fontFamily: 'DMSans_700Bold', fontSize: 14, lineHeight: 19 },
  cardBody: { color: muted, fontFamily: 'DMSans_400Regular', fontSize: 12, lineHeight: 16 },
  avatars: { flexShrink: 0 },
  receipt: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#E0F2EB', alignItems: 'center', justifyContent: 'center' },
  privacyIcon: { width: 33, height: 33, borderRadius: 17, backgroundColor: '#EEE8FC', alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', alignItems: 'stretch' },
  stat: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 3 },
  statDivider: { borderLeftWidth: 1, borderLeftColor: '#EEE9F4' },
  statValue: { color: ink, fontFamily: 'DMSans_700Bold', fontSize: 18, lineHeight: 24, fontVariant: ['tabular-nums'] },
  done: { minHeight: 55, borderRadius: 16, backgroundColor: violet },
});
