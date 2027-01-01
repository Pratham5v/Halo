import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { trackEvent } from '../analytics';
import { DelhiMetroMapModal } from '../components/DelhiMetroMap';
import { DubaiMetroMapModal } from '../components/DubaiMetroMap';
import { TravelGlyph } from '../components/TravelChrome';
import { Icon, Quiet, Strong, color } from '../components/ui';
import { findCurrentCoordinate } from '../foreground-place';
import {
  DELHI_METRO_HELPLINES,
  DELHI_METRO_LINES,
  DELHI_METRO_PRESETS,
  DELHI_METRO_STATION_LIST,
  planDelhiMetroRoute,
} from '../metro-packs/delhi';
import {
  DUBAI_METRO_HELPLINES,
  DUBAI_METRO_LINES,
  DUBAI_METRO_PRESETS,
  DUBAI_METRO_STATION_LIST,
  planDubaiMetroRoute,
  type DubaiRoutePlan,
} from '../metro-packs/dubai';
import { useSession } from '../session';
import { readUserCountry } from '../user-country';

import { s, sf } from '../layout';
function formatClockNow(offsetMinutes = 0): string {
  const date = new Date(Date.now() + offsetMinutes * 60_000);
  let h = date.getHours();
  const m = String(date.getMinutes()).padStart(2, '0');
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${suffix}`;
}

export function DelhiMetroScreen() {
  const router = useRouter();
  const { data } = useSession();
  const circleName = data?.circles.find(c => c.members.some(m => m.user_id !== data.me.id))?.name || 'Your circle';

  const [city, setCity] = useState<'delhi' | 'dubai'>('delhi');
  const [fromId, setFromId] = useState('rajiv-chowk');
  const [toId, setToId] = useState('millennium-city-centre');
  const [active, setActive] = useState(false);
  const [stationIndex, setStationIndex] = useState(0);
  const [lastPassedAt, setLastPassedAt] = useState(() => formatClockNow(0));
  const [pickerTarget, setPickerTarget] = useState<'from' | 'to' | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [search, setSearch] = useState('');

  const userId = data?.me.id;
  useEffect(() => {
    let mounted = true;
    const applyCity = (next: 'delhi' | 'dubai') => {
      if (!mounted) return;
      setCity(next);
      if (next === 'dubai') {
        setFromId('airport-t3');
        setToId('burj-khalifa');
      } else {
        setFromId('rajiv-chowk');
        setToId('millennium-city-centre');
      }
    };

    void (async () => {
      // 1. Prefer live GPS region if already available
      try {
        const coords = await findCurrentCoordinate();
        if (coords.latitude >= 22 && coords.latitude <= 26.5 && coords.longitude >= 51 && coords.longitude <= 56.5) {
          applyCity('dubai');
          return;
        }
        if (coords.latitude >= 6 && coords.latitude <= 36 && coords.longitude >= 68 && coords.longitude <= 98) {
          applyCity('delhi');
          return;
        }
      } catch {
        // Fallback to saved home country below
      }
      // 2. Fall back to user's saved country preference
      if (userId !== undefined) {
        const code = await readUserCountry(userId).catch(() => 'IN');
        applyCity(code === 'AE' ? 'dubai' : 'delhi');
      }
    })();

    return () => { mounted = false; };
  }, [userId]);

  const isDubai = city === 'dubai';

  const linesMap = isDubai ? DUBAI_METRO_LINES : DELHI_METRO_LINES;
  const stationList = isDubai ? DUBAI_METRO_STATION_LIST : DELHI_METRO_STATION_LIST;
  const presets = isDubai ? DUBAI_METRO_PRESETS : DELHI_METRO_PRESETS;
  const helplines = isDubai ? DUBAI_METRO_HELPLINES : DELHI_METRO_HELPLINES;
  const coachLabel = isDubai ? 'Women & kids' : '1st coach';

  const route = useMemo(
    () => (isDubai ? planDubaiMetroRoute(fromId, toId) : planDelhiMetroRoute(fromId, toId)) as ReturnType<typeof planDelhiMetroRoute>,
    [fromId, isDubai, toId],
  );

  const filteredStations = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return stationList;
    return stationList.filter(s => s.name.toLowerCase().includes(q));
  }, [search, stationList]);

  const currentStation = route?.stations[stationIndex] ?? route?.origin;
  const remainingStops = route ? Math.max(0, route.stations.length - 1 - stationIndex) : 0;
  const remainingMinutes = Math.max(0, remainingStops * 3);
  const nearExit = active && remainingStops > 0 && remainingStops <= 2;
  const arrived = active && remainingStops === 0;
  const isInterchangeHere = route?.interchanges.find(i => i.station.id === currentStation?.id);
  const destLineColor = route?.segments[route.segments.length - 1]?.line.color ?? color.violet;
  const startLineColor = route?.segments[0]?.line.color ?? color.violet;

  const startRide = () => {
    if (!route) return;
    setStationIndex(0);
    setLastPassedAt(formatClockNow(0));
    setActive(true);
  };

  const swapStations = () => {
    setFromId(toId);
    setToId(fromId);
  };

  const selectStation = (station: { id: string }) => {
    if (pickerTarget === 'from') {
      if (station.id === toId) setToId(fromId);
      setFromId(station.id);
    } else if (pickerTarget === 'to') {
      if (station.id === fromId) setFromId(toId);
      setToId(station.id);
    }
    trackEvent('metro_route_selected', { city: isDubai ? 'dubai' : 'delhi', picker: pickerTarget ?? 'unknown' });
    setPickerTarget(null);
    setSearch('');
  };

  useEffect(() => {
    if (Platform.OS !== 'android' || !active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setActive(false);
      return true;
    });
    return () => sub.remove();
  }, [active]);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      {/* Top Bar */}
      <View style={styles.header}>
        <Pressable
          onPress={() => {
            if (active) {
              setActive(false);
            } else {
              if (router.canGoBack()) router.back(); else router.replace('/');
            }
          }}
          accessibilityRole="button"
          accessibilityLabel={active ? 'Change route' : 'Back'}
          style={styles.backBtn}
        >
          <Icon name="chevron-back" size={20} tint={color.ink} />
        </Pressable>
        <Text maxFontSizeMultiplier={1.12} style={styles.headerTag}>{isDubai ? 'DUBAI METRO' : 'DELHI METRO'}</Text>
        {active ? (
          <Pressable
            onPress={() => router.push('/sos')}
            accessibilityRole="button"
            accessibilityLabel="SOS"
            style={({ pressed }) => [styles.sosPill, pressed && { opacity: 0.8 }]}
          >
            <Text maxFontSizeMultiplier={1.12} style={styles.sosPillText}>SOS</Text>
          </Pressable>
        ) : (
          <View style={styles.backSpacer} />
        )}
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {!active ? (
          <>
            <View style={styles.titleBlock}>
              <Text maxFontSizeMultiplier={1.1} style={styles.headline}>Plan your{'\n'}Metro ride.</Text>
              <Quiet style={styles.lede}>
                Station updates, exit gates, and last-mile handoff—ready even underground.
              </Quiet>
            </View>

            {/* From / To Card with Connected Rail */}
            <View style={styles.pickerCard}>
              <View style={styles.pickerTrackCol}>
                <View style={[styles.dotHollow, { borderColor: startLineColor }]} />
                <View style={styles.pickerStem} />
                <View style={[styles.dotSolid, { backgroundColor: destLineColor }]} />
              </View>

              <View style={styles.pickerFields}>
                <Pressable
                  onPress={() => setPickerTarget('from')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.stationPickRow, pressed && { opacity: 0.7 }]}
                >
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text maxFontSizeMultiplier={1.12} style={styles.microLabel}>FROM</Text>
                    <Strong style={{ fontSize: 16.5 }}>{route?.origin.name ?? 'Select station'}</Strong>
                  </View>
                  <Icon name="chevron-forward" size={16} tint={color.muted} />
                </Pressable>

                <View style={styles.hairline} />

                <Pressable
                  onPress={() => setPickerTarget('to')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.stationPickRow, pressed && { opacity: 0.7 }]}
                >
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text maxFontSizeMultiplier={1.12} style={styles.microLabel}>TO</Text>
                    <Strong style={{ fontSize: 16.5 }}>{route?.destination.name ?? 'Select station'}</Strong>
                  </View>
                  <Icon name="chevron-forward" size={16} tint={color.muted} />
                </Pressable>
              </View>

              <Pressable
                onPress={swapStations}
                accessibilityRole="button"
                accessibilityLabel="Swap stations"
                style={({ pressed }) => [styles.swapBtn, pressed && { opacity: 0.7 }]}
              >
                <Text maxFontSizeMultiplier={1.2} style={styles.swapGlyph}>⇅</Text>
              </Pressable>
            </View>

            {/* Quick Routes */}
            <View style={styles.sectionBlock}>
              <Text maxFontSizeMultiplier={1.1} style={styles.sectionTitle}>Quick routes</Text>
              <View style={styles.presetWrap}>
                {presets.map(preset => {
                  const selected = fromId === preset.fromId && toId === preset.toId;
                  return (
                    <Pressable
                      key={preset.id}
                      onPress={() => {
                        setFromId(preset.fromId);
                        setToId(preset.toId);
                      }}
                      style={({ pressed }) => [
                        styles.presetChip,
                        selected && styles.presetChipActive,
                        pressed && { opacity: 0.75 },
                      ]}
                    >
                      <Text maxFontSizeMultiplier={1.2} style={[styles.presetText, selected && styles.presetTextActive]}>
                        {preset.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Route Summary Ticket Card */}
            {route ? (
              <View style={styles.summaryCard}>
                <View style={[styles.accentRail, { backgroundColor: startLineColor }]} />
                <View style={styles.summaryBody}>
                  <View style={styles.routeTopRow}>
                    <View style={styles.linePillsRow}>
                      {route.segments.map((seg, idx) => (
                        <View key={`${seg.lineId}-${idx}`} style={styles.segPillWrap}>
                          {idx > 0 ? <Text maxFontSizeMultiplier={1.2} style={styles.segArrow}>→</Text> : null}
                          <View style={[styles.linePill, { backgroundColor: seg.line.softBg }]}>
                            <View style={[styles.lineDot, { backgroundColor: seg.line.color }]} />
                            <Text maxFontSizeMultiplier={1.12} style={[styles.linePillText, { color: seg.line.textColor }]}>
                              {seg.line.shortName}
                            </Text>
                          </View>
                        </View>
                      ))}
                    </View>
                    <Pressable
                      onPress={() => setMapOpen(true)}
                      accessibilityRole="button"
                      accessibilityLabel={isDubai ? 'View full Dubai Metro map' : 'View full Delhi Metro map'}
                      style={({ pressed }) => [styles.mapLinkPill, pressed && { opacity: 0.72 }]}
                    >
                      <Icon name="locate-outline" size={13} tint={color.violet} />
                      <Text maxFontSizeMultiplier={1.2} style={styles.mapLinkText}>View map</Text>
                    </Pressable>
                  </View>

                  <Text maxFontSizeMultiplier={1.1} style={styles.routeSummaryTitle}>
                    {route.totalStops} {route.totalStops === 1 ? 'stop' : 'stops'} · ~{route.estimatedMinutes} min
                  </Text>

                  <Quiet style={{ fontSize: 13 }}>
                    {route.interchanges.length === 0
                      ? `Direct train · ${route.segments[0].directionLabel}`
                      : `${route.interchanges.length} interchange at ${route.interchanges.map(i => i.station.name).join(', ')}`}
                  </Quiet>

                  <View style={styles.metricsWell}>
                    <View style={styles.metricCell}>
                      <Text maxFontSizeMultiplier={1.12} style={styles.microLabel}>LAST TRAIN</Text>
                      <Strong style={{ fontSize: 14 }}>{route.lastTrainSummary}</Strong>
                    </View>
                    <View style={styles.metricDivider} />
                    <View style={styles.metricCell}>
                      <Text maxFontSizeMultiplier={1.12} style={styles.microLabel}>WOMEN’S COACH</Text>
                      <Strong style={{ fontSize: 14 }}>{coachLabel}</Strong>
                    </View>
                  </View>

                  <View style={styles.tipStrip}>
                    <Icon name="pin-outline" size={14} tint={color.violet} />
                    <Text maxFontSizeMultiplier={1.2} style={styles.tipText}>{route.exitTip}</Text>
                  </View>
                </View>
              </View>
            ) : null}
          </>
        ) : route && currentStation ? (
          <>
            {/* Active Ride Ticket Card */}
            <View style={styles.summaryCard}>
              <View style={[styles.accentRail, { backgroundColor: arrived ? '#166D56' : startLineColor }]} />
              <View style={styles.summaryBody}>
                <View style={styles.liveTopRow}>
                  <View style={[styles.liveBadge, arrived && styles.liveBadgeArrived]}>
                    <View
                      style={[
                        styles.liveDot,
                        { backgroundColor: arrived ? '#166D56' : startLineColor },
                      ]}
                    />
                    <Text maxFontSizeMultiplier={1.12} style={[styles.liveBadgeText, arrived && { color: '#166D56' }]}>
                      {arrived ? 'AT DESTINATION' : `LAST PASSED · ${lastPassedAt}`}
                    </Text>
                  </View>
                  <Strong style={{ fontSize: 12.5, color: color.muted }}>
                    {arrived ? 'Exit ready' : `${remainingStops} ${remainingStops === 1 ? 'stop' : 'stops'} left`}
                  </Strong>
                </View>

                <Text maxFontSizeMultiplier={1.12} style={styles.liveStation}>{currentStation.name}</Text>

                <Quiet style={{ fontSize: 13 }}>
                  {arrived
                    ? `You’ve reached ${route.destination.name}.`
                    : `${route.segments[0].line.name} · ${route.segments[0].directionLabel}`}
                </Quiet>

                <View style={styles.metricsWell}>
                  <View style={styles.metricCell}>
                    <Text maxFontSizeMultiplier={1.12} style={styles.microLabel}>EST. EXIT</Text>
                    <Strong style={{ fontSize: 14 }}>{arrived ? 'Now' : formatClockNow(remainingMinutes)}</Strong>
                  </View>
                  <View style={styles.metricDivider} />
                  <View style={styles.metricCell}>
                    <Text maxFontSizeMultiplier={1.12} style={styles.microLabel}>LAST TRAIN</Text>
                    <Strong style={{ fontSize: 14 }}>{route.lastTrainSummary}</Strong>
                  </View>
                  <View style={styles.metricDivider} />
                  <View style={styles.metricCell}>
                    <Text maxFontSizeMultiplier={1.12} style={styles.microLabel}>COACH</Text>
                    <Strong style={{ fontSize: 14 }}>1st women’s</Strong>
                  </View>
                </View>

                <View style={styles.circleStrip}>
                  <Icon name="people-outline" size={14} tint={color.violet} />
                  <Text maxFontSizeMultiplier={1.2} style={styles.circleHint}>
                    {circleName} see “Last passed: {currentStation.name}”
                  </Text>
                </View>
              </View>
            </View>

            {/* Exit / Last-Mile Handoff */}
            {arrived ? (
              <View style={styles.exitCardArrived}>
                <View style={{ gap: 2 }}>
                  <Strong style={{ fontSize: 15.5, color: '#144D3E' }}>
                    Stepped out at {route.destination.name}
                  </Strong>
                  <Text maxFontSizeMultiplier={1.2} style={styles.exitSubArrived}>{route.exitTip}</Text>
                </View>
                <Pressable
                  onPress={() => router.push('/plan-journey')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.handoffBtn, pressed && { opacity: 0.82 }]}
                >
                  <Strong style={{ fontSize: 14.5, color: color.white }}>Walk / Auto home</Strong>
                  <Icon name="arrow-forward" size={16} tint={color.white} />
                </Pressable>
              </View>
            ) : nearExit ? (
              <View style={styles.exitCardSoon}>
                <TravelGlyph name="check" tint="#8C5314" size={15} />
                <Text maxFontSizeMultiplier={1.2} style={styles.exitSubSoon}>
                  Exit in <Strong style={{ fontSize: 13.5, color: '#6E3E0B' }}>{remainingStops} {remainingStops === 1 ? 'stop' : 'stops'}</Strong>. {route.exitTip}
                </Text>
              </View>
            ) : isInterchangeHere ? (
              <View style={styles.interchangeBanner}>
                <View style={[styles.lineDot, { backgroundColor: isInterchangeHere.to.color }]} />
                <Text maxFontSizeMultiplier={1.2} style={styles.interchangeBannerText}>
                  Interchange here · Switch to <Strong style={{ fontSize: 13 }}>{isInterchangeHere.to.name}</Strong>
                </Text>
              </View>
            ) : null}

            {/* Route & Interchanges Card */}
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeadRow}>
                <View style={{ gap: 1 }}>
                  <Text maxFontSizeMultiplier={1.1} style={styles.sectionTitle}>Route &amp; interchanges</Text>
                  <Quiet style={{ fontSize: 12 }}>
                    {route.totalStops} stops · ~{route.estimatedMinutes} min
                  </Quiet>
                </View>
                <Pressable
                  onPress={() => setMapOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="View full Delhi Metro map"
                  style={({ pressed }) => [styles.mapLinkPill, pressed && { opacity: 0.72 }]}
                >
                  <Icon name="locate-outline" size={13} tint={color.violet} />
                  <Text maxFontSizeMultiplier={1.2} style={styles.mapLinkText}>View map</Text>
                </Pressable>
              </View>

              <View style={styles.panelCard}>
                {route.stations.map((station, idx) => {
                  const passed = idx < stationIndex;
                  const current = idx === stationIndex;
                  const last = idx === route.stations.length - 1;
                  const interchange = route.interchanges.find(i => i.station.id === station.id);
                  const seg =
                    route.segments.find(s => s.stations.some(st => st.id === station.id)) ??
                    route.segments[0];
                  return (
                    <View key={station.id} style={styles.railRow}>
                      <View style={styles.railTrackCol}>
                        <View
                          style={[
                            styles.railNode,
                            {
                              borderColor: seg.line.color,
                              backgroundColor: current
                                ? seg.line.color
                                : passed
                                  ? `${seg.line.color}66`
                                  : '#FFFCFA',
                            },
                            current && styles.railNodeCurrent,
                          ]}
                        />
                        {!last ? (
                          <View
                            style={[
                              styles.railLine,
                              { backgroundColor: passed ? seg.line.color : '#E4D9EA' },
                            ]}
                          />
                        ) : null}
                      </View>
                      <View style={[styles.railCopy, !last && { paddingBottom: 12 }]}>
                        <View style={styles.railNameRow}>
                          <Text maxFontSizeMultiplier={1.2}
                            style={[
                              styles.railName,
                              current && { fontFamily: 'DMSans_700Bold', color: color.ink },
                              passed && { color: color.muted },
                            ]}>
                            {station.name}
                          </Text>
                          {interchange ? (
                            <View style={[styles.xferPill, { backgroundColor: interchange.to.softBg }]}>
                              <Text maxFontSizeMultiplier={1.2} style={[styles.xferText, { color: interchange.to.textColor }]}>
                                Switch · {interchange.to.shortName}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        {current ? <Quiet style={{ fontSize: 11.5 }}>{seg.directionLabel}</Quiet> : null}
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          </>
        ) : null}

        {/* Helplines Section (Halo-native panel) */}
        <View style={styles.sectionBlock}>
          <Text maxFontSizeMultiplier={1.1} style={styles.sectionTitle}>Helplines &amp; safety</Text>
          <View style={styles.panelCardTight}>
            {helplines.map((item, idx) => (
              <Pressable
                key={item.id}
                onPress={() => void Linking.openURL(`tel:${item.number}`).catch(() => undefined)}
                style={({ pressed }) => [
                  styles.helpRow,
                  idx > 0 && styles.helpDivider,
                  pressed && { opacity: 0.72 },
                ]}
              >
                <View style={{ flex: 1, gap: 1 }}>
                  <Strong style={{ fontSize: 14.5 }}>{item.label}</Strong>
                  <Quiet style={{ fontSize: 12 }}>{item.subtitle}</Quiet>
                </View>
                <View style={styles.callBadge}>
                  <Icon name="call-outline" size={13} tint={color.violet} />
                  <Text maxFontSizeMultiplier={1.12} style={styles.callBadgeText}>{item.number}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        </View>
      </ScrollView>

      {/* Clean Sticky Footer */}
      <View style={styles.footer}>
        {!active ? (
          <Pressable
            onPress={startRide}
            disabled={!route}
            accessibilityRole="button"
            style={({ pressed }) => [styles.primaryBtn, (pressed || !route) && { opacity: 0.78 }]}
          >
            <Strong style={{ fontSize: 16, color: color.white }}>Start Metro ride</Strong>
            <Icon name="arrow-forward" size={17} tint={color.white} />
          </Pressable>
        ) : (
          <Pressable
            onPress={() => setActive(false)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.endRideBtn, pressed && { opacity: 0.72 }]}
          >
            <Strong style={{ fontSize: 15, color: color.ink }}>End Metro ride</Strong>
          </Pressable>
        )}
      </View>

      {isDubai ? (
        <DubaiMetroMapModal
          visible={mapOpen}
          onClose={() => setMapOpen(false)}
          route={route as unknown as DubaiRoutePlan | null}
          currentStationId={active ? currentStation?.id : undefined}
        />
      ) : (
        <DelhiMetroMapModal
          visible={mapOpen}
          onClose={() => setMapOpen(false)}
          route={route}
          currentStationId={active ? currentStation?.id : undefined}
        />
      )}

      {/* Station Picker Modal */}
      <Modal
        visible={pickerTarget !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setPickerTarget(null)}
      >
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <View style={styles.modalBackdrop}>
            <SafeAreaView edges={['bottom']} style={styles.modalSheet}>
              <View style={styles.modalHeader}>
                <Strong style={{ fontSize: 17 }}>
                  {pickerTarget === 'from' ? 'Starting station' : 'Destination station'}
                </Strong>
                <Pressable onPress={() => setPickerTarget(null)} accessibilityRole="button">
                  <Strong style={{ fontSize: 14, color: color.violet }}>Close</Strong>
                </Pressable>
              </View>
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder={isDubai ? 'Search Dubai Metro station…' : 'Search Delhi Metro station…'}
                placeholderTextColor={color.muted}
                style={styles.searchInput}
                autoFocus
              />
              <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 340 }}>
                {filteredStations.map(station => (
                  <Pressable
                    key={station.id}
                    onPress={() => selectStation(station)}
                    style={({ pressed }) => [styles.modalStationRow, pressed && { opacity: 0.7 }]}
                  >
                    <Strong style={{ fontSize: 15, flex: 1 }}>{station.name}</Strong>
                    <View style={styles.modalDots}>
                      {station.lines.map(lid => (
                        <View
                          key={lid}
                          style={[styles.lineDot, { backgroundColor: (linesMap as Record<string, { color: string }>)[lid]?.color ?? color.violet }]}
                        />
                      ))}
                    </View>
                  </Pressable>
                ))}
              </ScrollView>
            </SafeAreaView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(18),
    paddingVertical: s(10),
  },
  backBtn: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTag: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.3,
    color: color.muted,
  },
  backSpacer: { width: s(38) },
  sosPill: {
    backgroundColor: color.red,
    paddingHorizontal: s(13),
    paddingVertical: s(6),
    borderRadius: 999,
  },
  sosPillText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12),
    color: '#FFFFFF',
    letterSpacing: 0.6,
  },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: s(20),
    paddingTop: s(8),
    paddingBottom: s(24),
    gap: s(18),
  },
  titleBlock: { gap: s(5) },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(34),
    lineHeight: sf(38),
    letterSpacing: -0.9,
    color: color.ink,
  },
  lede: { fontSize: sf(14), lineHeight: sf(20) },

  pickerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: '#E6D9EA',
    borderRadius: s(22),
    paddingVertical: s(6),
    paddingLeft: s(16),
    paddingRight: s(12),
    gap: s(12),
  },
  pickerTrackCol: {
    alignItems: 'center',
    justifyContent: 'center',
    width: s(14),
    paddingVertical: s(18),
    gap: s(4),
  },
  dotHollow: {
    width: s(11),
    height: s(11),
    borderRadius: s(5.5),
    borderWidth: 3,
    backgroundColor: '#FFFFFF',
  },
  pickerStem: {
    width: 2,
    height: s(36),
    borderRadius: 1,
    backgroundColor: '#DDD0E4',
  },
  dotSolid: { width: s(11), height: s(11), borderRadius: s(5.5) },
  pickerFields: { flex: 1 },
  stationPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(12),
    paddingRight: s(6),
    gap: s(8),
  },
  hairline: { height: 1, backgroundColor: '#EFE7F2' },
  swapBtn: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapGlyph: { fontFamily: 'DMSans_700Bold', fontSize: sf(15), color: color.violet },

  sectionBlock: { gap: s(9) },
  sectionHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(8),
  },
  sectionTitle: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(15),
    color: color.ink,
  },
  microLabel: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10),
    letterSpacing: 1,
    color: color.muted,
  },

  presetWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: s(8) },
  presetChip: {
    paddingHorizontal: s(12),
    paddingVertical: s(8),
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#E6D9EA',
    backgroundColor: '#FFFCFA',
  },
  presetChipActive: { backgroundColor: '#EEE6FA', borderColor: '#B89FF2' },
  presetText: { fontFamily: 'DMSans_700Bold', fontSize: sf(12), color: color.muted },
  presetTextActive: { color: color.violet },

  summaryCard: {
    flexDirection: 'row',
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: '#E6D9EA',
    borderRadius: s(22),
    overflow: 'hidden',
  },
  accentRail: { width: s(6) },
  summaryBody: { flex: 1, padding: s(16), gap: s(10) },
  routeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(8),
  },
  linePillsRow: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: s(6) },
  segPillWrap: { flexDirection: 'row', alignItems: 'center', gap: s(5) },
  segArrow: { fontFamily: 'DMSans_700Bold', fontSize: sf(12), color: color.muted },
  linePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    paddingHorizontal: s(9),
    paddingVertical: s(4),
    borderRadius: 999,
  },
  lineDot: { width: s(7.5), height: s(7.5), borderRadius: s(4) },
  linePillText: { fontFamily: 'DMSans_700Bold', fontSize: sf(11.5) },
  mapLinkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    backgroundColor: color.lilac,
    paddingHorizontal: s(10),
    paddingVertical: s(6),
    borderRadius: 999,
  },
  mapLinkText: { fontFamily: 'DMSans_700Bold', fontSize: sf(11.5), color: color.violet },
  routeSummaryTitle: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(25),
    lineHeight: sf(30),
    color: color.ink,
  },
  metricsWell: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: color.paper,
    borderRadius: s(13),
    borderWidth: 1,
    borderColor: '#EFE7F2',
    paddingVertical: s(10),
    paddingHorizontal: s(8),
  },
  metricCell: { flex: 1, alignItems: 'center', gap: 2 },
  metricDivider: { width: 1, height: s(24), backgroundColor: '#E6DCEB' },
  tipStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    backgroundColor: '#F5EFFA',
    borderRadius: s(12),
    paddingHorizontal: s(11),
    paddingVertical: s(9),
  },
  tipText: {
    flex: 1,
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12.5),
    lineHeight: sf(17),
    color: color.ink,
  },

  liveTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(8),
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(10),
    paddingVertical: s(5),
    borderRadius: 999,
    backgroundColor: color.paper,
    borderWidth: 1,
    borderColor: color.line,
  },
  liveBadgeArrived: { backgroundColor: '#E8F4EE', borderColor: '#C5E1D3' },
  liveDot: { width: s(7), height: s(7), borderRadius: s(3.5) },
  liveBadgeText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10),
    letterSpacing: 0.9,
    color: color.ink,
  },
  liveStation: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(29),
    lineHeight: sf(34),
    letterSpacing: -0.5,
    color: color.ink,
  },
  circleStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(7),
    backgroundColor: '#F3ECFB',
    borderRadius: s(12),
    paddingHorizontal: s(11),
    paddingVertical: s(8),
  },
  circleHint: {
    flex: 1,
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12),
    lineHeight: sf(16),
    color: color.lilacText,
  },

  exitCardArrived: {
    backgroundColor: '#E8F4EE',
    borderWidth: 1,
    borderColor: '#C5E1D3',
    borderRadius: s(18),
    padding: s(15),
    gap: s(11),
  },
  exitSubArrived: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(13),
    lineHeight: sf(18),
    color: '#2B5B4B',
  },
  handoffBtn: {
    minHeight: s(46),
    borderRadius: s(13),
    backgroundColor: '#166D56',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
  },
  exitCardSoon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(9),
    backgroundColor: '#FCF2E3',
    borderWidth: 1,
    borderColor: '#F0D7B4',
    borderRadius: s(15),
    paddingHorizontal: s(13),
    paddingVertical: s(11),
  },
  exitSubSoon: {
    flex: 1,
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(13),
    lineHeight: sf(18),
    color: '#6E3E0B',
  },
  interchangeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(9),
    backgroundColor: '#F3ECFB',
    borderWidth: 1,
    borderColor: '#DFD0F2',
    borderRadius: s(14),
    paddingHorizontal: s(13),
    paddingVertical: s(10),
  },
  interchangeBannerText: {
    flex: 1,
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(13),
    color: color.ink,
  },

  panelCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(20),
    padding: s(16),
  },
  panelCardTight: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(20),
    paddingHorizontal: s(16),
    paddingVertical: s(4),
  },
  railRow: { flexDirection: 'row', gap: s(12) },
  railTrackCol: { width: s(18), alignItems: 'center' },
  railNode: { width: s(12), height: s(12), borderRadius: s(6), borderWidth: 3, marginTop: s(4) },
  railNodeCurrent: { width: s(14), height: s(14), borderRadius: s(7), marginTop: s(3) },
  railLine: { width: s(3), flex: 1, marginVertical: 2, borderRadius: 1.5 },
  railCopy: { flex: 1, gap: 2 },
  railNameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: s(7) },
  railName: { fontFamily: 'DMSans_400Regular', fontSize: sf(14.5), color: color.ink },
  xferPill: { paddingHorizontal: s(8), paddingVertical: s(3), borderRadius: 999 },
  xferText: { fontFamily: 'DMSans_700Bold', fontSize: sf(10.5) },

  helpRow: { flexDirection: 'row', alignItems: 'center', gap: s(10), paddingVertical: s(12) },
  helpDivider: { borderTopWidth: 1, borderColor: '#EFE7F2' },
  callBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    backgroundColor: color.lilac,
    paddingHorizontal: s(11),
    paddingVertical: s(6),
    borderRadius: 999,
  },
  callBadgeText: { fontFamily: 'DMSans_700Bold', fontSize: sf(12), color: color.violet },

  footer: {
    paddingHorizontal: s(20),
    paddingTop: s(10),
    paddingBottom: s(14),
    borderTopWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
  },
  primaryBtn: {
    minHeight: s(52),
    borderRadius: s(16),
    backgroundColor: color.violet,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
  },
  endRideBtn: {
    minHeight: s(48),
    borderRadius: s(15),
    borderWidth: 1,
    borderColor: '#D6C7DF',
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(26, 16, 36, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: color.paper,
    borderTopLeftRadius: s(24),
    borderTopRightRadius: s(24),
    paddingHorizontal: s(18),
    paddingTop: s(18),
    paddingBottom: s(12),
    gap: s(12),
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  searchInput: {
    minHeight: s(44),
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    paddingHorizontal: s(13),
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(14.5),
    color: color.ink,
  },
  modalStationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(13),
    borderBottomWidth: 1,
    borderColor: '#EFE7F2',
    gap: s(10),
  },
  modalDots: { flexDirection: 'row', gap: s(5) },
});
