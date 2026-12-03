import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { SavedTrip } from '../api';
import { RouteArt } from '../components/RouteArt';
import { SessionNotice } from '../components/SessionNotice';
import { AvatarStack, Button, color, Copy, Dock, Icon, Notice, Page, Quiet, Status, Strong, Title, type IconName } from '../components/ui';
import { eligibleCircles, estimateArrival, journeyChipLabel, journeyCircle } from '../saved-journeys';
import { formatTime, useSession } from '../session';
import { useSavedDeparture } from '../use-saved-departure';

export default function Daybook() {
  const { account } = useSession();
  return <DaybookContent key={account ?? 'local'} />;
}

function DaybookContent() {
  const { data, refresh, refreshing } = useSession();
  const depart = useSavedDeparture();
  const [selectedId, setSelectedId] = useState<string>();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(interval);
  }, []);
  const trips = data?.trips ?? [];
  const trip = trips.find(item => item.id === selectedId) ?? trips.find(item => item.is_pinned) ?? trips[0];
  const circles = data ? eligibleCircles(data.circles, data.me.id) : [];
  const circle = journeyCircle(circles, trip?.default_circle_id);
  const names = circle?.members.filter(member => member.user_id !== data?.me.id).map(member => member.name || 'Circle member') ?? [];
  const eta = trip ? estimateArrival(trip.estimated_minutes, now) : undefined;
  const goingHome = trip?.destination_label.toLowerCase() === 'home';
  const origin = trip?.origin_label === 'Work' ? 'work' : trip?.origin_label;
  const arrival = goingHome ? 'Home' : trip && trip.destination_label.length <= 16 ? trip.destination_label : 'Arriving';
  const departure = origin && origin.length <= 24 && !trip?.origin_current ? `Leaving ${origin}.\n` : '';
  const active = depart.active;
  const allJourneys = () => router.push('/all-journeys');
  const openActive = () => { if (active) router.push({ pathname: '/journey/[id]', params: { id: active.id } }); };
  const startDock = data && (trip || active) ? <Dock aboveTabs>
    <Notice text={depart.action.error} />
    <Button label={active ? 'Open journey' : 'Start journey'} icon="arrow-forward" busy={depart.action.busy}
      onPress={() => active ? openActive() : trip && depart.start(trip, eta)} />
  </Dock> : null;

  return <Page onSos={() => router.push('/sos')} onRefresh={() => void refresh()} refreshing={refreshing}
    footer={startDock} contentStyle={styles.content}>
    {!data ? <><Title>Daybook</Title><SessionNotice /></> : active ? <>
      <Strong style={styles.eyebrow}>Your journey</Strong>
      <Title>{active.status === 'overdue' ? 'Check-in overdue.' : active.is_checkin ? 'Check-in active.' : 'On your way.'}</Title>
      <Copy>{active.is_checkin ? 'Check in by' : 'Expected by'} {formatTime(active.expected_arrival_at)} · {active.circle_name}</Copy>
      <Status label={active.status === 'overdue' ? 'Your circle has an overdue update' : 'Departure shared'}
        icon={active.status === 'overdue' ? 'warning-outline' : 'checkmark-circle-outline'} urgent={active.status === 'overdue'} />
      <Shortcut icon="time-outline" label="All journeys" onPress={allJourneys} />
      <SessionNotice />
    </> : <>
      <RouteArt origin={trip?.origin_label} destination={trip?.destination_label} variant={trip && !(goingHome && origin === 'work') ? 1 + trips.indexOf(trip) % 3 : 0}
        controls={<JourneyChips trips={trips} selected={trip?.id} onSelect={item => {
          setSelectedId(item.id);
          depart.action.clear();
        }} onAdd={() => depart.plan()} />}>
        {trip && eta ? <>
          <Strong style={styles.eyebrow}>{goingHome ? 'Heading home' : journeyChipLabel(trip)}</Strong>
          <Title compact time={formatTime(new Date(eta).toISOString())}>{`${departure}${arrival} by `}</Title>
        </> : <>
          <Title compact>Where are you headed?</Title>
          <Copy>Choose a starting point and destination.</Copy>
        </>}
      </RouteArt>
      {trip ? <View style={styles.sharing}>
        {names.length ? <AvatarStack names={names.slice(0, 2)} size={31} /> :
          <Icon name="people-outline" tint={color.violet} size={22} />}
        <View style={styles.sharingCopy}>
          <Strong>{names.length ? `${names.slice(0, 2).join(' and ')}${names.length > 2 ? ` +${names.length - 2}` : ''}` : 'Choose a circle'}</Strong>
          <Quiet style={styles.sharingDetail}>{circle ? `${circle.name} · Updates only` : 'Choose who gets journey updates'}</Quiet>
        </View>
        <Button label="Edit" variant="link" style={styles.inlineAction} onPress={() => depart.plan(trip, true)} />
      </View> : null}
      <View style={styles.shortcuts}>
        <Shortcut icon="time-outline" label="Quick check-in" onPress={() => router.push('/quick-checkin')} />
        <Shortcut icon="book-outline" label="All journeys" onPress={allJourneys} />
      </View>
      <SessionNotice />
    </>}
  </Page>;
}

