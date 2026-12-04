import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { Button, color, Dock, Icon, Page, Quiet, Strong, Title } from '../components/ui';

type Category = 'police' | 'hospital' | 'public_place';
type Filter = Category | 'all';
type NearbyPlace = {
  id: string;
  name: string;
  category: Category;
  address: string;
  phone: string;
  distanceKm: number;
  hours: string;
  marker: [number, number];
};
type PlaceActionLabel = 'Call' | 'Directions';

// Approximate driving distances from Vatika Business Park in Sector 49.
const gurgaonPlaces: NearbyPlace[] = [
  {
    id: 'police', name: 'DLF Sector 29 Police Station', category: 'police',
    address: 'Near Fire Brigade Station, Sector 29, Gurugram, Haryana 122002',
    phone: '+911242396700', distanceKm: 10.3, hours: 'Open 24 hours', marker: [0.31, 80],
  },
  {
    id: 'hospital', name: 'Fortis Memorial Research Institute', category: 'hospital',
    address: 'Opposite HUDA City Centre, Sector 44, Gurugram, Haryana 122002',
    phone: '+911247162200', distanceKm: 9.4, hours: '24-hour emergency care', marker: [0.42, 121],
  },
  {
    id: 'cyberhub', name: 'DLF CyberHub', category: 'public_place',
    address: 'Building 10C, DLF Cyber City, Phase 2, Gurugram, Haryana 122002',
    phone: '+919599400502', distanceKm: 15.5, hours: '8 AM–4 AM', marker: [0.71, 15],
  },
];

const filters: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'police', label: 'Police' },
  { id: 'hospital', label: 'Hospitals' },
  { id: 'public_place', label: 'Public places' },
];
const categories: Record<Category, { label: string; ink: string }> = {
  police: { label: 'Police', ink: '#503681' },
  hospital: { label: 'Hospital', ink: '#774C69' },
  public_place: { label: 'Public place', ink: '#36645A' },
};
const BRICK = '#AE301D';
const MAP_HEIGHT = 174;
const MAP_ORIGIN_Y = 65;

export function NearbyHelp({ onBack }: { onBack: () => void }) {
  const narrow = useWindowDimensions().width < 360;
  const [filter, setFilter] = useState<Filter>('all');
  const [selection, setSelection] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');

  const places = filter === 'all' ? gurgaonPlaces : gurgaonPlaces.filter(place => place.category === filter);
  const selectedPlaceId = selection ?? places[0]?.id;

  function openLink(url: string, error: string) {
    setActionError('');
    void Linking.openURL(url).catch(() => setActionError(error));
  }

  function callEmergencyServices() {
    openLink('tel:112', 'Halo couldn’t open the dialer. Dial 112 directly from your phone.');
  }

  function openPlace(place: NearbyPlace, action: PlaceActionLabel) {
    setSelection(place.id);
    if (action === 'Call') {
      openLink(`tel:${place.phone}`, `Halo couldn’t open the dialer. You can dial ${place.phone} directly.`);
      return;
    }
    const destination = encodeURIComponent(`${place.name}, ${place.address}`);
    openLink(`https://www.google.com/maps/dir/?api=1&destination=${destination}`, 'Halo couldn’t open Google Maps.');
  }

  return (
    <Page onBack={onBack} contentStyle={styles.body} footer={
      <Dock><Button label="Call 112" variant="danger" icon="call-outline" style={styles.emergency}
        onPress={callEmergencyServices} /></Dock>
    }>
      <View style={styles.heading}>
        <Title compact>Nearby help</Title>
        <View style={styles.status}>
          <Icon name="locate-outline" size={15} tint="#554577" />
          <Quiet>Gurgaon</Quiet>
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.filters, narrow && styles.filtersNarrow]}>
        {filters.map(({ id, label }) => (
          <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: filter === id }}
            onPress={() => { setFilter(id); setSelection(null); }}
            style={({ pressed }) => [
              styles.chip, narrow && styles.chipNarrow, filter === id && styles.chipSelected, pressed && styles.pressed,
            ]}>
            <Strong style={{ color: filter === id ? color.white : color.ink, fontSize: narrow ? 12 : 13 }}>{label}</Strong>
          </Pressable>
        ))}
      </ScrollView>
      {actionError ? <View accessibilityLiveRegion="polite"><Quiet style={styles.actionError}>{actionError}</Quiet></View> : null}
      <NearbyMap places={places} selectedPlaceId={selectedPlaceId} />
      <View style={styles.list}>
        <View style={styles.listHeader}>
          <Strong style={styles.listTitle}>Places in Gurgaon</Strong>
          <Quiet style={styles.meta}>By road from Sector 49</Quiet>
        </View>
        {places.map(place => (
          <PlaceRow key={place.id} place={place} selected={selectedPlaceId === place.id}
            onSelect={() => setSelection(place.id)}
            onAction={action => openPlace(place, action)} />
        ))}
      </View>
    </Page>
  );
}

