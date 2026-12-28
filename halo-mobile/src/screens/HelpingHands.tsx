import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSampleData } from '../api';
import { HelpingHandsMap } from '../components/HelpingHandsMap';
import type { TravelMapMarker } from '../components/TravelRealMap';
import { Icon, Notice, Quiet, Strong, color, type IconName } from '../components/ui';
import type { Coordinate } from '../directions';
import { findCurrentCoordinate } from '../foreground-place';
import { useTravelMode } from '../travel-mode';

import { s, sf } from '../layout';
type HelperCategory = 'all' | 'first-aid' | 'safe-place' | 'ride' | 'local';

type HelperEntry = {
  id: string;
  name: string;
  category: Exclude<HelperCategory, 'all'>;
  role: string;
  distance: string;
  eta: string;
  languages: string;
  trustLine: string;
  phone: string;
  badge: string;
  pinX: number;
  pinY: number;
  isPlace?: boolean;
  address?: string;
};

const CATEGORIES: { id: HelperCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'first-aid', label: 'First aid' },
  { id: 'safe-place', label: 'Safe place' },
  { id: 'ride', label: 'Ride & road' },
  { id: 'local', label: 'Local help' },
];

const CATEGORY_META: Record<
  Exclude<HelperCategory, 'all'>,
  { bg: string; ink: string; label: string }
> = {
  'first-aid': { bg: '#E4F2ED', ink: '#16745D', label: 'First aid' },
  'safe-place': { bg: '#EEE6FA', ink: '#532C73', label: 'Safe place' },
  ride: { bg: '#FEF4E2', ink: '#8A560B', label: 'Ride & road' },
  local: { bg: '#E7F0FA', ink: '#295082', label: 'Local help' },
};

const SEEDED_HELPERS: HelperEntry[] = [
  {
    id: 'h-ananya',
    name: 'Dr. Ananya Rao',
    category: 'first-aid',
    role: 'ER nurse · Red Cross certified',
    distance: '350 m',
    eta: '4 min walk',
    languages: 'English · Hindi',
    trustLine: 'Verified ID · 18 assists',
    phone: '+919810011223',
    badge: 'FIRST AID',
    pinX: 118,
    pinY: 66,
  },
  {
    id: 'h-meera-rx',
    name: 'Meera Pharmacy',
    category: 'safe-place',
    role: '24-hour chemist · Well-lit waiting desk',
    distance: '220 m',
    eta: '3 min walk',
    languages: 'Hindi · English',
    trustLine: 'Verified host · Open now',
    phone: '+919810044556',
    badge: 'SAFE PLACE',
    pinX: 214,
    pinY: 74,
    isPlace: true,
    address: 'Sector 29 Market, Gurugram',
  },
  {
    id: 'h-priya',
    name: 'Priya Sharma',
    category: 'ride',
    role: 'Verified ride volunteer · Hatchback',
    distance: '650 m',
    eta: '4 min away',
    languages: 'Hindi · English',
    trustLine: 'Verified ID · 24 assists',
    phone: '+919810077889',
    badge: 'RIDE',
    pinX: 268,
    pinY: 122,
  },
  {
    id: 'h-neha',
    name: 'Neha Kapoor',
    category: 'local',
    role: 'Local coordinator · Calls & escort',
    distance: '520 m',
    eta: '6 min walk',
    languages: 'English · Hindi · Marathi',
    trustLine: 'Verified ID · 15 assists',
    phone: '+919810022334',
    badge: 'LOCAL HELP',
    pinX: 88,
    pinY: 128,
  },
  {
    id: 'h-cafe-veranda',
    name: 'Café Veranda',
    category: 'safe-place',
    role: 'Community host · Staff till 11 PM',
    distance: '480 m',
    eta: '6 min walk',
    languages: 'English · Hindi',
    trustLine: 'Verified host · Safe seating',
    phone: '+919810066778',
    badge: 'SAFE PLACE',
    pinX: 152,
    pinY: 142,
    isPlace: true,
    address: 'Galleria Arcade, DLF Phase 4',
  },
  {
    id: 'h-kabir',
    name: 'Kabir Mehta',
    category: 'first-aid',
    role: 'EMT volunteer · Basic life support',
    distance: '900 m',
    eta: '5 min away',
    languages: 'Hindi · English',
    trustLine: 'Verified ID · 11 assists',
    phone: '+919810033445',
    badge: 'FIRST AID',
    pinX: 294,
    pinY: 56,
  },
  {
    id: 'h-rohan',
    name: 'Rohan Verma',
    category: 'ride',
    role: 'Roadside helper · Jump-start & tyre kit',
    distance: '1.2 km',
    eta: '6 min away',
    languages: 'Hindi · Punjabi',
    trustLine: 'Verified ID · 9 assists',
    phone: '+919810055667',
    badge: 'ROAD',
    pinX: 60,
    pinY: 52,
  },
  {
    id: 'h-arjun',
    name: 'Arjun Nair',
    category: 'local',
    role: 'Student volunteer · Knows local area',
    distance: '780 m',
    eta: '9 min walk',
    languages: 'English · Malayalam · Hindi',
    trustLine: 'Verified ID · 7 assists',
    phone: '+919810088990',
    badge: 'LOCAL HELP',
    pinX: 238,
    pinY: 150,
  },
];

