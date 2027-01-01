import { trackEvent } from '../analytics';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { circleDisplayName, type SavedTrip } from '../api';
import { DaybookRealMap } from '../components/DaybookRealMap';
import { CrossFadeSlot } from '../components/Motion';
import { SessionNotice } from '../components/SessionNotice';
import { AvatarStack, Button, color, Copy, Dock, Icon, Notice, Page, Quiet, Strong, Title, type IconName } from '../components/ui';
import { eligibleCircles, estimateArrival, journeyChipLabel, journeyCircle } from '../saved-journeys';
import { s, sf, useResponsiveLayout } from '../layout';
import { CHRISTMAS_PALETTE, useSeasonalTheme } from '../seasonal-theme';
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
  const { api, data, profileAvatar, refresh, refreshing, employee, account } = useSession();
  const seasonal = useSeasonalTheme();
  const { narrow, compact } = useResponsiveLayout();
  const [menu, setMenu] = useState<SavedTrip>();
  const [chipsSheetOpen, setChipsSheetOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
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
  const { travelActive, prepared, activeTrip, setTravelActive } = useTravelMode();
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
  if (blocked) return <Page showBrand onSos={()=>router.push('/sos')} onRefresh={refresh} refreshing={refreshing}>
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
    <Button
      label={active ? 'Open journey' : 'Start journey'}
      icon="arrow-forward"
      busy={depart.action.busy}
      festiveTrim={seasonal.isChristmas}
      onPress={() => active ? openActive() : trip && depart.start(trip, eta)}
    />
  </Dock> : null;

  const modePill = !employee && data ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Switch Halo mode"
      onPress={() => setModeMenuOpen(true)}
      hitSlop={10}
      style={({ pressed }) => [styles.modeSwitch, pressed && styles.pressed]}
    >
      <View style={styles.modeDivider} />
      <Quiet numberOfLines={1} style={narrow ? { ...styles.modeSwitchText, fontSize: 13 } : styles.modeSwitchText}>Daily</Quiet>
      <Icon name="chevron-down" size={13} tint={color.muted} />
    </Pressable>
  ) : undefined;

  return <Page showBrand onSos={() => router.push('/sos')} brandAccessory={modePill} onRefresh={() => void refresh()} refreshing={refreshing}
    footer={startDock} contentStyle={styles.content} scrollOnlyWhenNeeded onViewportHeight={setViewportHeight}>
    {!data ? (
      <View style={styles.coldStart}>
        <Title>{employee ? 'Commute' : 'Daybook'}</Title>
        <View style={styles.loadingCard}>
          <ActivityIndicator size="small" color={color.violet} />
          <View style={styles.loadingCopy}>
            <Strong style={styles.loadingTitle}>Checking your journeys…</Strong>
            <Quiet style={styles.welcomeCopy}>
              Looking for any active trip or saved routes.
            </Quiet>
          </View>
        </View>
        <SessionNotice />
      </View>
    ) : active ?
      <ActiveDaybook key={active.id} journey={active} savedTrip={data.trips.find(item => item.id === active.saved_trip_id)}
        profileName={data.me.first_name || undefined} profileAvatar={profileAvatar} viewportHeight={viewportHeight} variant={activeVariant}
        onEditSharing={() => router.push({ pathname: '/trip-sharing', params: { circleId: active.circle_id, journeyId: active.id } })}>
        <Shortcut icon="book-outline" label="All journeys" onPress={allJourneys} />
      </ActiveDaybook> : <>
      <DaybookRealMap trip={trip} profileName={data.me.first_name || undefined} profileAvatar={profileAvatar} variant={trip && !(goingHome && origin === 'work') ? 1 + trips.indexOf(trip) % 3 : 0}
        heightLimit={viewportHeight && actionsHeight ? viewportHeight - actionsHeight - 16 : undefined}
        controls={<JourneyChips onManage={setMenu} trips={trips} selected={trip?.id} onSelect={item => {
          trackEvent('quick_chip_used', { is_pinned: Boolean(item.is_pinned) });
          setSelectedId(item.id);
          depart.action.clear();
        }} onAdd={() => setChipsSheetOpen(true)} />}>
        <CrossFadeSlot transitionKey={trip?.id ?? 'welcome'}>
          {trip && eta ? <>
            <Strong style={seasonal.isChristmas ? { ...styles.eyebrow, color: seasonal.accent } : styles.eyebrow}>{employee ? (account==='WorkMaya'?'Operations · Evening shift':shift?.label) : goingHome ? 'Heading home' : journeyChipLabel(trip)}</Strong>
            <Title compact time={formatTime(new Date(eta).toISOString())}>{`${departure}${arrival} by `}</Title>
          </> : <>
            <Strong style={seasonal.isChristmas ? { ...styles.eyebrow, color: seasonal.accent } : styles.eyebrow}>
              {data.me.first_name ? `Welcome, ${data.me.first_name}` : 'Welcome to Halo'}
            </Strong>
            <Title compact>Where are you headed?</Title>
            <Copy>Halo stays quiet until you need it. Start with your first route or a quick check-in.</Copy>
          </>}
        </CrossFadeSlot>
      </DaybookRealMap>
      <View style={styles.actions} onLayout={event => setActionsHeight(event.nativeEvent.layout.height)}>
        {trip ? <View style={[styles.sharing, compact && styles.sharingCompact, seasonal.isChristmas && { backgroundColor: '#FFFFFF', borderColor: seasonal.cardBorder }]}>
          {names.length ? <AvatarStack names={names.slice(0, 2)} size={narrow ? 28 : 31} /> :
            <Icon name="people-outline" tint={color.violet} size={narrow ? 20 : 22} />}
          <View style={styles.sharingCopy}>
            <Strong numberOfLines={1} ellipsizeMode="tail" style={narrow ? { fontSize: 14 } : undefined}>
              {names.length ? `${names.slice(0, 2).join(' and ')}${names.length > 2 ? ` +${names.length - 2}` : ''}` : 'Choose a circle'}
            </Strong>
            <Quiet numberOfLines={1} ellipsizeMode="tail" style={styles.sharingDetail}>
              {employee ? 'Shift manager · Updates only' : circle ? `${circleDisplayName(circle, data?.me.id)} · Updates only` : 'Choose who gets journey updates'}
            </Quiet>
          </View>
          <Button label={employee?'Plan':'Edit'} variant="link" style={styles.inlineAction} onPress={() => depart.plan(trip, !employee)} />
        </View> : !employee ? (
          <View style={[styles.welcomeCard, seasonal.isChristmas && { backgroundColor: '#FFFFFF', borderColor: CHRISTMAS_PALETTE.line }]}>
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
              accessibilityLabel="Open Metro companion"
              onPress={() => router.push('/delhi-metro')}
              style={({ pressed }) => [
                styles.travelIconBtn,
                seasonal.isChristmas && { borderColor: seasonal.accentBorder, backgroundColor: seasonal.accentSoft },
                pressed && styles.pressed,
              ]}
            >
              <Icon name="metro" size={19} tint={seasonal.isChristmas ? seasonal.accent : color.violet} />
            </Pressable>
          ) : null}
        </View>
        <SessionNotice />
      </View>
    </>}
    {chipsSheetOpen && <Modal transparent animationType="fade" onRequestClose={() => !manage.busy && setChipsSheetOpen(false)}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#1C153A55' }}>
        <Pressable style={{ flex: 1 }} accessibilityLabel="Close" disabled={manage.busy} onPress={() => setChipsSheetOpen(false)} />
        <View style={styles.modeSheet}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Strong style={{ fontSize: 18 }}>Quick shortcuts</Strong>
            <Pressable onPress={() => setChipsSheetOpen(false)} accessibilityRole="button" hitSlop={8}>
              <Strong style={{ fontSize: 14, color: color.violet }}>Done</Strong>
            </Pressable>
          </View>
          <Quiet style={{ fontSize: 12.5 }}>Choose which saved routes show as chips on your Daybook.</Quiet>
          <Notice text={manage.error} />
          <ScrollView style={{ maxHeight: 280 }} showsVerticalScrollIndicator={false}>
            {(data?.trips ?? []).length === 0 ? (
              <View style={{ paddingVertical: 14 }}>
                <Quiet style={{ fontSize: 13 }}>
                  No saved routes yet. Your first 2 unique trips save automatically—or add one below.
                </Quiet>
              </View>
            ) : (
              (data?.trips ?? []).map(item => {
                const shown = item.quick_access !== false;
                return (
                  <View key={item.id} style={styles.chipManageRow}>
                    <Pressable
                      accessibilityRole="switch"
                      accessibilityState={{ checked: shown }}
                      disabled={manage.busy}
                      onPress={() => {
                        void manage.run(async () => {
                          if (!api) return;
                          await api.updateTrip(item.id, {
                            quick_access: !shown,
                            ...(shown ? { is_pinned: false } : {}),
                          });
                          await refresh();
                        });
                      }}
                      style={({ pressed }) => [styles.chipManageMain, pressed && styles.pressed]}
                    >
                      <View style={[styles.chipToggleDot, shown && styles.chipToggleDotOn]}>
                        {shown ? <Icon name="checkmark" size={12} tint={color.white} /> : null}
                      </View>
                      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                        <Strong style={{ fontSize: 14.5 }}>{journeyChipLabel(item)}</Strong>
                        <Quiet style={{ fontSize: 11.5 }}>{shown ? 'Shown on Daybook' : 'Hidden from chips'}</Quiet>
                      </View>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Edit ${journeyChipLabel(item)}`}
                      disabled={manage.busy}
                      onPress={() => {
                        setChipsSheetOpen(false);
                        router.push({ pathname: '/save-journey', params: { tripId: item.id } });
                      }}
                      style={styles.chipIconBtn}
                    >
                      <Icon name="pencil-outline" size={16} tint={color.violet} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${journeyChipLabel(item)}`}
                      disabled={manage.busy}
                      onPress={() => {
                        setChipsSheetOpen(false);
                        setMenu(item);
                        setDeleting(true);
                      }}
                      style={styles.chipIconBtn}
                    >
                      <Icon name="close-circle-outline" size={16} tint={color.red} />
                    </Pressable>
                  </View>
                );
              })
            )}
          </ScrollView>
          <Button
            label="Add shortcut"
            icon="add"
            disabled={manage.busy}
            onPress={() => {
              setChipsSheetOpen(false);
              router.push('/save-journey');
            }}
          />
        </View>
      </View>
    </Modal>}
    {modeMenuOpen && <Modal transparent animationType="fade" onRequestClose={() => setModeMenuOpen(false)}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#1C153A55' }}>
        <Pressable style={{ flex: 1 }} accessibilityLabel="Close" onPress={() => setModeMenuOpen(false)} />
        <View style={styles.modeSheet}>
          <Strong style={{ fontSize: 17, marginBottom: 4 }}>Switch mode</Strong>
          <Pressable
            accessibilityRole="button"
            onPress={() => setModeMenuOpen(false)}
            style={({ pressed }) => [styles.modeOption, styles.modeOptionActive, pressed && styles.pressed]}
          >
            <View style={[styles.modeOptionIcon, { backgroundColor: color.lilac }]}>
              <Icon name="home-outline" size={18} tint={color.violet} />
            </View>
            <View style={{ flex: 1, gap: 1 }}>
              <Strong style={{ fontSize: 15 }}>Daily</Strong>
              <Quiet style={{ fontSize: 12.5 }}>Commutes, circles &amp; quick check-ins</Quiet>
            </View>
            <Icon name="checkmark" size={18} tint={color.violet} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setModeMenuOpen(false);
              if (prepared && activeTrip) {
                void setTravelActive(true);
              } else {
                router.push('/travel-prepare');
              }
            }}
            style={({ pressed }) => [styles.modeOption, pressed && styles.pressed]}
          >
            <View style={[styles.modeOptionIcon, { backgroundColor: '#F3EDF7' }]}>
              <Icon name="locate-outline" size={18} tint={color.ink} />
            </View>
            <View style={{ flex: 1, gap: 1 }}>
              <Strong style={{ fontSize: 15 }}>Travel</Strong>
              <Quiet style={{ fontSize: 12.5 }}>
                {prepared && activeTrip ? `Resume ${activeTrip.destination_label} trip` : 'Road trips, stays & abroad essentials'}
              </Quiet>
            </View>
            <Icon name="chevron-forward" size={16} tint={color.muted} />
          </Pressable>
        </View>
      </View>
    </Modal>}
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
        </View>
      </View>
    </Modal>}
  </Page>;
}

