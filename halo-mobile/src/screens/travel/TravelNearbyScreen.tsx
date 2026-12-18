import { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import {
  NearbyPlacesMap,
  TravelGlyph,
  TravelHeader,
} from '../../components/TravelChrome';
import { Quiet, Strong, color } from '../../components/ui';
import { jaipurTripSeed, type TravelNearbyCategory, type TravelPlace } from '../../travel-data';
import { useTravelMode } from '../../travel-mode';

const CATEGORIES: { id: TravelNearbyCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'fuel', label: 'Fuel' },
  { id: 'food', label: 'Food' },
  { id: 'rest', label: 'Rest' },
];

export function TravelNearbyScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ category?: string }>();
  const { palette } = useTravelMode();

  const initialCategory: TravelNearbyCategory =
    params.category === 'fuel' || params.category === 'food' || params.category === 'rest'
      ? params.category
      : 'all';

  const [category, setCategory] = useState<TravelNearbyCategory>(initialCategory);
  const filteredPlaces = useMemo(
    () =>
      category === 'all'
        ? jaipurTripSeed.nearbyPlaces
        : jaipurTripSeed.nearbyPlaces.filter(place => place.category === category),
    [category],
  );

  const [selectedId, setSelectedId] = useState<string>(
    filteredPlaces[0]?.id ?? jaipurTripSeed.nearbyPlaces[0].id,
  );

  const activeSelectedId = filteredPlaces.some(place => place.id === selectedId)
    ? selectedId
    : (filteredPlaces[0]?.id ?? '');

  const selectCategory = (next: TravelNearbyCategory) => {
    setCategory(next);
    const nextList =
      next === 'all'
        ? jaipurTripSeed.nearbyPlaces
        : jaipurTripSeed.nearbyPlaces.filter(place => place.category === next);
    if (nextList[0]) {
      setSelectedId(nextList[0].id);
    }
  };

  const openPlaceDirections = (place: TravelPlace) => {
    const query = encodeURIComponent(place.address);
    void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${query}`);
  };

  const placeIcon = (cat: TravelPlace['category']) =>
    cat === 'fuel' ? 'fuel' : cat === 'food' ? 'food' : 'rest';

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag={jaipurTripSeed.modeTag}
        palette={palette}
        onBack={() => router.back()}
        onSos={() => router.push('/sos')}
      />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.titleBlock}>
          <Text style={styles.eyebrow}>TRAVEL TOOLS</Text>
          <Text style={styles.headline}>Nearby places.</Text>
          <Quiet style={styles.lede}>Find a useful stop near you or along your route.</Quiet>
        </View>

        <View style={styles.filterRow}>
          {CATEGORIES.map(item => {
            const active = category === item.id;
            return (
              <Pressable
                key={item.id}
                onPress={() => selectCategory(item.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={({ pressed }) => [
                  styles.filterPill,
                  active && { backgroundColor: palette.accent, borderColor: palette.accent },
                  pressed && { opacity: 0.78 },
                ]}
              >
                <Text style={[styles.filterText, active && styles.filterTextOn]}>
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
        />

        <View style={styles.listHead}>
          <Strong style={styles.listHeadTitle}>Closest to you</Strong>
          <Quiet style={styles.listHeadCount}>
            {filteredPlaces.length} {filteredPlaces.length === 1 ? 'place' : 'places'}
          </Quiet>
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
                    <Text style={[styles.placeAddress, { color: palette.mistInk }]} numberOfLines={2}>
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
    paddingHorizontal: 22,
    paddingTop: 8,
    paddingBottom: 24,
    gap: 16,
  },
  titleBlock: { gap: 4 },
  eyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 11,
    letterSpacing: 1.2,
    color: color.muted,
    marginBottom: 4,
  },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: -1.1,
    color: color.ink,
  },
  lede: {
    fontSize: 14.5,
    lineHeight: 20,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 7,
  },
  filterPill: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 12,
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
  listHeadTitle: { fontSize: 13 },
  listHeadCount: { fontSize: 11.5 },
  placeList: { gap: 9 },
  placeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 17,
    padding: 12,
  },
  placeIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeCopy: { flex: 1, minWidth: 0, gap: 2 },
  placeTitle: { fontSize: 15 },
  placeSub: { fontSize: 13, lineHeight: 18 },
  placeAddress: { fontFamily: 'DMSans_400Regular', fontSize: 12, lineHeight: 16, marginTop: 2 },
  actionCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
