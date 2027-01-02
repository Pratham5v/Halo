import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { trackEvent } from '../analytics';
import { scheduleCheckinReminder } from '../checkin-notifications';
import { circleDisplayName, type Circle, type SavedTrip } from '../api';
import { AvatarStack, Button, color, Dock, Icon, Notice, Page, Quiet, Row, Strong } from '../components/ui';
import { buildExtraPeople, JourneySharingSheet, formatSharingSummary, getCircleMemberIds, resolveExtraRecipientIds, resolveSelectedMemberIds, toggleMemberSelection } from '../components/JourneySharingPicker';
import { SlidingPill } from '../components/Motion';
import { PlacePicker, type JourneyStop } from '../components/PlacePicker';
import { SavePlaceSheet } from '../components/SavePlaceSheet';
import { SessionNotice } from '../components/SessionNotice';
import { TimeWheelPicker } from '../components/TimeWheelPicker';
import { clearPlanDraft, readPlanDraft, savePlanDraft, setPlanReturnTarget } from '../plan-draft';
import { eligibleCircles, estimateArrival, journeyCircle, modes, type TravelMode } from '../saved-journeys';
import { formatTime, useAction, useSession } from '../session';
import { findMatchingSavedPlace, readJourneyPrefs, readSavedPlaces, savedPlaceIcon, saveJourneyPrefs, saveSavedPlace, type SavedPlace } from '../user-preferences';

import { PreviewMap } from '../components/RealJourneyMap';
import { directions, type Route } from '../directions';

import { s, sf } from '../layout';
type Editor = 'eta' | 'grace' | 'sharing';
const alertOptions = [5, 10, 15, 20, 30, 45, 60];

export default function PlanJourney() {
  const { tripId, circleId, sharing, imported, sourceLabel, fromChip } = useLocalSearchParams<{
    tripId?: string;
    circleId?: string;
    sharing?: string;
    imported?: string;
    sourceLabel?: string;
    fromChip?: string;
  }>();
  const { data, account } = useSession();
  const trip = data?.trips.find(item => item.id === tripId);
  const circles = data ? eligibleCircles(data.circles, data.me.id) : [];
  const back = () => router.canGoBack() ? router.back() : router.replace('/');

  if ((tripId && !trip) || !data) {
    return <Page onBack={back} headerTitle="Plan your journey">
      {data ? <Notice text="This saved journey is no longer available." /> : <SessionNotice />}
    </Page>;
  }

  const draftKey = `${account}/${tripId ?? 'new'}`;
  const leaveBack = () => {
    clearPlanDraft(draftKey);
    back();
  };

  return <PlanForm key={draftKey} draftKey={draftKey} tripId={tripId} trip={trip} circles={circles} circleId={circleId}
    ownerId={data.me.id} showSharing={sharing === 'open'} isFromQuickChip={fromChip === '1'}
    importedLabel={imported === '1' ? (sourceLabel || 'Shared link') : undefined}
    back={leaveBack} />;
}