const SAMPLE_CENTER: Coordinate = [77.0624, 28.4673];
const LISBON_SAMPLE_CENTER: Coordinate = [-9.1393, 38.7223];

const LISBON_HELPERS: HelperEntry[] = [
  {
    id: 'h-pt-sofia',
    name: 'Dra. Sofia Mendes',
    category: 'first-aid',
    role: 'ER nurse · Red Cross Portugal',
    distance: '380 m',
    eta: '5 min walk',
    languages: 'Portuguese · English',
    trustLine: 'Verified ID · 21 assists',
    phone: '+351210001122',
    badge: 'FIRST AID',
    pinX: 118,
    pinY: 66,
  },
  {
    id: 'h-pt-farmacia',
    name: 'Farmácia Alfama',
    category: 'safe-place',
    role: '24-hour pharmacy · Well-lit counter',
    distance: '240 m',
    eta: '3 min walk',
    languages: 'Portuguese · English',
    trustLine: 'Verified host · Open now',
    phone: '+351210004455',
    badge: 'SAFE PLACE',
    pinX: 214,
    pinY: 74,
    isPlace: true,
    address: 'Rua de São Pedro, Alfama, Lisboa',
  },
  {
    id: 'h-pt-tiago',
    name: 'Tiago Costa',
    category: 'ride',
    role: 'Verified ride volunteer · Sedan',
    distance: '690 m',
    eta: '4 min away',
    languages: 'Portuguese · English',
    trustLine: 'Verified ID · 19 assists',
    phone: '+351210007788',
    badge: 'RIDE',
    pinX: 268,
    pinY: 122,
  },
  {
    id: 'h-pt-ana',
    name: 'Ana Ferreira',
    category: 'local',
    role: 'Local coordinator · Calls & escort',
    distance: '510 m',
    eta: '6 min walk',
    languages: 'Portuguese · English · Spanish',
    trustLine: 'Verified ID · 14 assists',
    phone: '+351210002233',
    badge: 'LOCAL HELP',
    pinX: 88,
    pinY: 128,
  },
  {
    id: 'h-pt-cafe',
    name: 'Café do Rio',
    category: 'safe-place',
    role: 'Community host · Staff till 11 PM',
    distance: '450 m',
    eta: '6 min walk',
    languages: 'Portuguese · English',
    trustLine: 'Verified host · Safe seating',
    phone: '+351210006677',
    badge: 'SAFE PLACE',
    pinX: 152,
    pinY: 142,
    isPlace: true,
    address: 'Praça do Comércio, Baixa, Lisboa',
  },
  {
    id: 'h-pt-miguel',
    name: 'Miguel Santos',
    category: 'first-aid',
    role: 'EMT volunteer · Basic life support',
    distance: '880 m',
    eta: '5 min away',
    languages: 'Portuguese · English',
    trustLine: 'Verified ID · 12 assists',
    phone: '+351210003344',
    badge: 'FIRST AID',
    pinX: 294,
    pinY: 56,
  },
  {
    id: 'h-pt-pedro',
    name: 'Pedro Alves',
    category: 'ride',
    role: 'Roadside helper · Jump-start & tyre kit',
    distance: '1.1 km',
    eta: '6 min away',
    languages: 'Portuguese · English',
    trustLine: 'Verified ID · 8 assists',
    phone: '+351210005566',
    badge: 'ROAD',
    pinX: 60,
    pinY: 52,
  },
  {
    id: 'h-pt-ines',
    name: 'Inês Ribeiro',
    category: 'local',
    role: 'Local volunteer · Knows Baixa & Alfama',
    distance: '760 m',
    eta: '9 min walk',
    languages: 'Portuguese · English · French',
    trustLine: 'Verified ID · 10 assists',
    phone: '+351210008899',
    badge: 'LOCAL HELP',
    pinX: 238,
    pinY: 150,
  },
];