function JourneyChips({ onManage, trips, selected, onSelect, onAdd }: {
  onManage: (trip: SavedTrip) => void; trips: SavedTrip[]; selected?: string; onSelect: (trip: SavedTrip) => void; onAdd: () => void;
}) {
  const seasonal = useSeasonalTheme();
  return <View style={styles.chips}>
    {trips.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipList}
      style={styles.chipScroll}>
      {trips.map(trip => {
        const current = trip.id === selected;
        const label = journeyChipLabel(trip);
        return <Pressable key={trip.id} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: current }}
          accessibilityHint="Hold to manage this shortcut" onLongPress={() => onManage(trip)} onPress={() => onSelect(trip)} style={styles.chipTarget}>
          <View style={[
            styles.chip,
            seasonal.isChristmas && !current && { borderColor: seasonal.cardBorder, backgroundColor: CHRISTMAS_PALETTE.surface },
            current && (seasonal.isChristmas ? { backgroundColor: seasonal.accent, borderColor: seasonal.accent } : styles.selected),
          ]}>
            <Strong numberOfLines={1} ellipsizeMode="tail" style={current ? styles.selectedText : styles.chipText}>{label}</Strong>
          </View>
        </Pressable>;
      })}
    </ScrollView> : null}
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Manage quick shortcuts"
      onPress={onAdd}
      style={[
        styles.addChip,
        seasonal.isChristmas && { borderColor: seasonal.accentBorder, backgroundColor: CHRISTMAS_PALETTE.surface },
      ]}
    >
      <Icon name="add" tint={seasonal.isChristmas ? seasonal.accent : color.violet} size={18} />
      {!trips.length ? <Strong style={seasonal.isChristmas ? { color: seasonal.accent, fontSize: 13 } : styles.addLabel}>Shortcuts</Strong> : null}
    </Pressable>
  </View>;
}