function PlanForm({ draftKey, tripId, trip, circles, circleId, ownerId, showSharing, isFromQuickChip, importedLabel, back }: {
  draftKey: string; tripId?: string; trip?: SavedTrip; circles: Circle[]; circleId?: string; ownerId: number; showSharing: boolean; isFromQuickChip: boolean; importedLabel?: string; back: () => void;
}) {
  useEffect(() => {
    trackEvent('plan_journey_opened', {
      is_saved_trip: Boolean(trip),
      is_from_quick_chip: isFromQuickChip,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { api, isDemo, refresh, data } = useSession();
  const action = useAction();
  const [initialDraft] = useState(() => readPlanDraft(draftKey));
  const [mode, setMode] = useState<TravelMode>(initialDraft?.mode ?? trip?.default_mode ?? 'cab');
  const [plate, setPlate] = useState(initialDraft?.plate ?? '');
  const [plateExpanded, setPlateExpanded] = useState(Boolean(initialDraft?.plate?.trim()));
  const [selectedCircle, setSelectedCircle] = useState(initialDraft?.selectedCircle || circleId || trip?.default_circle_id || '');
  const [selectedMemberIds, setSelectedMemberIds] = useState<number[]>(initialDraft?.selectedMemberIds ?? []);
  const [extraRecipientIds, setExtraRecipientIds] = useState<number[]>(initialDraft?.extraRecipientIds ?? []);
  const [shareRoute, setShareRoute] = useState(initialDraft?.shareRoute ?? false);
  const [grace, setGrace] = useState(initialDraft?.grace ?? trip?.default_grace_minutes ?? 10);
  useEffect(() => {
    if (trip || initialDraft) return;
    let active = true;
    void readJourneyPrefs(ownerId).then(prefs => {
      if (!active) return;
      setMode(prefs.defaultMode);
      setGrace(prefs.defaultGraceMinutes);
    });
    return () => { active = false; };
  }, [initialDraft, ownerId, trip]);
  const [eta, setEta] = useState(() => initialDraft?.eta ?? estimateArrival(trip?.estimated_minutes ?? 20));
  const etaCustomizedRef = useRef(Boolean(initialDraft?.eta));
  const handleRouteEta = useCallback((nextEta: number, force = false) => {
    if (force || !etaCustomizedRef.current) {
      etaCustomizedRef.current = false;
      setEta(nextEta);
    }
  }, []);
  const [editor, setEditor] = useState<Editor | null>(showSharing ? 'sharing' : null);
  const [from, setFrom] = useState<JourneyStop | null>(initialDraft?.from ?? null);
  const [to, setTo] = useState<JourneyStop | null>(initialDraft?.to ?? null);
  const [picker, setPicker] = useState<'from' | 'to' | null>(null);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const [saveTarget, setSaveTarget] = useState<'from' | 'to' | null>(null);
  useEffect(() => {
    let active = true;
    void readSavedPlaces(ownerId).then(items => {
      if (active) setSavedPlaces(items);
    });
    return () => { active = false; };
  }, [ownerId, picker]);
  const circle = journeyCircle(circles, selectedCircle);
  const allCircleMemberIds = getCircleMemberIds(circle, ownerId);
  const allCircleMembers = circle
    ? allCircleMemberIds
        .map(id => circle.members.find(member => member.user_id === id))
        .filter((member): member is NonNullable<typeof member> => Boolean(member))
    : [];
  const effectiveMemberIds = resolveSelectedMemberIds(selectedMemberIds, allCircleMemberIds);
  const activeMembers = effectiveMemberIds.length
    ? allCircleMembers.filter(member => effectiveMemberIds.includes(member.user_id))
    : allCircleMembers;
  const extraPeople = buildExtraPeople({
    allCircles: circles,
    emergencyContacts: data?.emergencyContacts ?? [],
    selectedCircle: circle,
    ownerId,
  });
  const effectiveExtraIds = resolveExtraRecipientIds(extraRecipientIds, extraPeople);
  const activeExtras = extraPeople.filter(person => effectiveExtraIds.includes(person.userId));
  const people = [
    ...activeMembers.map(member => member.name || 'Circle member'),
    ...activeExtras.map(person => person.name),
  ];
  const showPlate = mode === 'transit' || mode === 'cab';
  const normalizedPlate = plate.trim().toUpperCase();
  const validPlate = !showPlate || /^[A-Z0-9 -]*$/.test(normalizedPlate);
  const origin = trip?.origin_current ? from?.place : trip?.origin_place ?? from?.place;
  const destination = trip?.destination_place ?? to?.place;
  const routeKey = JSON.stringify([origin, destination, mode]);
  const alertAt = eta + grace * 60_000;
  const canDemoRoute = Boolean(isDemo && trip && !trip.origin_current && !trip.origin_place && !trip.destination_place);
  const canChangeSharing = canDemoRoute || circles.length > 0;
  const ready = trip ? !trip.origin_current || Boolean(from) : Boolean(from && to);
  const availableGrace = alertOptions.includes(grace) ? alertOptions : [...alertOptions, grace].sort((a, b) => a - b);
  useEffect(() => {
    if (Platform.OS !== 'android' || !picker) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { setPicker(null); return true; });
    return () => listener.remove();
  }, [picker]);

  function toggleEditor(next: Editor) {
    action.clear();
    setEditor(current => current === next ? null : next);
  }

  function start() {
    if (!api || !circle || !ready || !validPlate || editor === 'eta' || (!trip && !(from && to))) return;
    Keyboard.dismiss();
    void action.run(async () => {
      if (eta <= Date.now()) throw new Error('Set an arrival time in the future.');
      const result = await api.start({
        work_shift_id: data?.shift?.id,
        circle_id: circle.id,
        ...(effectiveMemberIds.length ? { recipient_ids: effectiveMemberIds } : {}),
        ...(effectiveExtraIds.length ? { extra_recipient_ids: effectiveExtraIds } : {}),
        ...(trip ? { saved_trip_id: trip.id, ...(trip.origin_current && from ? { origin_label: from.label } : {}) }
          : from && to ? { route: {
            origin_label: from.label, origin_place: from.place,
            destination_label: to.label, destination_place: to.place,
          } } : {}),
        expected_arrival_at: new Date(eta).toISOString(),
        is_checkin: false,
        note: '',
        grace_minutes: grace,
        travel_mode: mode,
        vehicle_plate: showPlate ? normalizedPlate : '',
        sharing_mode: canDemoRoute && shareRoute ? 'demo_route' : 'updates_only',
      });
      void scheduleCheckinReminder({
        journeyId: result.id,
        expectedArrivalAt: new Date(eta).toISOString(),
        label: trip?.destination_label ?? to?.label,
        isCheckin: false,
      });
      trackEvent('journey_started', {
        mode,
        has_extras: effectiveExtraIds.length > 0,
        filtered_members: effectiveMemberIds.length > 0,
        sharing_mode: canDemoRoute && shareRoute ? 'live' : 'updates_only',
        is_saved_trip: Boolean(trip),
        is_from_quick_chip: isFromQuickChip,
        has_vehicle_plate: Boolean(showPlate && normalizedPlate),
        grace_minutes: grace,
      });
      void saveJourneyPrefs(ownerId, { defaultMode: mode, defaultGraceMinutes: grace as 5 | 10 | 15 }).catch(() => undefined);
      clearPlanDraft(draftKey);
      void refresh();
      router.replace({ pathname: '/journey/[id]', params: { id: result.id } });
    });
  }

  if (picker) return <PlacePicker origin={picker === 'from'} onBack={() => setPicker(null)} onChoose={stop => {
    etaCustomizedRef.current = false;
    if (picker === 'from') setFrom(stop); else setTo(stop);
    setPicker(null);
  }} />;

  return (
    <Page onBack={back} headerTitle="Plan your journey" contentStyle={styles.pageContent} footer={<Dock>
      <Notice text={action.error} />
      <Button label="Start journey" icon="arrow-forward" onPress={start} busy={action.busy}
        disabled={!circle || !ready || !validPlate || editor === 'eta'} />
    </Dock>}>
      {importedLabel ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, backgroundColor: color.lilac, borderWidth: 1, borderColor: '#DED1F2' }}>
          <Icon name="checkmark-circle" size={16} tint={color.violet} />
          <Quiet style={{ flex: 1, fontSize: 12.5, color: color.ink }}>
            Imported from <Strong style={{ fontSize: 12.5, color: color.violet }}>{importedLabel}</Strong>. Check your details and start.
          </Quiet>
        </View>
      ) : null}
      <View style={styles.routeCard}>
        <View style={styles.routeInner}>
          {!trip || trip.origin_current ? (
            <StopRow
              title="From"
              placeholder="Choose a starting point"
              stop={from}
              savedPlaces={savedPlaces}
              onPress={() => setPicker('from')}
              onSave={() => setSaveTarget('from')}
            />
          ) : <View style={styles.stop}>
            <Icon name="radio-button-on" size={17} tint={color.violet} /><Quiet>From</Quiet><Strong style={styles.place}>{trip.origin_label}</Strong>
          </View>}
          {trip ? <View style={[styles.stop, !trip.origin_current && styles.divider]}><Icon name="home-outline" size={17} tint={color.violet} /><Quiet>To</Quiet><Strong style={styles.place}>{trip.destination_label}</Strong></View>
            : (
              <StopRow
                title="To"
                placeholder="Choose a destination"
                stop={to}
                savedPlaces={savedPlaces}
                onPress={() => setPicker('to')}
                onSave={() => setSaveTarget('to')}
                isLast
              />
            )}
        </View>
      </View>

      <View style={styles.modeSection}>
        <SlidingPill
          count={modes.length}
          activeIndex={Math.max(0, modes.findIndex(item => item.id === mode))}
          inset={4}
          containerStyle={styles.modes}
          pillStyle={styles.modeSlider}
        >
          {modes.map(item => <Pressable key={item.id} accessibilityRole="radio" accessibilityState={{ checked: mode === item.id }}
            onPress={() => {
              if (item.id === 'transit') {
                router.push('/delhi-metro');
                return;
              }
              setMode(item.id);
              action.clear();
            }} style={styles.mode}>
            {mode === item.id ? <Strong style={styles.modeLabel}>{item.name}</Strong> : <Quiet style={styles.modeLabel}>{item.name}</Quiet>}
          </Pressable>)}
        </SlidingPill>
        {showPlate ? (
          plateExpanded || plate.trim() ? (
            <View style={styles.plate}>
              <Quiet>Plate number</Quiet>
              <TextInput
                accessibilityLabel="Plate number"
                style={styles.plateText}
                value={plate}
                maxLength={20}
                autoFocus={plateExpanded && !plate.trim()}
                autoCapitalize="characters"
                autoCorrect={false}
                autoComplete="off"
                underlineColorAndroid="transparent"
                placeholder="e.g. HR 26 AB 1234"
                placeholderTextColor={color.muted}
                onChangeText={value => { setPlate(value); action.clear(); }}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={plate.trim() ? 'Clear plate number' : 'Hide plate number'}
                hitSlop={8}
                onPress={() => {
                  setPlate('');
                  setPlateExpanded(false);
                  action.clear();
                }}
                style={styles.plateDismiss}
              >
                <Icon name="close-circle-outline" size={17} tint={color.muted} />
              </Pressable>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => setPlateExpanded(true)}
              style={({ pressed }) => [styles.plateLink, pressed && { opacity: 0.7 }]}
            >
              <Icon name="add" size={15} tint={color.violet} />
              <Strong style={styles.plateLinkText}>Add plate number</Strong>
              <Quiet style={styles.plateOptional}>· Optional</Quiet>
            </Pressable>
          )
        ) : null}
        {!validPlate ? <Notice text="Use letters, numbers, spaces, or hyphens for the plate." /> : null}
      </View>

      <View style={styles.group}>
        {mode === 'transit' ? <Quiet>Set your arrival time manually for Metro rides.</Quiet> :
          origin && destination ? <PlanPreview key={routeKey} from={origin} to={destination} walking={mode === 'walk'} currentEta={eta} onApplyEta={handleRouteEta} /> :
          ready && <Quiet>Choose two places with coordinates to preview a route.</Quiet>}
        <Animated.View layout={LinearTransition.duration(210).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System)} style={styles.timingWrap}>
          <View style={styles.timingCard}>
            <TimingField label="Arrive by" value={formatTime(new Date(eta).toISOString())} expanded={editor === 'eta'} onPress={() => toggleEditor('eta')} />
            <View style={styles.timingDivider} />
            <TimingField label="Grace time" value={`${grace} min`} expanded={editor === 'grace'} onPress={() => toggleEditor('grace')} />
          </View>
          {editor === 'eta' ? <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)} style={styles.etaPopover}>
            <View pointerEvents="none" style={styles.etaNotch} />
            <TimeWheelPicker timestamp={eta} onChange={next => { etaCustomizedRef.current = true; setEta(next); }} />
          </Animated.View> : editor === 'grace' ? <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(110)} style={styles.graceOptions} accessibilityRole="radiogroup" accessibilityLabel="Grace time">
            {availableGrace.map(minutes => <Pressable key={minutes} accessibilityRole="radio" accessibilityState={{ checked: minutes === grace }}
              onPress={() => { setGrace(minutes); setEditor(null); }} style={[styles.graceChoice, minutes === grace && styles.selected]}>
              <Strong style={styles.modeLabel}>{minutes} min</Strong>
            </Pressable>)}
          </Animated.View> : null}
        </Animated.View>
        {circle ? (
          <Quiet numberOfLines={1} ellipsizeMode="tail" style={{ fontSize: sf(12.5), lineHeight: sf(17) }}>
            Alerts {circleDisplayName(circle, data?.me.id)} at <Strong style={{ fontSize: sf(12.5), lineHeight: sf(17) }}>{formatTime(new Date(alertAt).toISOString())}</Strong>{new Date(alertAt).toDateString() !== new Date().toDateString() ? ' tomorrow' : ''} if missed.
          </Quiet>
        ) : null}
      </View>

      <Pressable
        accessibilityRole={canChangeSharing ? 'button' : undefined}
        disabled={!canChangeSharing}
        onPress={() => setEditor('sharing')}
        style={({ pressed }) => [styles.sharing, canChangeSharing && pressed && { opacity: 0.78 }]}
      >
        <AvatarStack names={people} />
        <View style={styles.sharingText}>
          <Strong numberOfLines={1}>{circle?.name ?? 'Choose a circle'}</Strong>
          <Quiet numberOfLines={1} ellipsizeMode="tail">
            {formatSharingSummary({ circle, ownerId, selectedMemberIds: effectiveMemberIds, extraPeople, extraRecipientIds: effectiveExtraIds, hasCircles: circles.length > 0 })}
          </Quiet>
        </View>
        {canChangeSharing ? (
          <Strong style={{ color: color.violet, fontSize: sf(14), paddingHorizontal: s(4) }}>
            {circle ? 'Change' : 'Choose'}
          </Strong>
        ) : !circle ? (
          <Button label="Circles" variant="link" style={styles.change}
            onPress={() => {
              savePlanDraft(draftKey, {
                tripId,
                circleId,
                mode,
                plate,
                selectedCircle,
                selectedMemberIds: effectiveMemberIds,
                extraRecipientIds: effectiveExtraIds,
                shareRoute,
                grace,
                eta,
                from,
                to,
              });
              setPlanReturnTarget(draftKey);
              router.navigate('/circles');
            }} />
        ) : null}
      </Pressable>
      {canChangeSharing ? (
        <JourneySharingSheet
          visible={editor === 'sharing'}
          circles={circles}
          selectedCircle={circle}
          ownerId={ownerId}
          selectedMemberIds={effectiveMemberIds}
          extraPeople={extraPeople}
          extraRecipientIds={effectiveExtraIds}
          onSelectCircle={id => {
            setSelectedCircle(id);
            setSelectedMemberIds([]);
            setExtraRecipientIds([]);
            setShareRoute(false);
          }}
          onToggleMember={userId => {
            setSelectedMemberIds(prev => toggleMemberSelection(prev, userId, allCircleMemberIds));
          }}
          onSelectWholeCircle={() => setSelectedMemberIds([])}
          onToggleExtra={userId => {
            setExtraRecipientIds(prev => { const clean = resolveExtraRecipientIds(prev, extraPeople); return clean.includes(userId) ? clean.filter(id => id !== userId) : [...clean, userId]; });
          }}
          onClose={() => setEditor(null)}
        />
      ) : null}

      <View style={styles.pocketCard}>
        <Row
          title="Pocket check"
          detail="Keys, wallet, charger & ID before leaving"
          leading={<Icon name="checkmark-circle-outline" size={18} tint={color.violet} />}
          onPress={() => router.push({ pathname: '/travel-pocket-check', params: { mode: 'daily' } })}
        />
      </View>
      {saveTarget && (saveTarget === 'from' ? from : to) ? (() => {
        const targetStop = (saveTarget === 'from' ? from : to)!;
        return (
          <SavePlaceSheet
            name={targetStop.place?.name || targetStop.label}
            address={targetStop.place?.address}
            existing={savedPlaces}
            onSave={async label => {
              const next = await saveSavedPlace(ownerId, {
                label,
                name: targetStop.place?.name || targetStop.label,
                address: targetStop.place?.address,
                latitude: targetStop.place?.latitude ?? null,
                longitude: targetStop.place?.longitude ?? null,
              });
              setSavedPlaces(next);
              if (saveTarget === 'from') setFrom({ ...targetStop, label });
              else setTo({ ...targetStop, label });
              setSaveTarget(null);
            }}
            onClose={() => setSaveTarget(null)}
          />
        );
      })() : null}
    </Page>
  );
}

