import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { BackHandler, Modal, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import type { Circle, SavedTrip } from '../api';
import { PlacePicker, type JourneyStop } from '../components/PlacePicker';
import { PreviewMap } from '../components/RealJourneyMap';
import { directions, type Route } from '../directions';
import { SessionNotice } from '../components/SessionNotice';
import { Button, color, Copy, Disclosure, Dock, Field, Icon, Notice, Page, Quiet, Row, Strong, Title } from '../components/ui';
import { modes, type TravelMode } from '../saved-journeys';
import { useSeasonalTheme } from '../seasonal-theme';
import { useAction, useSession } from '../session';

import { s, sf } from '../layout';
const back = () => router.canGoBack() ? router.back() : router.replace('/');

export function openJourneyPlan(trip: SavedTrip) {
  router.push({ pathname: '/plan-journey', params: { tripId: trip.id } });
}

export function SavedJourneys() {
  const { api, data, refresh, refreshing } = useSession();
  const action = useAction();
  const [deletingTrip, setDeletingTrip] = useState<SavedTrip | null>(null);
  const closeDelete = () => { setDeletingTrip(null); action.clear(); };
  const confirmDelete = () => {
    if (!api || !deletingTrip) return;
    void action.run(async () => {
      await api.deleteTrip(deletingTrip.id);
      await refresh();
      closeDelete();
    });
  };
  return (
    <Page onBack={back} onRefresh={() => void refresh()} refreshing={refreshing} footer={<Dock>
      <Button label="New saved journey" icon="add" onPress={() => router.push('/save-journey')} />
    </Dock>}>
      <View style={styles.heading}>
        <Title compact>Saved journeys</Title>
        <Copy>Choose a journey to plan, or edit and remove defaults.</Copy>
      </View>
      <SessionNotice />
      {data?.trips.length ? <View style={styles.list}>
        {data.trips.map(trip => (
          <SavedJourneyRow key={trip.id} trip={trip} editable onDelete={() => { action.clear(); setDeletingTrip(trip); }} />
        ))}
      </View> : data ? <Quiet>Save a commute or regular outing to use it again.</Quiet> : null}
      {deletingTrip ? (
        <Modal transparent animationType="fade" onRequestClose={() => !action.busy && closeDelete()}>
          <View style={deleteStyles.backdrop}>
            <Pressable style={{ flex: 1 }} accessibilityLabel="Close" disabled={action.busy} onPress={closeDelete} />
            <View style={deleteStyles.sheet}>
              <Title compact>Delete {deletingTrip.name}?</Title>
              <Quiet>This removes the saved journey. Your past trip history stays.</Quiet>
              <Notice text={action.error} />
              <Button label="Delete saved journey" variant="danger" busy={action.busy} onPress={confirmDelete} />
              <Button label="Cancel" variant="link" disabled={action.busy} onPress={closeDelete} />
            </View>
          </View>
        </Modal>
      ) : null}
    </Page>
  );
}

export function SavedJourneyRow({ trip, editable = false, onDelete }: { trip: SavedTrip; editable?: boolean; onDelete?: () => void }) {
  const seasonal = useSeasonalTheme();
  return (
    <View style={styles.listRow}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Plan ${trip.name}`} onPress={() => openJourneyPlan(trip)}
        style={({ pressed }) => [styles.listPress, pressed && styles.pressed]}>
        <View style={[styles.routeIcon, seasonal.isChristmas && { backgroundColor: seasonal.accentSoft }]}><Icon name={trip.is_pinned ? 'pin-outline' : 'arrow-forward'} tint={seasonal.accent} size={17} /></View>
        <View style={styles.rowText}>
          <Strong>{trip.name}</Strong>
          <Quiet style={styles.small}>{trip.origin_label} → {trip.destination_label}</Quiet>
          <Quiet style={styles.small}>{trip.estimated_minutes} min{trip.is_pinned ? ' · Pinned' : ''}</Quiet>
        </View>
        {!editable ? <Icon name="chevron-forward" tint={color.muted} size={16} /> : null}
      </Pressable>
      {editable ? (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${trip.name}`}
            onPress={() => router.push({ pathname: '/save-journey', params: { tripId: trip.id } })}
            style={({ pressed }) => [styles.editIcon, pressed && styles.pressed]}>
            <Icon name="pencil-outline" tint={seasonal.accent} size={18} />
          </Pressable>
          {onDelete ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${trip.name}`}
              onPress={onDelete}
              style={({ pressed }) => [styles.editIcon, pressed && styles.pressed]}>
              <Icon name="close-circle-outline" tint={color.red} size={18} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function SaveJourney() {
  const { tripId } = useLocalSearchParams<{ tripId?: string }>();
  const { data, account } = useSession();
  const trip = data?.trips.find(item => item.id === tripId);
  if (!data || (tripId && !trip)) return <Page onBack={back}>
    <Title compact>{tripId ? 'Edit saved journey' : 'Save a journey'}</Title>
    {data ? <Notice text="This saved journey is no longer available." /> : <SessionNotice />}
  </Page>;
  return <JourneyEditor key={`${account}/${tripId ?? 'new'}`} trip={trip} circles={data.circles} />;
}

function splitJourneyName(trip?: SavedTrip): [string, string] {
  if (!trip) return ['', ''];
  const raw = trip.name.trim();
  const arrowParts = raw.split(/\s*→\s*/);
  if (arrowParts.length === 2 && arrowParts[0] && arrowParts[1]) {
    return [arrowParts[0], arrowParts[1]];
  }
  const toParts = raw.split(/\s+to\s+/i);
  if (toParts.length === 2 && toParts[0] && toParts[1]) {
    return [toParts[0], toParts[1]];
  }
  return ['', raw];
}

function JourneyEditor({ trip, circles }: { trip?: SavedTrip; circles: Circle[] }) {
  const seasonal = useSeasonalTheme();
  const { api, refresh } = useSession();
  const action = useAction();
  const [initialStart, initialEnd] = splitJourneyName(trip);
  const [startName, setStartName] = useState(initialStart);
  const [endName, setEndName] = useState(initialEnd);
  const [from, setFrom] = useState<JourneyStop | null>(() => trip ? {
    label: trip.origin_label, place: trip.origin_place ?? null, current: trip.origin_current,
  } : null);
  const [to, setTo] = useState<JourneyStop | null>(() => trip ? {
    label: trip.destination_label, place: trip.destination_place ?? null,
  } : null);
  const [mode, setMode] = useState<TravelMode>(trip?.default_mode ?? 'cab');
  const [duration, setDuration] = useState(trip ? String(trip.estimated_minutes) : '');
  const [grace, setGrace] = useState(String(trip?.default_grace_minutes ?? 10));
  const [circleId, setCircleId] = useState<string | null>(trip?.default_circle_id ?? null);
  const [quickAccess, setQuickAccess] = useState(trip?.quick_access ?? true);
  const [pinned, setPinned] = useState(Boolean(trip?.is_pinned));
  const [picker, setPicker] = useState<'from' | 'to' | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [circlePicker, setCirclePicker] = useState(false);
  const circle = circles.find(item => item.id === circleId);
  const suggestedName = from && to ? `${from.label} → ${to.label}`.slice(0, 80) : '';
  const durationValid = validMinutes(duration, 1440);
  const graceValid = validMinutes(grace, 60);
  useEffect(() => {
    if (Platform.OS !== 'android' || (!picker && !deleting)) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!action.busy) { setPicker(null); setDeleting(false); }
      return true;
    });
    return () => listener.remove();
  }, [picker, deleting, action.busy]);

  const trimmedStart = startName.trim();
  const trimmedEnd = endName.trim();
  const hasName = Boolean(trimmedStart || trimmedEnd);
  const save = () => {
    if (!api || !from || !to || !durationValid || !graceValid || !hasName) return;
    const combinedName = (
      trimmedStart && trimmedEnd
        ? `${trimmedStart} → ${trimmedEnd}`
        : trimmedStart || trimmedEnd
    ).slice(0, 80);
    void action.run(async () => {
      const body = {
        name: combinedName || suggestedName,
        origin_label: from.label, origin_place: from.place, origin_current: Boolean(from.current),
        destination_label: to.label, destination_place: to.place,
        estimated_minutes: Number(duration), default_mode: mode, default_grace_minutes: Number(grace),
        default_circle_id: circle?.id ?? null, quick_access: quickAccess, is_pinned: pinned,
      };
      if (trip) await api.updateTrip(trip.id, body);
      else await api.createTrip(body);
      await refresh();
      back();
    });
  };

  if (picker) return <PlacePicker origin={picker === 'from'} allowRecurring={picker === 'from'} onBack={() => setPicker(null)}
    onChoose={stop => { if (picker === 'from') setFrom(stop); else setTo(stop); setPicker(null); action.clear(); }} />;

  if (deleting && trip) return <Page onBack={() => { setDeleting(false); action.clear(); }} footer={<Dock>
    <Notice text={action.error} />
    <Button label="Delete saved journey" variant="danger" busy={action.busy} onPress={() => void action.run(async () => {
      if (!api) return;
      await api.deleteTrip(trip.id);
      await refresh();
      back();
    })} />
    <Button label="Keep journey" variant="link" disabled={action.busy} onPress={() => { setDeleting(false); action.clear(); }} />
  </Dock>}>
    <Title compact>Delete {trip.name}?</Title>
    <Copy>This removes the saved journey from Daybook. Your past trips stay in Recent journeys.</Copy>
  </Page>;

  return (
    <Page onBack={back} footer={<Dock>
      <Notice text={action.error} />
      <Button label={trip ? 'Save changes' : 'Save journey'} icon="checkmark" busy={action.busy}
        disabled={!from || !to || !durationValid || !graceValid || !hasName} onPress={save} />
    </Dock>}>
      <View style={styles.heading}>
        <Title compact>{trip ? 'Edit saved journey' : 'Save a journey'}</Title>
        <Copy>Keep the places and defaults you use often.</Copy>
      </View>
      <View style={styles.list}>
        <Row title="From" detail={from ? from.place?.address && from.place.address !== from.label ? `${from.label} · ${from.place.address}` : from.label : 'Choose a starting point'}
          leading={<Icon name="radio-button-on" tint={seasonal.accent} size={18} />} onPress={() => setPicker('from')} />
        <Row title="To" detail={to ? to.place?.address && to.place.address !== to.label ? `${to.label} · ${to.place.address}` : to.label : 'Choose a destination'}
          leading={<Icon name="locate-outline" tint={seasonal.accent} size={18} />} onPress={() => setPicker('to')} />
      </View>
      {from?.place && to?.place ? <SavedRoutePreview from={from.place} to={to.place} walking={mode === 'walk'} onApplyMinutes={mins => setDuration(String(mins))} /> : null}
      <View style={styles.nameGroup}>
        <Strong>Journey name</Strong>
        <View style={styles.nameRow}>
          <TextInput
            accessibilityLabel="Start name"
            placeholder={from?.label || 'Start'}
            placeholderTextColor={color.muted}
            value={startName}
            onChangeText={val => setStartName(val.replace(/→/g, ''))}
            maxLength={38}
            style={styles.nameInput}
          />
          <View style={styles.nameArrowWrap} accessible={false}>
            <Strong style={styles.nameArrow}>→</Strong>
          </View>
          <TextInput
            accessibilityLabel="Destination name"
            placeholder={to?.label || 'Destination'}
            placeholderTextColor={color.muted}
            value={endName}
            onChangeText={val => setEndName(val.replace(/→/g, ''))}
            maxLength={38}
            style={styles.nameInput}
          />
        </View>
        {!hasName ? <Quiet style={{ fontSize: 12 }}>Enter a start name, a destination name, or both.</Quiet> : null}
      </View>
      <View style={styles.defaults}>
        <Strong style={styles.sectionTitle}>Trip defaults</Strong>
        <View style={styles.modes} accessibilityRole="radiogroup" accessibilityLabel="Usual travel mode">
          {modes.map(item => <Pressable key={item.id} accessibilityRole="radio" accessibilityState={{ checked: mode === item.id }}
            onPress={() => setMode(item.id)} style={[styles.mode, mode === item.id && styles.modeSelected]}>
            <Strong style={styles.modeLabel}>{item.name}</Strong>
          </Pressable>)}
        </View>
        <View style={styles.times}>
          <View style={styles.time}><Field label="Duration (min)" value={duration} onChangeText={setDuration}
            keyboardType="number-pad" maxLength={4} placeholder="e.g. 25" /></View>
          <View style={styles.time}><Field label="Grace time (min)" value={grace} onChangeText={setGrace}
            keyboardType="number-pad" maxLength={2} /></View>
        </View>
        {duration && !durationValid ? <Quiet>Enter a duration from 1 to 1440 minutes.</Quiet> : null}
        {!graceValid ? <Quiet>Enter a grace time from 1 to 60 minutes.</Quiet> : null}
        <Row title="Default Circle" detail={circle?.name ?? 'Choose when planning'} expanded={circlePicker}
          leading={<Icon name="people-outline" tint={seasonal.accent} />} onPress={() => setCirclePicker(value => !value)} />
        {circlePicker ? <View style={styles.list}>
          <Row title="Choose when planning" selected={!circle} onPress={() => { setCircleId(null); setCirclePicker(false); }} />
          {circles.map(item => <Row key={item.id} title={item.name} selected={item.id === circle?.id}
            onPress={() => { setCircleId(item.id); setCirclePicker(false); }} />)}
        </View> : null}
        <Pressable accessibilityRole="switch" accessibilityLabel="Quick access" accessibilityState={{ checked: quickAccess }}
          onPress={() => { if (quickAccess) setPinned(false); setQuickAccess(!quickAccess); }} style={styles.pin}>
          <View style={styles.rowText}><Strong>Quick access</Strong><Quiet>Show a shortcut on Daybook.</Quiet></View>
          <View style={[styles.pinTrack, quickAccess && styles.pinTrackSelected]}><View style={styles.pinThumb} /></View>
        </Pressable>
        <Pressable accessibilityRole="switch" accessibilityLabel="Pin to Daybook" accessibilityState={{ checked: pinned }}
          onPress={() => { if (!pinned) setQuickAccess(true); setPinned(!pinned); }} style={({ pressed }) => [styles.pin, pressed && styles.pressed]}>
          <View style={styles.rowText}><Strong>Pin to Daybook</Strong><Quiet>Show this journey first.</Quiet></View>
          <View style={[styles.pinTrack, pinned && styles.pinTrackSelected]}>
            <View style={styles.pinThumb} />
          </View>
        </Pressable>
      </View>
      {trip ? <Disclosure title="Manage this saved journey" icon="book-outline">
        <Button label="Delete saved journey" variant="link" onPress={() => { setDeleting(true); action.clear(); }} />
      </Disclosure> : null}
    </Page>
  );
}

function validMinutes(value: string, max: number) {
  return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= max;
}

const styles = StyleSheet.create({
  heading: { gap: s(4) },
  list: { borderWidth: 1, borderColor: color.line, borderRadius: s(16), backgroundColor: '#FFFCFA', paddingHorizontal: s(11), overflow: 'hidden' },
  listRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: color.line },
  listPress: { flex: 1, minWidth: 0, minHeight: s(74), flexDirection: 'row', alignItems: 'center', gap: s(9), paddingVertical: s(8) },
  routeIcon: { width: s(34), height: s(34), borderRadius: s(17), backgroundColor: color.lilac, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, minWidth: 0, gap: 1 },
  small: { fontSize: sf(12), lineHeight: sf(17) },
  editIcon: { width: s(44), height: s(44), justifyContent: 'center', alignItems: 'center' },
  pressed: { opacity: 0.68 },
  defaults: { padding: s(12), borderWidth: 1, borderColor: color.line, borderRadius: s(16), backgroundColor: '#FFFCFA', gap: s(10) },
  sectionTitle: { fontSize: sf(16) },
  modes: { flexDirection: 'row', gap: s(3), backgroundColor: '#F0E9EF', borderRadius: s(11), padding: s(3) },
  mode: { flex: 1, minHeight: s(44), alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2, borderRadius: s(9) },
  modeSelected: { backgroundColor: color.lilac },
  modeLabel: { fontSize: sf(12), textAlign: 'center' },
  times: { flexDirection: 'row', gap: s(9) },
  time: { flex: 1, minWidth: 0 },
  nameGroup: { gap: s(6) },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: s(8) },
  nameInput: {
    flex: 1,
    minWidth: 0,
    minHeight: s(48),
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(12),
    paddingHorizontal: s(13),
    backgroundColor: '#FFFCFA',
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(15),
    color: color.ink,
  },
  nameArrowWrap: {
    width: s(28),
    height: s(28),
    borderRadius: s(14),
    backgroundColor: color.lilac,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameArrow: { fontSize: sf(15), color: color.violet },
  pin: { flexDirection: 'row', minHeight: s(44), alignItems: 'center', gap: s(7) },
  pinTrack: { width: s(38), height: s(22), borderRadius: s(11), padding: s(3), backgroundColor: color.muted },
  pinTrackSelected: { alignItems: 'flex-end', backgroundColor: color.violet },
  pinThumb: { width: s(16), height: s(16), borderRadius: s(8), backgroundColor: color.white },
});


function SavedRoutePreview({ from, to, walking, onApplyMinutes }: {
  from: { latitude: number; longitude: number };
  to: { latitude: number; longitude: number };
  walking: boolean;
  onApplyMinutes: (minutes: number) => void;
}) {
  const [route, setRoute] = useState<Route | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    void directions([from.longitude, from.latitude], [to.longitude, to.latitude], walking, controller.signal)
      .then(res => { if (current) setRoute(res); })
      .catch(() => { if (current) setRoute(null); });
    return () => { current = false; controller.abort(); };
  }, [from.latitude, from.longitude, to.latitude, to.longitude, walking]);
  const points: [number, number][] = route?.points ?? [[from.longitude, from.latitude], [to.longitude, to.latitude]];
  return (
    <View style={{ gap: 8 }}>
      <PreviewMap points={points} />
      {route ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Strong>{route.km.toFixed(1)} km · {route.minutes} min</Strong>
          <Button variant="link" label={`Use ${route.minutes} min`} onPress={() => onApplyMinutes(route.minutes)} />
        </View>
      ) : null}
    </View>
  );
}


const deleteStyles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#1C153A66' },
  sheet: { padding: s(24), paddingBottom: s(38), gap: s(12), backgroundColor: '#FFFCFA', borderTopLeftRadius: s(28), borderTopRightRadius: s(28) },
});