function Shortcut({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const seasonal = useSeasonalTheme();
  const { narrow } = useResponsiveLayout();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => [
      styles.shortcut,
      narrow && styles.shortcutNarrow,
      seasonal.isChristmas && { borderColor: seasonal.cardBorder, backgroundColor: '#FFFFFF' },
      pressed && styles.pressed,
    ]}>
    <Icon name={icon} size={narrow ? 14 : 15} tint={seasonal.isChristmas ? seasonal.accent : color.lilacText} />
    <Strong
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.8}
      style={narrow ? { ...styles.shortcutText, fontSize: 12 } : styles.shortcutText}
    >
      {label}
    </Strong>
  </Pressable>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 0, paddingBottom: s(8), gap: s(8) },
  actions: { gap: s(8) },
  eyebrow: { color: color.lilacText, fontSize: sf(13) },
  eyebrowChristmas: { color: CHRISTMAS_PALETTE.accent, fontSize: sf(13) },
  welcomeCard: {
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    padding: s(14),
    gap: s(8),
  },
  welcomeTitle: { fontSize: sf(15.5) },
  welcomeCopy: { fontSize: sf(13), lineHeight: sf(18) },
  coldStart: { gap: s(14) },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    padding: s(16),
  },
  loadingCopy: { flex: 1, gap: 2 },
  loadingTitle: { fontSize: sf(15), color: color.ink },
  sharing: { borderRadius: s(14), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', paddingHorizontal: s(10), paddingVertical: s(6), minHeight: s(52), flexDirection: 'row', alignItems: 'center', gap: s(8) },
  sharingCompact: { paddingHorizontal: s(9), paddingVertical: s(4), minHeight: s(48), gap: s(7) },
  sharingCopy: { flex: 1, minWidth: 0, gap: 1 },
  sharingDetail: { fontSize: sf(11.5), lineHeight: sf(15) },
  inlineAction: { minHeight: s(42), minWidth: s(42), paddingHorizontal: s(4) },
  shortcuts: { flexDirection: 'row', gap: s(7) },
  shortcut: { flex: 1, minWidth: 0, minHeight: s(44), overflow: 'hidden', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: s(5), paddingHorizontal: s(8), borderWidth: 1, borderColor: color.line, borderRadius: s(12), backgroundColor: '#FFFCFA' },
  shortcutNarrow: { paddingHorizontal: s(6), gap: s(4), minHeight: s(42) },
  shortcutText: { flexShrink: 1, fontSize: sf(13), lineHeight: sf(17), textAlign: 'center' },
  modeSwitch: { flexDirection: 'row', alignItems: 'center', gap: s(5), marginLeft: s(6), marginTop: s(6), paddingVertical: s(4), paddingRight: s(4) },
  modeDivider: { width: 1, height: s(18), backgroundColor: '#DCD0E2', marginRight: s(5) },
  modeSwitchText: { fontFamily: 'DMSans_700Bold', fontSize: sf(14), lineHeight: sf(18), color: color.muted },
  modeSheet: { padding: s(20), paddingBottom: s(34), gap: s(10), backgroundColor: '#FFFCFA', borderTopLeftRadius: s(26), borderTopRightRadius: s(26) },
  modeOption: { flexDirection: 'row', alignItems: 'center', gap: s(12), padding: s(12), borderRadius: s(16), borderWidth: 1, borderColor: color.line, backgroundColor: color.paper },
  modeOptionActive: { borderColor: '#CBB8EE', backgroundColor: '#F8F4FC' },
  modeOptionIcon: { width: s(38), height: s(38), borderRadius: s(19), alignItems: 'center', justifyContent: 'center' },
  chipManageRow: { flexDirection: 'row', alignItems: 'center', gap: s(4), paddingVertical: s(8), borderBottomWidth: StyleSheet.hairlineWidth, borderColor: color.line },
  chipManageMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: s(10), paddingVertical: 2 },
  chipToggleDot: { width: s(22), height: s(22), borderRadius: s(11), borderWidth: 1.5, borderColor: '#CBB8DE', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  chipToggleDotOn: { backgroundColor: color.violet, borderColor: color.violet },
  chipIconBtn: { width: s(36), height: s(36), alignItems: 'center', justifyContent: 'center' },
  travelIconBtn: { width: s(44), minHeight: s(44), alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#DCCEEA', borderRadius: s(12), backgroundColor: '#F6F1FC' },
  pressed: { opacity: 0.65 },
  chips: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%', gap: s(4) },
  chipScroll: { flexShrink: 1, minWidth: 0 },
  chipList: { alignItems: 'center', gap: s(5), paddingHorizontal: s(3) },
  chipTarget: { minHeight: s(44), minWidth: s(44), justifyContent: 'center' },
  chip: { maxWidth: s(180), borderRadius: s(22), borderWidth: 1, borderColor: '#E4D8EE', paddingHorizontal: s(10), paddingVertical: s(6), backgroundColor: '#FFFCFA' },
  selected: { backgroundColor: color.violet, borderColor: color.violet },
  selectedChristmas: { backgroundColor: CHRISTMAS_PALETTE.accent, borderColor: CHRISTMAS_PALETTE.accent },
  chipText: { fontSize: sf(13), lineHeight: sf(17), textAlign: 'center' },
  selectedText: { color: color.white, fontSize: sf(13), lineHeight: sf(17), textAlign: 'center' },
  addChip: { minWidth: s(44), minHeight: s(44), paddingHorizontal: s(9), flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: s(5), borderRadius: s(22), borderColor: '#9F83D0', borderStyle: 'dashed', borderWidth: 1, backgroundColor: '#FFFCFA' },
  addLabel: { color: color.violet, fontSize: sf(13) },
  addLabelChristmas: { color: CHRISTMAS_PALETTE.accent, fontSize: sf(13) },
});
