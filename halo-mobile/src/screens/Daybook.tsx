import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { SavedTrip } from '../api';
import { DaybookRealMap } from '../components/DaybookRealMap';
import { SessionNotice } from '../components/SessionNotice';
import { TravelGlyph } from '../components/TravelChrome';
import { AvatarStack, Button, color, Copy, Dock, Icon, Notice, Page, Quiet, Strong, Title, type IconName } from '../components/ui';
import { eligibleCircles, estimateArrival, journeyChipLabel, journeyCircle } from '../saved-journeys';
import { formatTime, useAction, useSession } from '../session';
import { useTravelMode } from '../travel-mode';
import { useSavedDeparture } from '../use-saved-departure';
import { ActiveDaybook } from './ActiveDaybook';
import { TravelDaybookScreen } from './travel/TravelDaybookScreen';

export default function Daybook() {
  const { account } = useSession();
  return <DaybookContent key={account ?? 'local'} />;
}

function DaybookContent() {
  const { api, data, refresh, refreshing, employee, account } = useSession();
  const [menu, setMenu] = useState<SavedTrip>();
  const [deleting, setDeleting] = useState(false);
  const manage = useAction();
  const close = () => { setMenu(undefined); setDeleting(false); manage.clear(); };
  const remove = () => void manage.run(async () => {
    if (!api || !menu) return;
    if (deleting) await api.deleteTrip(menu.id);
    else await api.updateTrip(menu.id, { quick_access: false, is_pinned: false });
    await refresh();
    close();
  });
  const depart = useSavedDeparture();
  const { travelActive, prepared, activeTrip, setTravelActive, palette } = useTravelMode();
  const [selectedId, setSelectedId] = useState<string>();
  const [now, setNow] = useState(Date.now);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [actionsHeight, setActionsHeight] = useState(0);
  const trips = data?.trips.filter(item => item.quick_access !== false) ?? [];
  if (employee) trips.sort((a,b)=>Number(b.destination_label==='Home')-Number(a.destination_label==='Home'));
  const trip = trips.find(item => item.id === selectedId) ?? trips.find(item => item.is_pinned) ?? trips[0];
  const circles = data ? eligibleCircles(data.circles, data.me.id) : [];
  const circle = journeyCircle(circles, trip?.default_circle_id);
  const names = circle?.members.filter(member => member.user_id !== data?.me.id).map(member => member.name || 'Circle member') ?? [];
  const eta = trip ? estimateArrival(trip.estimated_minutes, now) : undefined;
  const goingHome = trip?.destination_label.toLowerCase() === 'home';
  const origin = employee && trip?.origin_label === 'Office' ? 'the office' : employee && trip?.origin_label === 'Home' ? 'home' : trip?.origin_label === 'Work' ? 'work' : trip?.origin_label;
  const arrival = goingHome ? 'Home' : trip && trip.destination_label.length <= 16 ? trip.destination_label : 'Arriving';
  const departure = origin && origin.length <= 24 && !trip?.origin_current ? `Leaving ${origin}.\n` : '';
  const active = depart.active;
  useEffect(() => {
    if (active) return;
    const interval = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, [active]);
  if (!employee && travelActive && !active) {
    return <TravelDaybookScreen />;
  }
  const shift = data?.shift;
  const blocked = employee && data && !active && (!shift || shift.duty!=='travel' ||
    ((shift.completed || shift.trip_status==='arrived') && account!=='WorkMaya') || !circle);
  if (blocked) return <Page onSos={()=>router.push('/sos')} onRefresh={refresh} refreshing={refreshing}>
    <Title compact>{!shift?'No shift yet.':shift.completed || shift.trip_status==='arrived'?'Shift complete.':'My commute'}</Title>
    <SessionNotice/>
    <Copy>{!shift?'Your commute will appear here once your manager assigns a shift.':
      shift.completed || shift.trip_status==='arrived'?'Your arrival is recorded. You can review your journey history below.':
      shift.duty!=='travel'?'No travel is scheduled for this shift.':'You need a private circle with your shift manager to share this commute.'}</Copy>
    <Button label="View my shift" onPress={()=>router.navigate('/circles')}/>
    <Button variant="secondary" label="All journeys" onPress={()=>router.push('/all-journeys')}/>
  </Page>;
  const activeTripIndex = trips.findIndex(item => item.id === active?.saved_trip_id);
  const activeVariant = active?.route?.origin_label.toLowerCase() === 'work' &&
    active.route.destination_label.toLowerCase() === 'home' ? 0 : 1 + Math.max(0, activeTripIndex) % 3;
  const allJourneys = () => router.push('/all-journeys');
  const openActive = () => { if (active) router.push({ pathname: '/journey/[id]', params: { id: active.id } }); };
  const startDock = data && (trip || active) ? <Dock aboveTabs>
    <Notice text={depart.action.error} />
    <Button label={active ? 'Open journey' : 'Start journey'} icon="arrow-forward" busy={depart.action.busy}
      onPress={() => active ? openActive() : trip && depart.start(trip, eta)} />
  </Dock> : null;

  return <Page onSos={() => router.push('/sos')} onRefresh={() => void refresh()} refreshing={refreshing}
    footer={startDock} contentStyle={styles.content} scrollOnlyWhenNeeded onViewportHeight={setViewportHeight}>
    {!data ? <><Title>{employee?'Commute':'Daybook'}</Title><SessionNotice /></> : active ?
      <ActiveDaybook key={active.id} journey={active} viewportHeight={viewportHeight} variant={activeVariant}
        onEditSharing={() => router.push({ pathname: '/trip-sharing', params: { circleId: active.circle_id, journeyId: active.id } })}>
        <Shortcut icon="book-outline" label="All journeys" onPress={allJourneys} />
      </ActiveDaybook> : <>
      <DaybookRealMap trip={trip} variant={trip && !(goingHome && origin === 'work') ? 1 + trips.indexOf(trip) % 3 : 0}
        heightLimit={viewportHeight && actionsHeight ? viewportHeight - actionsHeight - 16 : undefined}
        controls={<JourneyChips onManage={setMenu} trips={trips} selected={trip?.id} onSelect={item => {
          setSelectedId(item.id);
          depart.action.clear();
        }} onAdd={() => depart.plan()} />}>
        {trip && eta ? <>
          <Strong style={styles.eyebrow}>{employee ? (account==='WorkMaya'?'Operations · Evening shift':shift?.label) : goingHome ? 'Heading home' : journeyChipLabel(trip)}</Strong>
          <Title compact time={formatTime(new Date(eta).toISOString())}>{`${departure}${arrival} by `}</Title>
        </> : <>
          <Strong style={styles.eyebrow}>
            {data.me.first_name ? `Welcome, ${data.me.first_name}` : 'Welcome to Halo'}
          </Strong>
          <Title compact>Where are you headed?</Title>
          <Copy>Halo stays quiet until you need it. Start with your first route or a quick check-in.</Copy>
        </>}
      </DaybookRealMap>
      <View style={styles.actions} onLayout={event => setActionsHeight(event.nativeEvent.layout.height)}>
        {trip ? <View style={styles.sharing}>
          {names.length ? <AvatarStack names={names.slice(0, 2)} size={31} /> :
            <Icon name="people-outline" tint={color.violet} size={22} />}
          <View style={styles.sharingCopy}>
            <Strong>{names.length ? `${names.slice(0, 2).join(' and ')}${names.length > 2 ? ` +${names.length - 2}` : ''}` : 'Choose a circle'}</Strong>
            <Quiet style={styles.sharingDetail}>{employee ? 'Shift manager · Updates only' : circle ? `${circle.name} · Updates only` : 'Choose who gets journey updates'}</Quiet>
          </View>
          <Button label={employee?'Plan':'Edit'} variant="link" style={styles.inlineAction} onPress={() => depart.plan(trip, !employee)} />
        </View> : !employee ? (
          <View style={styles.welcomeCard}>
            <Strong style={styles.welcomeTitle}>Make it yours</Strong>
            <Quiet style={styles.welcomeCopy}>
              Save a regular route like Home or Work so starting a trip takes one tap next time.
            </Quiet>
            <Button
              label="Plan first journey"
              icon="arrow-forward"
              onPress={() => depart.plan()}
            />
          </View>
        ) : null}
        <View style={styles.shortcuts}>
          <Shortcut icon="time-outline" label="Quick check-in" onPress={() => router.push('/quick-checkin')} />
          <Shortcut icon="book-outline" label="All journeys" onPress={allJourneys} />
          {!employee ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open Travel mode"
              onPress={() => {
                if (prepared && activeTrip) {
                  void setTravelActive(true);
                } else {
                  router.push('/travel-prepare');
                }
              }}
              style={({ pressed }) => [styles.travelIconBtn, pressed && styles.pressed]}
            >
              <TravelGlyph name="map" size={18} tint={palette.accent} />
            </Pressable>
          ) : null}
        </View>
        <SessionNotice />
      </View>
    </>}
    {menu && <Modal transparent animationType="fade" onRequestClose={() => !manage.busy && close()}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#1C153A66' }}>
        <Pressable style={{ flex: 1 }} accessibilityLabel="Close" disabled={manage.busy} onPress={close} />
        <View style={{ padding: 24, paddingBottom: 40, gap: 12, backgroundColor: '#FFFCFA', borderTopLeftRadius: 28, borderTopRightRadius: 28 }}>
          <Title compact>{deleting ? 'Delete saved journey?' : journeyChipLabel(menu)}</Title>
          <Quiet>{deleting ? 'This will remove the saved journey and its shortcut. Your trip history stays.' : 'Removing a shortcut keeps the journey in All journeys.'}</Quiet>
          {manage.error && <Notice text={manage.error} />}
          {deleting ? <Button label="Delete journey" variant="danger" busy={manage.busy} onPress={remove} /> : <>
            <Button label="Edit journey" disabled={manage.busy} onPress={() => { close(); router.push({ pathname: '/save-journey', params: { tripId: menu.id } }); }} />
            <Button variant="secondary" label="Remove from quick access" busy={manage.busy} onPress={remove} />
            <Button variant="link" label="Delete journey" disabled={manage.busy} onPress={() => setDeleting(true)} />
          </>}
          <Button variant="link" label="Cancel" disabled={manage.busy} onPress={close} />
        </View>
      </View>
    </Modal>}
  </Page>;
}