function JourneyChips({ trips, selected, onSelect, onAdd }: {
  trips: SavedTrip[]; selected?: string; onSelect: (trip: SavedTrip) => void; onAdd: () => void;
}) {
  return <View style={styles.chips}>
    {trips.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipList}
      style={styles.chipScroll}>
      {trips.map(trip => {
        const current = trip.id === selected;
        const label = journeyChipLabel(trip);
        return <Pressable key={trip.id} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: current }}
          onPress={() => onSelect(trip)} style={styles.chipTarget}>
          <View style={[styles.chip, current && styles.selected]}>
            <Strong style={current ? styles.selectedText : styles.chipText}>{label}</Strong>
          </View>
        </Pressable>;
      })}
    </ScrollView> : null}
    <Pressable accessibilityRole="button" accessibilityLabel="Plan a new journey" onPress={onAdd} style={styles.addChip}>
      <Icon name="add" tint={color.violet} size={18} />
      {!trips.length ? <Strong style={styles.addLabel}>New journey</Strong> : null}
    </Pressable>
  </View>;
}

function Shortcut({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}>
    <Icon name={icon} size={16} tint={color.lilacText} /><Strong style={styles.shortcutText}>{label}</Strong>
  </Pressable>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 0, paddingBottom: 8, gap: 8 },
  eyebrow: { color: color.lilacText, fontSize: 13 },
  sharing: { borderRadius: 14, borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', paddingHorizontal: 9, minHeight: 53, flexDirection: 'row', alignItems: 'center', gap: 8 },
  sharingCopy: { flex: 1, minWidth: 0, gap: 1 },
  sharingDetail: { fontSize: 11, lineHeight: 16 },
  inlineAction: { minHeight: 44, minWidth: 44, paddingHorizontal: 3 },
  shortcuts: { flexDirection: 'row', gap: 7 },
  shortcut: { flex: 1, minHeight: 44, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, paddingHorizontal: 3, borderWidth: 1, borderColor: color.line, borderRadius: 12, backgroundColor: '#FFFCFA' },
  shortcutText: { fontSize: 13, lineHeight: 17, textAlign: 'center' },
  pressed: { opacity: 0.65 },
  chips: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%', gap: 4 },
  chipScroll: { flexShrink: 1, minWidth: 0 },
  chipList: { alignItems: 'center', gap: 5, paddingHorizontal: 3 },
  chipTarget: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  chip: { maxWidth: 180, borderRadius: 22, borderWidth: 1, borderColor: '#E4D8EE', paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#FFFCFA' },
  selected: { backgroundColor: color.violet, borderColor: color.violet },
  chipText: { fontSize: 13, lineHeight: 17, textAlign: 'center' },
  selectedText: { color: color.white, fontSize: 13, lineHeight: 17, textAlign: 'center' },
  addChip: { minWidth: 44, minHeight: 44, paddingHorizontal: 9, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, borderRadius: 22, borderColor: '#9F83D0', borderStyle: 'dashed', borderWidth: 1, backgroundColor: '#FFFCFA' },
  addLabel: { color: color.violet, fontSize: 13 },
});