const PIN_STYLE: Record<Exclude<HelperCategory, 'all'>, { tint: string; icon: IconName }> = {
  'first-aid': { tint: '#176C61', icon: 'add' },
  'safe-place': { tint: '#6249A5', icon: 'home-outline' },
  ride: { tint: '#95601B', icon: 'route-outline' },
  local: { tint: '#356785', icon: 'people-outline' },
};

function helperPoint(center: Coordinate, helper: HelperEntry): Coordinate {
  const rawDistance = parseFloat(helper.distance);
  const metres = rawDistance * (helper.distance.includes('km') ? 1000 : 1);
  const x = helper.pinX - 178;
  const y = 96 - helper.pinY;
  const length = Math.hypot(x, y) || 1;
  const lat = center[1] + (y / length) * metres / 111320;
  const lng = center[0] + (x / length) * metres / (111320 * Math.max(0.1, Math.cos(center[1] * Math.PI / 180)));
  return [lng, lat];
}

export function HelpingHands({ onBack }: { onBack: () => void }) {
  if (!useSampleData) {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
        <View style={{ paddingHorizontal: 18, paddingTop: 10 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back to SOS" onPress={onBack} style={styles.mapButton}>
            <Icon name="chevron-back" size={20} tint={color.ink} />
          </Pressable>
        </View>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 28, gap: 12 }}>
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: '#E4F2ED', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="people-outline" size={28} tint="#176C61" />
          </View>
          <Text maxFontSizeMultiplier={1.1} style={{ fontFamily: 'PlayfairDisplay_700Bold', fontSize: 30, lineHeight: 35, color: color.ink, textAlign: 'center' }}>
            Helping hands.
          </Text>
          <Quiet style={{ textAlign: 'center', fontSize: 14.5, lineHeight: 21 }}>
            No verified volunteers in your area yet. We’re rolling out community helpers city by city.
          </Quiet>
          <Quiet style={{ textAlign: 'center', fontSize: 13.5, lineHeight: 19 }}>
            In the meantime, your Circle of Care and Nearby help are always one tap away.
          </Quiet>
          <Pressable
            accessibilityRole="button"
            onPress={onBack}
            style={{ marginTop: 10, paddingHorizontal: 22, minHeight: 46, borderRadius: 999, backgroundColor: '#176C61', alignItems: 'center', justifyContent: 'center' }}
          >
            <Strong style={{ color: '#FFFFFF', fontSize: 15 }}>Back to SOS</Strong>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }
  return <HelpingHandsSampleView onBack={onBack} />;
}