function StopRow({
  title,
  placeholder,
  stop,
  savedPlaces,
  onPress,
  onSave,
  isLast,
}: {
  title: string;
  placeholder: string;
  stop: JourneyStop | null;
  savedPlaces: SavedPlace[];
  onPress: () => void;
  onSave: () => void;
  isLast?: boolean;
}) {
  const match = stop ? findMatchingSavedPlace(savedPlaces, stop) : undefined;
  const shortLabel = stop
    ? stop.label.length > 26
      ? `${stop.label.slice(0, 26).trim()}…`
      : stop.label
    : '';
  return (
    <View>
      <View style={styles.stopRowPad}>
        <Row
          title={title}
          detail={stop?.label ?? placeholder}
          leading={<Icon name={match ? savedPlaceIcon(match.label) : 'locate-outline'} size={17} tint={color.violet} />}
          onPress={onPress}
        />
      </View>
      {stop && !stop.current && !match ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Save ${stop.label} for future trips`}
          onPress={onSave}
          style={({ pressed }) => [
            styles.saveStrip,
            !isLast && styles.saveStripBorderBottom,
            pressed && { opacity: 0.72 },
          ]}
        >
          <View style={styles.saveStripLeft}>
            <Icon name="bookmark-outline" size={15} tint={color.violet} />
            <Quiet style={styles.saveStripLabel}>
              Save “{shortLabel}”
            </Quiet>
          </View>
          <Strong style={styles.saveStripAction}>Save</Strong>
        </Pressable>
      ) : null}
    </View>
  );
}

function TimingField({ label, value, expanded, onPress }: { label: string; value: string; expanded: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${value}`} accessibilityState={{ expanded }}
    onPress={onPress} style={[styles.timeField, expanded && styles.selected]}>
    <Quiet>{label}</Quiet>
    <View style={styles.timeValue}>
      <Strong style={styles.timeNumber}>{value}</Strong>
      <View style={expanded ? styles.chevronOpen : undefined}>
        <Icon name="chevron-down" size={15} tint={expanded ? color.violet : color.muted} />
      </View>
    </View>
  </Pressable>;
}

const styles = StyleSheet.create({
  group: { gap: s(6) },
  route: { borderRadius: s(14), borderWidth: 1, borderColor: color.line, paddingHorizontal: s(12), backgroundColor: '#FFFCFA' },
  routeCard: { borderRadius: s(14), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', overflow: 'hidden' },
  routeInner: {},
  stopRowPad: { paddingHorizontal: s(12) },
  stop: { minHeight: s(44), flexDirection: 'row', alignItems: 'center', gap: s(9), paddingHorizontal: s(12) },
  divider: { borderTopWidth: 1, borderColor: color.line },
  place: { flex: 1, textAlign: 'right', paddingVertical: s(7) },
  modes: { backgroundColor: '#F0E9EF', borderRadius: s(11), flexDirection: 'row', gap: s(4), padding: s(4) },
  mode: { flex: 1, minHeight: s(44), borderRadius: s(8), alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
  modeSlider: { borderRadius: s(8), borderWidth: 1, borderColor: '#C9B7F1', backgroundColor: color.lilac },
  modeLabel: { fontSize: sf(13), textAlign: 'center' },
  selected: { borderColor: '#C9B7F1', backgroundColor: color.lilac },
  pageContent: { gap: s(15), paddingBottom: s(18) },
  modeSection: { gap: s(8) },
  plate: { minHeight: s(44), flexDirection: 'row', gap: s(8), alignItems: 'center', paddingLeft: s(12), paddingRight: s(6), borderWidth: 1, borderColor: color.line, borderRadius: s(12), backgroundColor: '#FFFCFA' },
  plateDismiss: { minWidth: s(32), minHeight: s(32), alignItems: 'center', justifyContent: 'center' },
  plateLink: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: s(5), paddingVertical: s(2), paddingHorizontal: s(2) },
  plateLinkText: { fontSize: sf(13), color: color.violet },
  plateOptional: { fontSize: sf(12.5), color: color.muted },
  plateText: { fontFamily: 'DMSans_700Bold', fontSize: sf(14), color: color.ink, paddingHorizontal: s(10), minHeight: s(44), minWidth: 0, flex: 1, textAlign: 'right' },
  timingWrap: { gap: 0 },
  timingCard: { flexDirection: 'row', alignItems: 'stretch', borderWidth: 1, borderColor: color.line, borderRadius: s(14), backgroundColor: '#FFFCFA', overflow: 'hidden' },
  timingDivider: { width: StyleSheet.hairlineWidth, backgroundColor: color.line, marginVertical: s(10) },
  etaPopover: {
    marginTop: s(10),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(16),
    paddingVertical: s(6),
    paddingHorizontal: s(8),
    shadowColor: '#2D2044',
    shadowOffset: { width: 0, height: s(10) },
    shadowOpacity: 0.12,
    shadowRadius: 20,
    elevation: 6,
  },
  etaNotch: {
    position: 'absolute',
    top: -8,
    left: '22%',
    width: s(14),
    height: s(14),
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderColor: color.line,
    transform: [{ rotate: '45deg' }],
  },
  timeField: { flex: 1, paddingHorizontal: s(14), paddingVertical: s(10), backgroundColor: 'transparent' },
  timeValue: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(4) },
  timeNumber: { fontSize: sf(17), flexShrink: 1 },
  chevronOpen: { transform: [{ rotate: '180deg' }] },
  editor: { borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', borderRadius: s(16), padding: s(10), gap: s(8) },
  graceOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: s(5), paddingVertical: s(4) },
  graceChoice: { minHeight: s(44), paddingHorizontal: s(12), justifyContent: 'center', borderWidth: 1, borderColor: color.line, borderRadius: s(22) },
  sharing: { borderTopWidth: 1, borderColor: color.line, flexDirection: 'row', alignItems: 'center', gap: s(8), paddingTop: s(9) },
  sharingText: { flex: 1, gap: 1 },
  change: { minHeight: s(44), paddingHorizontal: 2 },
  saveStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(10),
    minHeight: s(42),
    paddingHorizontal: s(14),
    paddingVertical: s(9),
    backgroundColor: '#F7F3FD',
  },
  saveStripBorderBottom: { borderBottomWidth: 1, borderBottomColor: color.line },
  saveStripLeft: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: s(8) },
  saveStripLabel: { flex: 1, fontSize: sf(13), lineHeight: sf(18), color: color.ink },
  saveStripAction: { fontSize: sf(13), lineHeight: sf(18), color: color.violet },
  previewCard: { borderRadius: s(18), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', overflow: 'hidden', position: 'relative' },
  mapEtaPill: {
    position: 'absolute',
    top: s(10),
    left: s(10),
    paddingHorizontal: s(11),
    paddingVertical: s(6),
    borderRadius: 999,
    backgroundColor: 'rgba(255, 252, 250, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(231, 220, 232, 0.85)',
    boxShadow: '0 4px 12px rgba(48, 19, 51, 0.12)',
  },
  mapEtaText: { fontSize: sf(12.5), lineHeight: sf(16), color: color.ink, fontVariant: ['tabular-nums'] },
  mapRefreshPill: {
    position: 'absolute',
    top: s(10),
    right: s(10),
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 252, 250, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(231, 220, 232, 0.85)',
    boxShadow: '0 4px 12px rgba(48, 19, 51, 0.12)',
  },
  pocketCard: {
    borderWidth: 1,
    borderColor: '#E4DAF5',
    borderRadius: s(14),
    backgroundColor: '#F7F3FD',
    paddingHorizontal: s(12),
    overflow: 'hidden',
  },
});

