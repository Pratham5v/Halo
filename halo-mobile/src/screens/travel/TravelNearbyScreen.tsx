import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { useSampleData, type NearbyTravelPlace } from '../../api';
import {
  NearbyPlacesMap,
  TravelGlyph,
  TravelHeader,
} from '../../components/TravelChrome';
import { Quiet, Strong, color } from '../../components/ui';
import type { Coordinate } from '../../directions';
import { findCurrentCoordinate } from '../../foreground-place';
import { useSession } from '../../session';
import { jaipurTripSeed } from '../../travel-data';
import { useTravelMode } from '../../travel-mode';

import { s, sf } from '../../layout';
type NearbyFilter = 'all' | 'fuel' | 'food' | 'rest' | 'medical';

const CATEGORIES: { id: NearbyFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'fuel', label: 'Fuel' },
  { id: 'food', label: 'Food' },
  { id: 'rest', label: 'Rest' },
  { id: 'medical', label: 'Medical' },
];

const FALLBACK_NEARBY: NearbyTravelPlace[] = jaipurTripSeed.nearbyPlaces.map(item => ({
  id: item.id,
  name: item.name,
  category: item.id === 'sms-hospital' ? 'medical' : item.category,
  address: item.address,
  phone: item.phone ?? '',
  latitude: 26.9124 + (item.markerY - 110) * 0.00025,
  longitude: 75.7873 + (item.markerX - 150) * 0.00025,
  distance_km: 2.1,
  distance_label: item.distanceLabel,
  detour_label: item.detourLabel,
  subtitle: item.subtitle,
}));

