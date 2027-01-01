import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useSampleData, type NearbyTravelPlace } from '../api';
import { NearbyHelpRealMap } from '../components/NearbyHelpRealMap';
import { Button, color, Dock, Icon, Notice, Page, Quiet, Strong } from '../components/ui';
import { findCurrentCoordinate } from '../foreground-place';
import { gurgaonPlaces } from '../nearby-places';
import { useSession } from '../session';

import { s, sf } from '../layout';
type Filter = 'help' | 'police' | 'hospital' | 'public_place';
type PlaceActionLabel = 'Call' | 'Directions';

const filters: { id: Filter; label: string }[] = [
  { id: 'help', label: 'All' },
  { id: 'police', label: 'Police' },
  { id: 'hospital', label: 'Hospitals' },
  { id: 'public_place', label: 'Public places' },
];

const categoryLabels: Record<string, string> = {
  police: 'Police',
  hospital: 'Hospital',
  medical: 'Hospital / clinic',
  public_place: 'Public place',
};

const BRICK = '#AE301D';

function isInUAE(lat: number, lon: number) {
  return lat >= 22.5 && lat <= 26.2 && lon >= 51.5 && lon <= 56.5;
}

const DEV_SAMPLE_PLACES: NearbyTravelPlace[] = gurgaonPlaces.map(place => ({
  id: place.id,
  name: place.name,
  category: place.category,
  address: place.address,
  phone: place.phone,
  latitude: 28.42 + (place.marker[1] - 70) * 0.0007,
  longitude: 77.05 + (place.marker[0] - 0.5) * 0.08,
  distance_km: place.distanceKm,
  distance_label: `${place.distanceKm.toFixed(1)} km`,
  detour_label: place.hours,
  subtitle: place.hours,
}));