function PlanPreview({ from, to, walking, currentEta, onApplyEta }: {
  from: { latitude: number; longitude: number }; to: { latitude: number; longitude: number };
  walking: boolean; currentEta: number; onApplyEta: (value: number, force?: boolean) => void;
}) {
  const [attempt, setAttempt] = useState(1);
  const [result, setResult] = useState<(Route & { eta: number }) | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    const timer = setTimeout(() => controller.abort(), 12000);
    void directions([from.longitude, from.latitude], [to.longitude, to.latitude], walking, controller.signal)
      .then(route => {
        if (!current) return;
        const routeEta = estimateArrival(route.minutes);
        setResult({ ...route, eta: routeEta });
        onApplyEta(routeEta);
      })
      .catch(() => { if (current) setError(true); }).finally(() => clearTimeout(timer));
    return () => { current = false; clearTimeout(timer); controller.abort(); };
  }, [attempt, from.latitude, from.longitude, to.latitude, to.longitude, walking, onApplyEta]);
  const busy = !error && !result;
  const etaDiffers = Boolean(result && Math.abs(result.eta - currentEta) >= 60_000);
  const refreshRoute = () => {
    setResult(null);
    setError(false);
    setAttempt(attempt + 1);
  };
  return <View style={{ gap: 8 }}>
    {result && <>
      <View style={styles.previewCard}>
        <PreviewMap points={result.points} congestion={result.congestion} height={s(222)} embedded />
        <View pointerEvents="none" style={styles.mapEtaPill}>
          <Strong style={styles.mapEtaText}>{result.km.toFixed(1)} km · {result.minutes} min</Strong>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh route estimate"
          hitSlop={10}
          onPress={refreshRoute}
          style={({ pressed }) => [styles.mapRefreshPill, pressed && { opacity: 0.72 }]}
        >
          <Icon name="refresh-outline" size={16} tint={color.ink} />
        </Pressable>
      </View>
      {etaDiffers ? (
        <Button variant="secondary" label={'Use route ETA · ' + formatTime(new Date(result.eta).toISOString())} onPress={() => onApplyEta(result.eta, true)} />
      ) : null}
    </>}
    {busy ? <Quiet>Fetching route ETA…</Quiet> : null}
    {!result && error ? <Quiet>Route unavailable. You can still set an arrival time.</Quiet> : null}
    {!result ? (
      <Button label={error ? 'Retry route' : 'Fetching route…'} variant="secondary"
        busy={busy} disabled={busy} onPress={refreshRoute} />
    ) : null}
  </View>;
}
