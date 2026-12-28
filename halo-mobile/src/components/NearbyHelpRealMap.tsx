import { NativeModules, StyleSheet, View } from 'react-native';

import type { NearbyTravelPlace } from '../api';
import { Icon, Quiet, color } from './ui';

import { s } from '../layout';
const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim();
function loadMaps(): typeof import('@rnmapbox/maps').default | undefined {
  if (!token?.startsWith('pk.') || !NativeModules.RNMBXModule) return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Native module must be checked before import.
  return require('@rnmapbox/maps').default;
}
const maps = loadMaps();
if (maps && token) void maps.setAccessToken(token);

export const hasNearbyRealMaps = Boolean(maps);

const mapStyle = JSON.stringify({
  version: 8,
  glyphs: 'mapbox://fonts/mapbox/{fontstack}/{range}.pbf',
  sources: { streets: { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#F2ECF7' } },
    {
      id: 'parks',
      type: 'fill',
      source: 'streets',
      'source-layer': 'landuse',
      filter: ['in', 'class', 'park', 'grass', 'wood'],
      paint: { 'fill-color': '#DBE8D7' },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'streets',
      'source-layer': 'water',
      paint: { 'fill-color': '#CBE2F0' },
    },
    {
      id: 'roads',
      type: 'line',
      source: 'streets',
      'source-layer': 'road',
      filter: ['!in', 'class', 'path', 'construction', 'rail', 'ferry'],
      paint: {
        'line-color': '#FFFCFA',
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 16, 4.2],
      },
    },
    {
      id: 'main',
      type: 'line',
      source: 'streets',
      'source-layer': 'road',
      filter: ['in', 'class', 'motorway', 'trunk', 'primary', 'secondary'],
      paint: {
        'line-color': '#FFFFFF',
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2, 16, 9],
      },
    },
    {
      id: 'areas',
      type: 'symbol',
      source: 'streets',
      'source-layer': 'place_label',
      minzoom: 10,
      layout: {
        'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']],
        'text-font': ['Open Sans Semibold'],
        'text-size': 11,
        'text-padding': 18,
      },
      paint: {
        'text-color': '#4F4267',
        'text-halo-color': '#F9F6FF',
        'text-halo-width': 1.4,
      },
    },
  ],
});

const pinColor = (category: string, selected: boolean) => {
  if (selected) return color.violet;
  if (category === 'police') return '#503681';
  if (category === 'hospital' || category === 'medical') return '#AE301D';
  return '#36645A';
};

export function NearbyHelpRealMap({
  center,
  places,
  selectedPlaceId,
  onSelect,
}: {
  center: [number, number] | null;
  places: NearbyTravelPlace[];
  selectedPlaceId?: string;
  onSelect: (id: string) => void;
}) {
  const selectedPlace = places.find(p => p.id === selectedPlaceId);
  const focus: [number, number] | null = selectedPlace
    ? [selectedPlace.longitude, selectedPlace.latitude]
    : center;

  if (!maps || !focus) {
    return (
      <View style={styles.fallback}>
        <Icon name="locate-outline" size={22} tint={color.violet} />
        <Quiet>{focus ? 'Map preview unavailable on this device.' : 'Finding your location…'}</Quiet>
      </View>
    );
  }

  return (
    <View style={styles.map}>
      <maps.MapView
        style={StyleSheet.absoluteFill}
        styleJSON={mapStyle}
        logoEnabled={false}
        attributionEnabled={false}
        compassEnabled={false}
        scaleBarEnabled={false}
      >
        <maps.Camera
          centerCoordinate={focus}
          zoomLevel={selectedPlace ? 13.8 : 13}
          animationDuration={350}
        />
        {center ? (
          <maps.MarkerView coordinate={center} allowOverlap>
            <View style={styles.userHalo}>
              <View style={styles.userDot} />
            </View>
          </maps.MarkerView>
        ) : null}
        {places.map(place => {
          const selected = place.id === selectedPlaceId;
          return (
            <maps.MarkerView
              key={place.id}
              coordinate={[place.longitude, place.latitude]}
              allowOverlap
            >
              <View
                onTouchEnd={() => onSelect(place.id)}
                style={[
                  styles.pin,
                  selected && styles.pinSelected,
                  { backgroundColor: pinColor(place.category, selected) },
                ]}
              />
            </maps.MarkerView>
          );
        })}
      </maps.MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  map: {
    height: s(196),
    borderRadius: s(18),
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#F2ECF7',
  },
  fallback: {
    height: s(140),
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#F4EFFA',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(6),
  },
  userHalo: {
    width: s(24),
    height: s(24),
    borderRadius: s(12),
    backgroundColor: 'rgba(110, 87, 199, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  userDot: {
    width: s(11),
    height: s(11),
    borderRadius: s(6),
    backgroundColor: '#4B32B3',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  pin: {
    width: s(14),
    height: s(14),
    borderRadius: s(7),
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  pinSelected: {
    width: s(20),
    height: s(20),
    borderRadius: s(10),
    borderWidth: 3,
  },
});