function HelpingHandsSampleView({ onBack }: { onBack: () => void }) {
  const { travelActive, tripScope } = useTravelMode();
  const isAbroad = travelActive && tripScope === 'abroad';
  const helpers = isAbroad ? LISBON_HELPERS : SEEDED_HELPERS;
  const fallbackCenter = isAbroad ? LISBON_SAMPLE_CENTER : SAMPLE_CENTER;
  const fallbackAreaLabel = useSampleData
    ? (isAbroad ? 'Lisbon sample area' : 'Gurugram sample area')
    : 'Your area';

  const { width, height } = useWindowDimensions();
  const cardWidth = Math.max(230, Math.min(width, 520) - 36);
  const deck = useRef<ScrollView>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [category, setCategory] = useState<HelperCategory>('all');
  const [selectedId, setSelectedId] = useState(helpers[0].id);
  const [center, setCenter] = useState<Coordinate>(fallbackCenter);
  const [hasLocation, setHasLocation] = useState(false);
  const [locating, setLocating] = useState(true);
  const [locationAttempt, setLocationAttempt] = useState(0);
  const [requestedId, setRequestedId] = useState<string | null>(null);
  const [requestStatus, setRequestStatus] = useState<'sending' | 'ready' | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    void findCurrentCoordinate().then(point => {
      if (!active) return;
      setCenter([point.longitude, point.latitude]);
      setHasLocation(true);
    }).catch(() => {
      if (!active) return;
      setHasLocation(false);
      setCenter(fallbackCenter);
    }).finally(() => { if (active) setLocating(false); });
    return () => { active = false; };
  }, [fallbackCenter, locationAttempt]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const filtered = useMemo(() => category === 'all'
    ? helpers
    : helpers.filter(item => item.category === category), [category, helpers]);
  const selectedIndex = Math.max(0, filtered.findIndex(item => item.id === selectedId));
  const requestedHelper = helpers.find(item => item.id === requestedId);
  const markers = useMemo<TravelMapMarker[]>(() => filtered.map(item => ({
    id: item.id,
    coordinate: helperPoint(center, item),
    selected: item.id === selectedId,
    tint: PIN_STYLE[item.category].tint,
    icon: PIN_STYLE[item.category].icon,
  })), [center, filtered, selectedId]);

  const selectHelper = useCallback((id: string) => {
    const index = filtered.findIndex(item => item.id === id);
    if (index < 0) return;
    setSelectedId(id);
    setNotice('');
    deck.current?.scrollTo({ x: index * (cardWidth + 10), animated: true });
  }, [filtered, cardWidth]);

  const changeCategory = (next: HelperCategory) => {
    const items = next === 'all' ? helpers : helpers.filter(item => item.category === next);
    setCategory(next);
    setSelectedId(items[0].id);
    setNotice('');
    deck.current?.scrollTo({ x: 0, animated: false });
  };

  const requestHelp = (id: string) => {
    setNotice('');
    setRequestedId(id);
    setRequestStatus('sending');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setRequestStatus('ready'), 1800);
  };

  const cancelRequest = () => {
    if (timer.current) clearTimeout(timer.current);
    setRequestedId(null);
    setRequestStatus(null);
  };

  const handleDirections = (helper: HelperEntry) => {
    const [lng, lat] = helperPoint(center, helper);
    void Linking.openURL('https://www.google.com/maps/dir/?api=1&destination=' + lat + ',' + lng)
      .catch(() => setNotice('Could not open directions.'));
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <View style={[styles.map, { height: Math.max(200, Math.min(380, height * (height < 760 ? 0.36 : 0.42))) }]}>
        <HelpingHandsMap center={center} markers={markers} onSelect={selectHelper} showUser={hasLocation} />
        <View style={styles.mapTop} pointerEvents="box-none">
          <Pressable accessibilityRole="button" accessibilityLabel="Back to SOS" onPress={onBack} style={styles.mapButton}>
            <Icon name="chevron-back" size={20} tint={color.ink} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Refresh my location"
            disabled={locating} onPress={() => { setLocating(true); setLocationAttempt(n => n + 1); }} style={styles.mapButton}>
            <Icon name="locate-outline" size={21} tint="#176C61" />
          </Pressable>
        </View>
        <View style={styles.mapLabel} pointerEvents="none">
          <View style={styles.liveDot} />
          <Text maxFontSizeMultiplier={1.12} style={styles.mapLabelText}>{locating ? 'Finding location' : hasLocation ? 'Around your location' : fallbackAreaLabel}</Text>
        </View>
      </View>

      <View style={styles.sheet}>
        <View style={styles.handle} />
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetContent}>
          <View style={styles.heading}>
            <View style={styles.headingCopy}>
              <Text maxFontSizeMultiplier={1.2} style={styles.kicker}>NEARBY NETWORK</Text>
              <Text maxFontSizeMultiplier={1.1} style={styles.headline}>Helping hands.</Text>
              <Quiet style={styles.lede}>People and places that can help nearby.</Quiet>
            </View>
            <View style={styles.count}><Text maxFontSizeMultiplier={1.12} style={styles.countText}>{filtered.length}</Text></View>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
            {CATEGORIES.map(item => {
              const active = category === item.id;
              return <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: active }}
                onPress={() => changeCategory(item.id)} style={[styles.filter, active && styles.filterActive]}>
                <Text maxFontSizeMultiplier={1.2} style={[styles.filterText, active && styles.filterTextActive]}>{item.label}</Text>
              </Pressable>;
            })}
          </ScrollView>

          {requestedId ? (
            <View style={styles.request}>
              <View style={styles.requestCopy}>
                <Strong style={styles.requestTitle}>
                  {requestStatus === 'sending' ? 'Preparing request...' : 'Request for ' + (requestedHelper?.name || 'helper')}
                </Strong>
                <Quiet style={styles.requestSub}>Sample request only. No alert was sent.</Quiet>
              </View>
              <Pressable accessibilityRole="button" onPress={cancelRequest} style={styles.cancel}>
                <Text maxFontSizeMultiplier={1.2} style={styles.cancelText}>Cancel</Text>
              </Pressable>
            </View>
          ) : null}
          <Notice text={notice} />

          <View style={styles.deckHead}>
            <Text maxFontSizeMultiplier={1.12} style={styles.deckLabel}>NEARBY OPTIONS</Text>
            <View style={styles.pager}>
              <Pressable accessibilityRole="button" accessibilityLabel="Previous helper" disabled={selectedIndex === 0}
                onPress={() => selectHelper(filtered[selectedIndex - 1].id)} style={[styles.pageBtn, selectedIndex === 0 && styles.disabled]}>
                <Icon name="chevron-back" size={16} tint={color.ink} />
              </Pressable>
              <Text maxFontSizeMultiplier={1.12} style={styles.pageCount}>{selectedIndex + 1} / {filtered.length}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Next helper" disabled={selectedIndex === filtered.length - 1}
                onPress={() => selectHelper(filtered[selectedIndex + 1].id)} style={[styles.pageBtn, selectedIndex === filtered.length - 1 && styles.disabled]}>
                <Icon name="chevron-forward" size={16} tint={color.ink} />
              </Pressable>
            </View>
          </View>
          <ScrollView
            ref={deck} horizontal showsHorizontalScrollIndicator={false}
            snapToInterval={cardWidth + 10} decelerationRate="fast"
            contentContainerStyle={styles.deck}
            onMomentumScrollEnd={event => {
              const index = Math.max(0, Math.min(filtered.length - 1, Math.round(event.nativeEvent.contentOffset.x / (cardWidth + 10))));
              setSelectedId(filtered[index].id);
              setNotice('');
            }}
          >
            {filtered.map(helper => {
              const meta = PIN_STYLE[helper.category];
              const isRequested = helper.id === requestedId;
              return (
                <View key={helper.id} style={[styles.card, { width: cardWidth }]}>
                  <View style={styles.cardTop}>
                    <View style={[styles.categoryIcon, { backgroundColor: meta.tint }]}>
                      <Icon name={meta.icon} size={22} tint={color.white} />
                    </View>
                    <View style={styles.cardCopy}>
                      <Text maxFontSizeMultiplier={1.1} style={[styles.cardKicker, { color: meta.tint }]}>{CATEGORY_META[helper.category].label.toUpperCase()}</Text>
                      <Text maxFontSizeMultiplier={1.2} style={styles.cardName}>{helper.name}</Text>
                    </View>
                  </View>
                  <Quiet style={styles.role}>{helper.role}</Quiet>
                  <View style={styles.facts}>
                    <View style={styles.fact}><Icon name="locate-outline" size={15} tint={meta.tint} /><Strong style={styles.factText}>{helper.distance} · {helper.eta}</Strong></View>
                    <Text maxFontSizeMultiplier={1.2} style={styles.languages}>{helper.languages}</Text>
                  </View>
                  <View style={styles.trustLine}>
                    <Icon name="checkmark-circle" size={14} tint={meta.tint} />
                    <Text maxFontSizeMultiplier={1.1} style={[styles.trustText, { color: meta.tint }]}>{helper.trustLine}</Text>
                  </View>
                  <View style={styles.actions}>
                    <Pressable accessibilityRole="button" onPress={() => helper.isPlace ? handleDirections(helper) : isRequested ? cancelRequest() : requestHelp(helper.id)}
                      style={styles.primary}>
                      <Icon name={helper.isPlace ? 'route-outline' : 'people-outline'} size={17} tint={color.white} />
                      <Text maxFontSizeMultiplier={1.2} style={styles.primaryText}>{helper.isPlace ? 'Directions' : isRequested ? 'Cancel request' : 'Request help'}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" onPress={() => setNotice('Sample contact only. No call was placed.')}
                      style={styles.secondary}>
                      <Icon name="call-outline" size={18} tint={color.ink} />
                      <Text maxFontSizeMultiplier={1.2} style={styles.secondaryText}>Call</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </ScrollView>
          <Text maxFontSizeMultiplier={1.2} style={styles.disclaimer}>Sample helpers and locations · Requests are simulated.</Text>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#E9EFEA' },
  map: { position: 'relative', overflow: 'hidden', backgroundColor: '#E9EFEA' },
  mapTop: { position: 'absolute', left: 16, right: 16, top: 12, flexDirection: 'row', justifyContent: 'space-between' },
  mapButton: { width: s(44), height: s(44), borderRadius: s(22), backgroundColor: '#FFFCFA', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.line },
  mapLabel: { position: 'absolute', left: 16, bottom: 20, flexDirection: 'row', alignItems: 'center', gap: s(7), borderRadius: s(20), paddingHorizontal: s(11), paddingVertical: s(7), backgroundColor: '#FFFCFA' },
  liveDot: { width: s(8), height: s(8), borderRadius: s(4), backgroundColor: '#176C61' },
  mapLabelText: { fontFamily: 'DMSans_700Bold', fontSize: sf(11), color: color.ink },
  sheet: { flex: 1, marginTop: s(-14), backgroundColor: color.paper, borderTopLeftRadius: s(26), borderTopRightRadius: s(26), overflow: 'hidden' },
  handle: { alignSelf: 'center', width: s(36), height: s(4), borderRadius: 2, backgroundColor: '#D8CBDC', marginTop: s(9) },
  sheetContent: { paddingTop: s(13), paddingBottom: s(20), gap: s(12) },
  heading: { paddingHorizontal: s(18), flexDirection: 'row', alignItems: 'center', gap: s(10) },
  headingCopy: { flex: 1, gap: 2 },
  kicker: { fontFamily: 'DMSans_700Bold', fontSize: sf(10), letterSpacing: 1.4, color: '#176C61' },
  headline: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(35), lineHeight: sf(40), letterSpacing: -1.2, color: color.ink },
  lede: { fontSize: sf(14), lineHeight: sf(19) },
  count: { width: s(36), height: s(36), borderRadius: s(18), backgroundColor: '#DDF0E9', alignItems: 'center', justifyContent: 'center' },
  countText: { fontFamily: 'DMSans_700Bold', fontSize: sf(15), color: '#176C61' },
  filters: { paddingHorizontal: s(18), gap: s(7) },
  filter: { minHeight: s(40), justifyContent: 'center', paddingHorizontal: s(13), borderRadius: s(20), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA' },
  filterActive: { backgroundColor: '#176C61', borderColor: '#176C61' },
  filterText: { fontFamily: 'DMSans_700Bold', fontSize: sf(12.5), color: color.muted },
  filterTextActive: { color: color.white },
  deckHead: { paddingHorizontal: s(18), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  deckLabel: { fontFamily: 'DMSans_700Bold', fontSize: sf(10.5), letterSpacing: 1.1, color: color.muted },
  pager: { flexDirection: 'row', alignItems: 'center', gap: s(6) },
  pageBtn: { width: s(36), height: s(36), borderRadius: s(18), backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: color.line, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  pageCount: { fontFamily: 'DMSans_700Bold', fontSize: sf(12), color: color.muted },
  deck: { paddingHorizontal: s(18), gap: s(10), alignItems: 'stretch' },
  card: { borderRadius: s(20), borderWidth: 1, borderColor: '#DCD5E0', backgroundColor: '#FFFCFA', padding: s(14), gap: s(10) },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: s(11) },
  categoryIcon: { width: s(42), height: s(42), borderRadius: s(15), alignItems: 'center', justifyContent: 'center' },
  cardCopy: { flex: 1, minWidth: 0, gap: 1 },
  cardKicker: { fontFamily: 'DMSans_700Bold', fontSize: sf(10), letterSpacing: 1 },
  cardName: { fontFamily: 'DMSans_700Bold', fontSize: sf(18), color: color.ink },
  role: { fontSize: sf(13.5), lineHeight: sf(19) },
  facts: { borderTopWidth: 1, borderColor: color.line, paddingTop: s(9), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: s(5) },
  fact: { flexDirection: 'row', alignItems: 'center', gap: s(5) },
  factText: { fontSize: sf(12) },
  languages: { fontFamily: 'DMSans_400Regular', fontSize: sf(11.5), color: color.muted },
  trustLine: { flexDirection: 'row', alignItems: 'center', gap: s(5) },
  trustText: { fontFamily: 'DMSans_700Bold', fontSize: sf(11.5) },
  actions: { flexDirection: 'row', gap: s(8) },
  primary: { flex: 1, minHeight: s(46), borderRadius: s(14), backgroundColor: '#176C61', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(7) },
  primaryText: { fontFamily: 'DMSans_700Bold', fontSize: sf(14), color: color.white },
  secondary: { minHeight: s(46), borderRadius: s(14), borderWidth: 1, borderColor: color.line, paddingHorizontal: s(15), flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(6) },
  secondaryText: { fontFamily: 'DMSans_700Bold', fontSize: sf(13), color: color.ink },
  request: { marginHorizontal: s(18), backgroundColor: '#E2F0E9', padding: s(11), borderRadius: s(15), flexDirection: 'row', alignItems: 'center', gap: s(8) },
  requestCopy: { flex: 1, gap: 2 },
  requestTitle: { color: '#205D52', fontSize: sf(14) },
  requestSub: { fontSize: sf(12) },
  cancel: { minHeight: s(40), paddingHorizontal: s(9), justifyContent: 'center' },
  cancelText: { fontFamily: 'DMSans_700Bold', fontSize: sf(13), color: '#205D52' },
  disclaimer: { paddingHorizontal: s(18), fontFamily: 'DMSans_400Regular', fontSize: sf(11.5), color: color.muted },
});