function JourneyChips({ onManage, trips, selected, onSelect, onAdd }: {
  onManage: (trip: SavedTrip) => void; trips: SavedTrip[]; selected?: string; onSelect: (trip: SavedTrip) => void; onAdd: () => void;
}) {
  return <View style={styles.chips}>
    {trips.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipList}
      style={styles.chipScroll}>
      {trips.map(trip => {
        const current = trip.id === selected;
        const label = journeyChipLabel(trip);
        return <Pressable key={trip.id} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: current }}
          accessibilityHint="Hold to manage this shortcut" onLongPress={() => onManage(trip)} onPress={() => onSelect(trip)} style={styles.chipTarget}>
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
  actions: { gap: 8 },
  eyebrow: { color: color.lilacText, fontSize: 13 },
  welcomeCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    padding: 14,
    gap: 8,
  },
  welcomeTitle: { fontSize: 15.5 },
  welcomeCopy: { fontSize: 13, lineHeight: 18 },
  sharing: { borderRadius: 14, borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', paddingHorizontal: 9, minHeight: 53, flexDirection: 'row', alignItems: 'center', gap: 8 },
  sharingCopy: { flex: 1, minWidth: 0, gap: 1 },
  sharingDetail: { fontSize: 11, lineHeight: 16 },
  inlineAction: { minHeight: 44, minWidth: 44, paddingHorizontal: 3 },
  shortcuts: { flexDirection: 'row', gap: 7 },
  shortcut: { flex: 1, minHeight: 44, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, paddingHorizontal: 3, borderWidth: 1, borderColor: color.line, borderRadius: 12, backgroundColor: '#FFFCFA' },
  shortcutText: { fontSize: 13, lineHeight: 17, textAlign: 'center' },
  travelIconBtn: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#DCCEEA', borderRadius: 12, backgroundColor: '#F6F1FC' },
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