export function NearbyHelp({ onBack }: { onBack: () => void }) {
  const { api } = useSession();
  const narrow = useWindowDimensions().width < 360;
  const [filter, setFilter] = useState<Filter>('help');
  const [selection, setSelection] = useState<string | null>(null);
  const [coords, setCoords] = useState<[number, number] | null>(null);
  const [locationError, setLocationError] = useState('');
  const [places, setPlaces] = useState<NearbyTravelPlace[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusNote, setStatusNote] = useState('Finding your location…');
  const [actionError, setActionError] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const cacheRef = useRef<Map<string, NearbyTravelPlace[]>>(new Map());

  const emergencyNumber = coords && isInUAE(coords[1], coords[0]) ? '999' : '112';

  useEffect(() => {
    let active = true;
    void findCurrentCoordinate()
      .then(pos => {
        if (!active) return;
        setCoords([pos.longitude, pos.latitude]);
      })
      .catch(err => {
        if (!active) return;
        if (useSampleData) {
          setCoords([77.05, 28.42]);
          setPlaces(DEV_SAMPLE_PLACES);
          setStatusNote('Dev sample places (GPS unavailable)');
        } else {
          setCoords(null);
          setPlaces([]);
          setLocationError(err instanceof Error ? err.message : 'Turn on location services to find nearby help.');
          setStatusNote('Location off');
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [retryKey]);

  useEffect(() => {
    if (!coords) return;
    const cached = cacheRef.current.get(filter);
    if (cached) {
      setPlaces(cached);
      setStatusNote('Live near your location');
      setLoading(false);
      return;
    }

    let active = true;
    const [lon, lat] = coords;
    async function load() {
      setLoading(true);
      setActionError('');
      setStatusNote('Searching nearby…');
      if (api) {
        try {
          const found = await api.nearbyTravelPlaces({
            latitude: lat,
            longitude: lon,
            category: filter,
            radius_meters: 9000,
          });
          if (!active) return;
          cacheRef.current.set(filter, found);
          setPlaces(found);
          setStatusNote(found.length ? 'Live near your location' : 'No listed places within 9 km');
          setLoading(false);
          return;
        } catch {
          if (!active) return;
          if (useSampleData) {
            const sample = filter === 'help'
              ? DEV_SAMPLE_PLACES
              : DEV_SAMPLE_PLACES.filter(p => p.category === filter);
            setPlaces(sample);
            setStatusNote('Dev sample places (offline)');
            setLoading(false);
            return;
          }
          setPlaces([]);
          setActionError('Couldn’t load nearby places right now. Check your connection and try again.');
          setStatusNote('Unavailable');
          setLoading(false);
          return;
        }
      }
      if (!active) return;
      if (useSampleData) {
        const sample = filter === 'help'
          ? DEV_SAMPLE_PLACES
          : DEV_SAMPLE_PLACES.filter(p => p.category === filter);
        setPlaces(sample);
        setStatusNote('Dev sample places');
      } else {
        setPlaces([]);
        setStatusNote('Sign in to search nearby');
      }
      setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, [api, coords, filter, retryKey]);

  const selectedPlaceId = selection && places.some(p => p.id === selection) ? selection : places[0]?.id;

  function openLink(url: string, error: string) {
    setActionError('');
    void Linking.openURL(url).catch(() => setActionError(error));
  }

  function callEmergencyServices() {
    openLink(`tel:${emergencyNumber}`, `Halo couldn’t open the dialer. Dial ${emergencyNumber} directly from your phone.`);
  }

  function openPlace(place: NearbyTravelPlace, action: PlaceActionLabel) {
    setSelection(place.id);
    if (action === 'Call') {
      if (!place.phone) return;
      openLink(`tel:${place.phone}`, `Halo couldn’t open the dialer. You can dial ${place.phone} directly.`);
      return;
    }
    const destination = `${place.latitude},${place.longitude}`;
    openLink(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`, 'Halo couldn’t open Google Maps.');
  }

  return (
    <Page onBack={onBack} headerTitle="Nearby help" contentStyle={styles.body} footer={
      <Dock>
        <Button label={`Call ${emergencyNumber}`} variant="danger" icon="call-outline" style={styles.emergency}
          onPress={callEmergencyServices} />
      </Dock>
    }>
      <View style={styles.heading}>
        <View style={styles.status}>
          <Icon name="locate-outline" size={15} tint="#554577" />
          <Quiet>{statusNote}</Quiet>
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

      <Notice text={locationError || actionError} />
      {locationError ? (
        <Button label="Try again" variant="secondary" onPress={() => {
          cacheRef.current.clear();
          setLocationError('');
          setLoading(true);
          setStatusNote('Finding your location…');
          setRetryKey(k => k + 1);
        }} />
      ) : null}

      <NearbyHelpRealMap
        center={coords}
        places={places}
        selectedPlaceId={selectedPlaceId}
        onSelect={setSelection}
      />

      <View style={styles.list}>
        <View style={styles.listHeader}>
          <Strong style={styles.listTitle}>Nearby places</Strong>
          {loading ? (
            <ActivityIndicator size="small" color={color.violet} />
          ) : (
            <Quiet style={styles.meta}>{places.length} found</Quiet>
          )}
        </View>

        {!loading && places.length === 0 && !locationError ? (
          <View style={styles.emptyCard}>
            <Quiet>No matching places found within 9 km. Try another filter or refresh.</Quiet>
            <Button label="Refresh" variant="secondary" onPress={() => { cacheRef.current.delete(filter); setRetryKey(k => k + 1); }} />
          </View>
        ) : (
          places.map(place => (
            <PlaceRow
              key={place.id}
              place={place}
              selected={selectedPlaceId === place.id}
              onSelect={() => setSelection(place.id)}
              onAction={action => openPlace(place, action)}
            />
          ))
        )}
      </View>
    </Page>
  );
}

function PlaceRow({ place, selected, onSelect, onAction }: {
  place: NearbyTravelPlace;
  selected: boolean;
  onSelect: () => void;
  onAction: (action: PlaceActionLabel) => void;
}) {
  const label = categoryLabels[place.category] ?? 'Nearby place';
  const distanceText = place.distance_label || `${place.distance_km.toFixed(1)} km`;
  const rawSubtitle = place.subtitle?.trim() ?? '';
  const isRedundantSubtitle =
    !rawSubtitle || rawSubtitle.toLowerCase().includes(distanceText.toLowerCase());
  const detailLine = isRedundantSubtitle ? (place.address?.trim() ?? '') : rawSubtitle;
  const showDetail = Boolean(
    detailLine && detailLine.toLowerCase() !== place.name.trim().toLowerCase(),
  );

  return (
    <View style={[styles.card, selected && styles.cardSelected]}>
      <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onSelect}
        style={({ pressed }) => [styles.placeInfo, pressed && styles.pressed]}>
        <Strong style={styles.placeName}>{place.name}</Strong>
        <Quiet style={styles.meta}>{label} · {distanceText}</Quiet>
        {showDetail ? (
          <Quiet style={styles.meta}>{detailLine}</Quiet>
        ) : null}
      </Pressable>
      <View style={styles.placeActions}>
        {place.phone ? <PlaceAction label="Call" name={place.name} onPress={() => onAction('Call')} /> : null}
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

const styles = StyleSheet.create({
  body: { gap: s(14) },
  heading: { gap: s(4) },
  status: { flexDirection: 'row', alignItems: 'center', gap: s(5) },
  filters: { gap: s(7), paddingVertical: 2 },
  filtersNarrow: { gap: s(6) },
  chip: {
    minHeight: s(40), paddingHorizontal: s(14), borderRadius: s(20),
    backgroundColor: '#F3EDF8', borderWidth: 1, borderColor: color.line,
    alignItems: 'center', justifyContent: 'center',
  },
  chipNarrow: { paddingHorizontal: s(11), minHeight: s(38) },
  chipSelected: { backgroundColor: color.violet, borderColor: color.violet },
  list: { gap: s(9) },
  listHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: s(8) },
  listTitle: { fontSize: sf(16) },
  meta: { fontSize: sf(13) },
  emptyCard: {
    borderWidth: 1, borderColor: color.line, borderRadius: s(16), padding: s(14),
    backgroundColor: '#FFFCFA', gap: s(10),
  },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: s(10),
    borderWidth: 1, borderColor: color.line, borderRadius: s(16), padding: s(12),
    backgroundColor: '#FFFCFA',
  },
  cardSelected: { borderColor: '#C9B7F1', backgroundColor: '#F7F3FC' },
  placeInfo: { flex: 1, gap: 2 },
  placeName: { fontSize: sf(15.5) },
  placeActions: { flexDirection: 'row', gap: s(7) },
  placeAction: {
    width: s(42), height: s(42), borderRadius: s(21),
    borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  directionsAction: { backgroundColor: color.violet, borderColor: color.violet },
  emergency: { backgroundColor: BRICK },
  pressed: { opacity: 0.72 },
});