export function TravelNearbyScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ category?: string }>();
  const { api } = useSession();
  const { palette, destinationPlace, routePoints, offlinePack } = useTravelMode();

  const initialCategory: NearbyFilter =
    params.category === 'fuel' ||
    params.category === 'food' ||
    params.category === 'rest' ||
    params.category === 'medical'
      ? params.category
      : 'all';

  const [category, setCategory] = useState<NearbyFilter>(initialCategory);
  const [userLocation, setUserLocation] = useState<Coordinate | null>(null);
  const [hasGps, setHasGps] = useState(false);
  const [livePlaces, setLivePlaces] = useState<NearbyTravelPlace[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [sourceNote, setSourceNote] = useState('Searching nearby…');
  const cacheRef = useRef<Map<string, NearbyTravelPlace[]>>(new Map());

  // Resolve GPS once on mount (fast last-known coordinate, no reverse geocoding).
  useEffect(() => {
    let active = true;
    void findCurrentCoordinate()
      .then(coords => {
        if (!active) return;
        setUserLocation([coords.longitude, coords.latitude]);
        setHasGps(true);
      })
      .catch(() => {
        if (active) {
          setUserLocation([destinationPlace.longitude, destinationPlace.latitude]);
          setHasGps(false);
        }
      });
    return () => {
      active = false;
    };
  }, [destinationPlace.latitude, destinationPlace.longitude]);

  useEffect(() => {
    if (!userLocation) return;
    const cached = cacheRef.current.get(category);
    if (cached) {
      setLivePlaces(cached);
      setSourceNote(hasGps ? 'Live near your GPS' : `Near ${destinationPlace.name}`);
      setLoading(false);
      return;
    }

    let active = true;
    const [lon, lat] = userLocation;
    async function load() {
      setLoading(true);
      if (api) {
        try {
          const found = await api.nearbyTravelPlaces({
            latitude: lat,
            longitude: lon,
            category,
            radius_meters: 9000,
          });
          if (!active) return;
          if (found.length > 0) {
            cacheRef.current.set(category, found);
            setLivePlaces(found);
            setSourceNote(hasGps ? 'Live near your GPS' : `Near ${destinationPlace.name}`);
            setLoading(false);
            return;
          }
        } catch {
          // Fall back seamlessly to cached offline pack / sample data.
        }
      }

      if (!active) return;
      if (offlinePack?.cachedPlaces?.length) {
        setLivePlaces(offlinePack.cachedPlaces);
        setSourceNote('Saved offline places');
      } else if (useSampleData) {
        setLivePlaces(null);
        setSourceNote(`Sample places · ${destinationPlace.name}`);
      } else {
        setLivePlaces([]);
        setSourceNote('No nearby places found right now');
      }
      setLoading(false);
    }

    void load();
    return () => {
      active = false;
    };
  }, [api, category, destinationPlace.name, hasGps, offlinePack?.cachedPlaces, userLocation]);

  const filteredPlaces = useMemo(() => {
    const base = livePlaces ?? (useSampleData ? FALLBACK_NEARBY : []);
    if (category === 'all') return base;
    return base.filter(place => place.category === category);
  }, [category, livePlaces]);

  const [selectedId, setSelectedId] = useState<string>(filteredPlaces[0]?.id ?? '');
  const activeSelectedId = filteredPlaces.some(place => place.id === selectedId)
    ? selectedId
    : (filteredPlaces[0]?.id ?? '');

  const openPlaceDirections = (place: NearbyTravelPlace) => {
    const target = `${place.latitude},${place.longitude}`;
    void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(target)}`);
  };

  const placeIcon = (cat: NearbyTravelPlace['category']) =>
    cat === 'fuel' ? 'fuel' : cat === 'food' ? 'food' : 'rest';

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag={`TRAVEL · ${destinationPlace.name.toUpperCase()}`}
        palette={palette}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        onSos={() => router.push('/sos')}
      />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.titleBlock}>
          <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>TRAVEL TOOLS</Text>
          <Text maxFontSizeMultiplier={1.1} style={styles.headline}>Nearby places.</Text>
          <Quiet style={styles.lede}>Find a useful stop near you or along your route.</Quiet>
        </View>

        <View style={styles.filterRow}>
          {CATEGORIES.map(item => {
            const active = category === item.id;
            return (
              <Pressable
                key={item.id}
                onPress={() => setCategory(item.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={({ pressed }) => [
                  styles.filterPill,
                  active && { backgroundColor: palette.accent, borderColor: palette.accent },
                  pressed && { opacity: 0.78 },
                ]}
              >
                <Text maxFontSizeMultiplier={1.2} style={[styles.filterText, active && styles.filterTextOn]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <NearbyPlacesMap
          palette={palette}
          places={filteredPlaces}
          selectedId={activeSelectedId}
          onSelect={setSelectedId}
          userLocation={userLocation}
          routePoints={routePoints}
        />

        <View style={styles.listHead}>
          <Strong style={styles.listHeadTitle}>Closest to you</Strong>
          <View style={styles.statusMeta}>
            {loading ? <ActivityIndicator size="small" color={palette.accent} /> : null}
            <Quiet style={styles.listHeadCount}>{sourceNote}</Quiet>
          </View>
        </View>

        <View style={styles.placeList}>
          {filteredPlaces.map(place => {
            const selected = place.id === activeSelectedId;
            return (
              <Pressable
                key={place.id}
                onPress={() => setSelectedId(place.id)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                style={({ pressed }) => [
                  styles.placeCard,
                  selected && {
                    borderWidth: 1.5,
                    borderColor: palette.accent,
                    backgroundColor: palette.softBg,
                  },
                  pressed && { opacity: 0.8 },
                ]}
              >
                <View
                  style={[
                    styles.placeIconWrap,
                    { backgroundColor: selected ? color.white : palette.mist },
                  ]}
                >
                  <TravelGlyph
                    name={placeIcon(place.category)}
                    tint={selected ? palette.accent : palette.mistInk}
                    size={17}
                  />
                </View>

                <View style={styles.placeCopy}>
                  <Strong style={styles.placeTitle}>{place.name}</Strong>
                  <Quiet style={styles.placeSub}>{place.subtitle}</Quiet>
                  {selected ? (
                    <Text maxFontSizeMultiplier={1.2} style={[styles.placeAddress, { color: palette.mistInk }]} numberOfLines={2}>
                      {place.address}
                    </Text>
                  ) : null}
                </View>

                {place.phone ? (
                  <Pressable
                    onPress={() => void Linking.openURL(`tel:${place.phone}`)}
                    accessibilityRole="button"
                    accessibilityLabel={`Call ${place.name}`}
                    style={({ pressed }) => [
                      styles.actionCircle,
                      { backgroundColor: palette.mist },
                      pressed && { opacity: 0.72 },
                    ]}
                  >
                    <TravelGlyph name="phone" tint={palette.mistInk} size={14} />
                  </Pressable>
                ) : null}

                <Pressable
                  onPress={() => openPlaceDirections(place)}
                  accessibilityRole="button"
                  accessibilityLabel={`Directions to ${place.name}`}
                  style={({ pressed }) => [
                    styles.actionCircle,
                    { backgroundColor: palette.mist },
                    pressed && { opacity: 0.72 },
                  ]}
                >
                  <TravelGlyph name="navigation" tint={palette.accent} size={14} />
                </Pressable>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: s(22),
    paddingTop: s(8),
    paddingBottom: s(24),
    gap: s(15),
  },
  titleBlock: { gap: s(4) },
  eyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.2,
    color: color.muted,
    marginBottom: s(4),
  },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(34),
    lineHeight: sf(38),
    letterSpacing: -1.1,
    color: color.ink,
  },
  lede: {
    fontSize: sf(14.5),
    lineHeight: sf(20),
  },
  filterRow: {
    flexDirection: 'row',
    gap: s(6),
  },
  filterPill: {
    flex: 1,
    minHeight: s(44),
    paddingVertical: s(10),
    borderRadius: 999,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12),
    color: color.muted,
  },
  filterTextOn: {
    color: color.white,
  },
  listHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  listHeadTitle: { fontSize: sf(13) },
  statusMeta: { flexDirection: 'row', alignItems: 'center', gap: s(6) },
  listHeadCount: { fontSize: sf(11.5) },
  placeList: { gap: s(9) },
  placeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(17),
    padding: s(12),
  },
  placeIconWrap: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeCopy: { flex: 1, minWidth: 0, gap: 2 },
  placeTitle: { fontSize: sf(15) },
  placeSub: { fontSize: sf(13), lineHeight: sf(18) },
  placeAddress: { fontFamily: 'DMSans_400Regular', fontSize: sf(12), lineHeight: sf(16), marginTop: 2 },
  actionCircle: {
    width: s(44),
    height: s(44),
    borderRadius: s(22),
    alignItems: 'center',
    justifyContent: 'center',
  },
});