function PlaceRow({ place, selected, onSelect, onAction }: {
  place: NearbyPlace;
  selected: boolean;
  onSelect: () => void;
  onAction: (action: PlaceActionLabel) => void;
}) {
  const category = categories[place.category];

  return (
    <View style={[styles.card, selected && styles.cardSelected]}>
      <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onSelect}
        style={({ pressed }) => [styles.placeInfo, pressed && styles.pressed]}>
        <Strong style={styles.placeName}>{place.name}</Strong>
        <Quiet style={styles.meta}>{category.label} · {place.distanceKm.toFixed(1)} km</Quiet>
        <View style={styles.hours}>
          <View style={styles.hoursDot} />
          <Quiet style={styles.meta}>{place.hours}</Quiet>
        </View>
      </Pressable>
      <View style={styles.placeActions}>
        <PlaceAction label="Call" name={place.name} onPress={() => onAction('Call')} />
        <PlaceAction label="Directions" name={place.name} onPress={() => onAction('Directions')} />
      </View>
    </View>
  );
}

function PlaceAction({ label, name, onPress }: { label: PlaceActionLabel; name: string; onPress: () => void }) {
  const directions = label === 'Directions';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label} · ${name}`} onPress={onPress}
      style={({ pressed }) => [styles.placeAction, directions && styles.directionsAction, pressed && styles.pressed]}>
      <Icon name={directions ? 'directions-outline' : 'call-outline'} tint={directions ? color.white : color.violet} size={20} />
    </Pressable>
  );
}

function NearbyMap({ places, selectedPlaceId }: { places: NearbyPlace[]; selectedPlaceId?: string }) {
  const [width, setWidth] = useState(340);

  return (
    <View style={styles.map} accessible accessibilityLabel="Illustrated overview of listed places in Gurgaon"
      onLayout={event => { if (event.nativeEvent.layout.width > 0) setWidth(event.nativeEvent.layout.width); }}>
      <Svg width="100%" height="100%" viewBox={`0 ${MAP_ORIGIN_Y - MAP_HEIGHT / 2} ${width} ${MAP_HEIGHT}`} aria-hidden>
        <G transform={`scale(${width / 340} 1)`}>
          <Path d="M-10 98C57 55 110 105 175 87S290 21 350 42" fill="none" stroke="#DAD0EB" strokeWidth={14} />
          <Path d="M-5 4C89 13 171 -4 350 -10M-5 36C96 52 143 12 350 20M-5 74C83 66 151 56 350 69
            M-5 114C129 107 218 126 350 94M-5 145C104 132 228 153 350 123
            M50-28L55-5C60 40 43 92 67 140L74 158M131-28L128-5C120 45 142 85 131 140L128 158
            M204-28L210-5C220 49 192 87 202 140L205 158M299-28L285-5C261 45 283 85 274 140L271 158"
          fill="none" stroke="#FFFCFB" strokeWidth={2.5} />
        </G>
        {places.map(place => {
          const [fraction, y] = place.marker;
          const category = categories[place.category];
          const selected = selectedPlaceId === place.id;
          return <G key={place.id} transform={`translate(${fraction * width} ${y})`}>
            {selected && <Circle r={17} fill="#A289DE" opacity={0.22} />}
            <Circle r={selected ? 8 : 6} fill={selected ? color.violet : category.ink} stroke="#FFFFFF" strokeWidth={2} />
          </G>;
        })}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12, paddingTop: 2, paddingBottom: 16 },
  heading: { gap: 5 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  filters: { gap: 6, alignItems: 'center' },
  filtersNarrow: { gap: 4 },
  chip: { minHeight: 44, minWidth: 44, paddingHorizontal: 10, borderWidth: 1, borderColor: color.line, backgroundColor: color.white,
    borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  chipSelected: { borderColor: color.violet, backgroundColor: color.violet },
  chipNarrow: { paddingHorizontal: 6 },
  pressed: { opacity: 0.65 },
  map: { height: MAP_HEIGHT, borderRadius: 18, overflow: 'hidden', backgroundColor: '#EAE3F1' },
  list: { gap: 8 },
  listHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 8, marginBottom: 2 },
  listTitle: { fontSize: 15 },
  card: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10,
    borderWidth: 1, borderColor: color.line, borderRadius: 16, backgroundColor: color.white },
  cardSelected: { borderColor: color.violet },
  placeInfo: { flex: 1, minWidth: 120, gap: 2 },
  placeName: { fontSize: 14, lineHeight: 18 },
  meta: { fontSize: 12, lineHeight: 16 },
  hours: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  hoursDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#247259' },
  placeActions: { flexDirection: 'row', alignItems: 'center', gap: 7, marginLeft: 'auto' },
  placeAction: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.lilac,
    alignItems: 'center', justifyContent: 'center' },
  directionsAction: { backgroundColor: color.violet },
  actionError: { color: color.red },
  emergency: { backgroundColor: BRICK },
});
