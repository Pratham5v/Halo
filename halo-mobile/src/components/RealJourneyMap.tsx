import { directions } from '../directions';
import { useFocusEffect } from 'expo-router';
import * as Location from 'expo-location';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Linking, NativeModules, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import type { Journey, Place } from '../api';
import { useSeasonalTheme, CHRISTMAS_PALETTE } from '../seasonal-theme';
import { FestiveSleigh } from './ChristmasDecor';
import { JourneyMapFallback } from './JourneyMapFallback';
import { color, Icon, Quiet, Strong } from './ui';

import { s, sf } from '../layout';
const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim();
// The SDK throws during import in development clients built before Mapbox was added.
function loadMaps(): typeof import('@rnmapbox/maps').default | undefined {
  if (!token?.startsWith('pk.') || !NativeModules.RNMBXModule) return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Native module must be checked before import.
  return require('@rnmapbox/maps').default;
}
const maps = loadMaps();
if (maps && token) void maps.setAccessToken(token);

export const hasRealMaps = Boolean(maps);

const mapStyle = JSON.stringify({
  version: 8,
  glyphs: 'mapbox://fonts/mapbox/{fontstack}/{range}.pbf',
  sources: { streets: { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#EFEAF8' } },
    { id: 'parks', type: 'fill', source: 'streets', 'source-layer': 'landuse', filter: ['in', 'class', 'park', 'grass', 'wood'], paint: { 'fill-color': '#DBE8D7' } },
    { id: 'water', type: 'fill', source: 'streets', 'source-layer': 'water', paint: { 'fill-color': '#D2C9ED' } },
    { id: 'roads', type: 'line', source: 'streets', 'source-layer': 'road',
      filter: ['!in', 'class', 'path', 'construction', 'rail', 'ferry'],
      paint: { 'line-color': '#FFFCFA', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.65, 16, 4] } },
    { id: 'main', type: 'line', source: 'streets', 'source-layer': 'road',
      filter: ['in', 'class', 'motorway', 'trunk', 'primary', 'secondary'],
      paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.8, 16, 9] } },
    { id: 'areas', type: 'symbol', source: 'streets', 'source-layer': 'place_label', minzoom: 9,
      layout: { 'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']], 'text-font': ['Open Sans Semibold'],
        'text-size': 11, 'text-padding': 22, 'text-letter-spacing': 0.05 },
      paint: { 'text-color': '#68577D', 'text-halo-color': '#F9F6FF', 'text-halo-width': 1.5 } },
  ],
});

type Coordinate = [number, number];
function valid(point: unknown): point is Coordinate {
  return Array.isArray(point) && Number.isFinite(point[0]) && Math.abs(point[0]) <= 180 &&
    Number.isFinite(point[1]) && Math.abs(point[1]) <= 90;
}

function frame(points: Coordinate[]) {
  let [west, south] = points[0];
  let east = west;
  let north = south;
  for (const [lng, lat] of points) {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return { ne: [east + 0.0005, north + 0.0005], sw: [west - 0.0005, south - 0.0005] };
}

type Props = { trip: Journey; height: number; sosEdge: 'left' | 'right' };
export function RealJourneyMap({ trip, height, sosEdge }: Props) {
  const dest = trip.sender_destination;
  if (!maps || !dest || !valid([dest.longitude, dest.latitude])) {
    return <JourneyMapFallback trip={trip} height={height}
      message={!dest ? 'No destination pin saved for this journey.' : 'Map unavailable in this build.'} />;
  }
  return <RoutePreview key={trip.id} sosEdge={sosEdge} trip={trip} height={height} destination={dest} Mapbox={maps} />;
}

function RoutePreview({ trip, height, destination, Mapbox, sosEdge }: Props & { destination: Place; Mapbox: NonNullable<typeof maps> }) {
  const { width } = useWindowDimensions();
  const seasonal = useSeasonalTheme();
  const [position, setPosition] = useState<Coordinate | null>(() => {
    const lp = trip.live_point;
    if (!lp || !valid([lp.longitude, lp.latitude])) return null;
    if (Date.now() - Date.parse(lp.captured_at) > 5 * 60_000) return null;
    return [lp.longitude, lp.latitude];
  });
  const [estimate, setEstimate] = useState('');
  const [route, setRoute] = useState<Coordinate[] | null>(null);
  const [routeError, setRouteError] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [failed, setFailed] = useState(false);
  const [settings, setSettings] = useState(false);
  const [error, setError] = useState('');
  const [focused, setFocused] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const end = useMemo<Coordinate>(() => [destination.longitude, destination.latitude], [destination.longitude, destination.latitude]);
  const transit = trip.travel_mode === 'transit';
  const profile = trip.travel_mode === 'walk' ? 'walking' : 'driving';
  const active = focused && foreground && enabled && !failed;

  useFocusEffect(useCallback(() => {
    setFocused(true);
    const listener = AppState.addEventListener('change', state => {
      setForeground(state === 'active');
      if (state !== 'active') {
        setPosition(null);
        setRoute(null);
      }
    });
    setForeground(AppState.currentState === 'active');
    return () => { listener.remove(); setFocused(false); setPosition(null); setRoute(null); };
  }, []));

  // Bound the whole request, including permission and provider checks.
  useEffect(() => {
    if (!active || position) return;
    const timer = setTimeout(() => {
      setError('No recent position. Check location services and retry.');
      setEnabled(false);
    }, 16000);
    return () => clearTimeout(timer);
  }, [active, position]);

  useEffect(() => {
    if (!active) return;
    let current = true;
    let watch: Location.LocationSubscription | undefined;
    function fail(message: string) {
      if (!current) return;
      setError(message);
      setEnabled(false);
      setPosition(null);
      setRoute(null);
    }

    function accept({ coords, timestamp }: Location.LocationObject) {
      const point = [coords.longitude, coords.latitude];
      if (!current || !valid(point) || Date.now() - timestamp > 60000 || (coords.accuracy ?? 0) > 500) return false;
      setPosition(point);
      return true;
    }

    async function start() {
      let permission = await Location.getForegroundPermissionsAsync();
      if (!current) return;
      if (!permission.granted && permission.canAskAgain) {
        permission = await Location.requestForegroundPermissionsAsync();
      }
      if (!current) return;
      if (!permission.granted) {
        setSettings(!permission.canAskAgain);
        return fail('Allow location access to see your route.');
      }
      const services = await Location.hasServicesEnabledAsync();
      if (!current) return;
      if (!services) return fail('Turn on location services to see your route.');

      // A stationary phone may not emit a movement update for some time.
      const recent = await Location.getLastKnownPositionAsync({
        maxAge: 15000, requiredAccuracy: 100,
      }).catch(() => null);
      if (!current) return;
      if (!recent || !accept(recent)) {
        const fix = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: false,
        });
        if (!current) return;
        if (!accept(fix)) return fail('Location too approximate. Enable precise location and retry.');
      }

      const subscription = await Location.watchPositionAsync({
        accuracy: Location.Accuracy.Balanced, distanceInterval: 0, timeInterval: 30000,
        mayShowUserSettingsDialog: false,
      }, accept, () => fail('Location updates stopped. Try again.'));
      if (current) watch = subscription;
      else subscription.remove();
    }
    void start().catch(() => fail('Location unavailable. Check your location settings.'));
    return () => { current = false; watch?.remove(); };
  }, [active]);

  useEffect(() => {
    if (!active || !position || transit || !token) return;
    const controller = new AbortController();
    let current = true;
    const timer = setTimeout(() => controller.abort(), 12000);
    void directions(position, end, profile === 'walking', controller.signal).then(({ points, minutes }) => {
      if (current) {
        setEstimate(minutes + ' min · ETA ' + new Date(Date.now() + minutes * 60000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
        setRoute(points);
        setRouteError('');
        setError('');
      }
    }).catch(() => {
      if (current) {
        // Keep the live GPS dot and watcher running even if routing fails temporarily.
        setRouteError('Route unavailable · showing your live position');
      }
    }).finally(() => clearTimeout(timer));
    return () => { current = false; clearTimeout(timer); controller.abort(); };
  }, [active, position, end, transit, profile]);

  const camera = useMemo(() => position
    ? { bounds: frame([position, end, ...(route ?? [])]), padding: { paddingTop: 78, paddingBottom: Math.min(104, height * 0.31), paddingLeft: 44, paddingRight: 44 } }
    : { centerCoordinate: end, zoomLevel: 13.5 }, [position, end, route, height]);
  const line = useMemo(() => route && ({
    type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: route },
  }), [route]);

  function retry() {
    if (settings) {
      setSettings(false);
      setError('Retry after enabling location.');
      void Linking.openSettings().catch(() => setError('Open Halo permissions in Settings.'));
      return;
    }
    setRoute(null);
    setRouteError('');
    setPosition(null);
    setError('');
    setEnabled(true);
  }

  if (failed) return <View>
    <JourneyMapFallback trip={trip} height={height} message="Map unavailable. Check your connection." />
    <Pressable style={styles.action} accessibilityRole="button" onPress={() => {
      setEnabled(true); setPosition(null); setRoute(null); setFailed(false);
    }}><Strong style={styles.label}>Retry map</Strong></Pressable>
  </View>;

  const info = error || (!position ? 'Finding your position…'
    : transit ? 'Position and destination only · Transit routing unavailable'
    : !route ? (routeError || 'Finding your route…') : (estimate || routeError));
  return <View style={{ height, backgroundColor: '#EFEAF8' }}>
    <Mapbox.MapView style={StyleSheet.absoluteFill} styleJSON={mapStyle} surfaceView={false}
      logoEnabled attributionEnabled logoPosition={{ bottom: 28, left: 10 }} attributionPosition={{ bottom: 28, left: 106 }}
      compassEnabled={false} scaleBarEnabled={false} rotateEnabled={false} pitchEnabled={false}
      onMapLoadingError={event => {
        if (!event?.type || event.type === 'source' || event.type === 'style') setFailed(true);
      }}>
      <Mapbox.Camera key={width + 'x' + height} {...camera} animationDuration={450} />
      {line && <Mapbox.ShapeSource id="journey-route" shape={line}>
        <Mapbox.LineLayer
          id="route-glow"
          style={{
            lineColor: CHRISTMAS_PALETTE.gold,
            lineWidth: 16,
            lineBlur: 6,
            lineOpacity: seasonal.isChristmas ? 0.36 : 0,
            lineCap: 'round',
            lineJoin: 'round',
          }}
        />
        <Mapbox.LineLayer id="route-casing" style={{ lineColor: '#FFFFFF', lineWidth: 10, lineCap: 'round', lineJoin: 'round' }} />
        <Mapbox.LineLayer id="route-line" style={{ lineColor: seasonal.isChristmas ? seasonal.accent : color.violet, lineWidth: 5, lineCap: 'round', lineJoin: 'round' }} />
        <Mapbox.LineLayer
          id="route-stardust"
          style={{
            lineColor: '#FFF5D2',
            lineWidth: 2.2,
            lineDasharray: [0.18, 3.0],
            lineOpacity: seasonal.isChristmas ? 0.85 : 0,
            lineCap: 'round',
            lineJoin: 'round',
          }}
        />
      </Mapbox.ShapeSource>}
      <Mapbox.PointAnnotation id="destination" coordinate={end}>
        <View collapsable={false} style={[styles.destination, seasonal.isChristmas && { backgroundColor: seasonal.accent }]}>
          <Icon name={trip.saved_trip?.destination_label.toLowerCase() === 'home' ? 'home-outline' : 'pin-outline'} tint="white" size={18} />
        </View>
      </Mapbox.PointAnnotation>
      {position && (seasonal.isChristmas ? (
        <Mapbox.MarkerView id="current-position-sleigh" coordinate={position} allowOverlap>
          <View collapsable={false}>
            <FestiveSleigh size={52} accent={seasonal.accent} />
          </View>
        </Mapbox.MarkerView>
      ) : (
        <Mapbox.PointAnnotation id="current-position" coordinate={position}>
          <View collapsable={false} style={styles.position} />
        </Mapbox.PointAnnotation>
      ))}
    </Mapbox.MapView>
    {(settings || (!enabled && error)) ? (
      <Pressable accessibilityRole="button" style={styles.action} onPress={retry}>
        <Strong style={styles.label}>{settings ? 'Settings' : 'Retry'}</Strong>
      </Pressable>
    ) : null}
    {!!info && (
      <View pointerEvents="none" style={[styles.infoWrap, sosEdge === 'left' && styles.infoWrapLeft]}>
        <View style={styles.infoPill}><Quiet style={styles.caption}>{info}</Quiet></View>
      </View>
    )}
  </View>;
}

const styles = StyleSheet.create({
  action: { position: 'absolute', right: 16, top: 14, minHeight: s(44), backgroundColor: 'white', borderRadius: s(24),
    justifyContent: 'center', paddingHorizontal: s(16), boxShadow: '0 3px 12px rgba(48,19,51,0.12)' },
  label: { color: color.violet, fontSize: sf(14) },
  infoWrap: { position: 'absolute', bottom: 54, left: 12, right: 108, alignItems: 'flex-start' },
  infoWrapLeft: { left: 108, right: 12, alignItems: 'flex-end' },
  infoPill: { maxWidth: '100%', paddingVertical: s(6), paddingHorizontal: s(11), backgroundColor: '#FFFCFAF5', borderRadius: s(14) },
  info: { position: 'absolute', bottom: 54, left: 12, right: 108, paddingVertical: s(6), paddingHorizontal: s(10), backgroundColor: '#FFFCFAF5', borderRadius: s(14) },
  caption: { fontSize: sf(12), lineHeight: sf(16), color: color.ink },
  destination: { width: s(36), height: s(36), borderRadius: s(18), backgroundColor: color.violet, borderColor: 'white', borderWidth: 3, justifyContent: 'center', alignItems: 'center' },
  position: { width: s(22), height: s(22), borderRadius: s(11), backgroundColor: color.violet, borderColor: 'white', borderWidth: 3 },
});

export function PreviewMap({ points, accent = 'violet', height = 180 }: {
  points: Coordinate[]; accent?: 'violet' | 'sos'; height?: number;
}) {
  const Mapbox = maps;
  const [failed, setFailed] = useState(false);
  if (!Mapbox || failed || !points.length) return <Quiet>Map unavailable on this build.</Quiet>;
  const pinColor = accent === 'sos' ? color.red : color.violet;
  const camera = points.length > 1 ? { bounds: frame(points), padding: { paddingTop: 30, paddingBottom: 34, paddingLeft: 32, paddingRight: 32 } }
    : { centerCoordinate: points[0], zoomLevel: 15 };
  return <View style={{ height, overflow: 'hidden', borderRadius: 16, borderWidth: 1, borderColor: color.line }}>
    <Mapbox.MapView style={StyleSheet.absoluteFill} styleJSON={mapStyle} surfaceView={false}
      onMapLoadingError={() => setFailed(true)} scrollEnabled={false} zoomEnabled={false} rotateEnabled={false} pitchEnabled={false}>
      <Mapbox.Camera {...camera} animationDuration={0} />
      {points.length > 1 && <Mapbox.ShapeSource id="preview-route" shape={{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } }}>
        <Mapbox.LineLayer id="outline" style={{ lineColor: '#FFFFFF', lineWidth: 9 }} />
        <Mapbox.LineLayer id="line" style={{ lineColor: pinColor, lineWidth: 5, lineJoin: 'round' }} />
      </Mapbox.ShapeSource>}
      {(points.length > 1 ? [points[0], points[points.length - 1]] : points).map((point, i) =>
        <Mapbox.PointAnnotation key={String(i)} id={'marker' + i} coordinate={point}>
          <View collapsable={false} style={{ width: 19, height: 19, borderRadius: 10, borderWidth: 4, borderColor: i ? pinColor : '#FFFFFF', backgroundColor: i ? '#FFFFFF' : pinColor }} />
        </Mapbox.PointAnnotation>)}
    </Mapbox.MapView>
  </View>;
}

export function PinDropMap({ point, onSelect, height = 210 }: {
  point: Coordinate; onSelect: (next: Coordinate) => void; height?: number;
}) {
  const Mapbox = maps;
  const [failed, setFailed] = useState(false);
  if (!Mapbox || failed) return null;
  return <View style={{ height, overflow: 'hidden', borderRadius: 16, borderWidth: 1, borderColor: color.line }}>
    <Mapbox.MapView
      style={StyleSheet.absoluteFill}
      styleJSON={mapStyle}
      surfaceView={false}
      compassEnabled={false}
      scaleBarEnabled={false}
      rotateEnabled={false}
      pitchEnabled={false}
      onMapLoadingError={() => setFailed(true)}
      onPress={event => {
        const coords = (event?.geometry as { coordinates?: unknown } | undefined)?.coordinates;
        if (valid(coords)) onSelect([coords[0], coords[1]]);
      }}
    >
      <Mapbox.Camera centerCoordinate={point} zoomLevel={15} animationDuration={250} />
      <Mapbox.PointAnnotation id="dropped-pin" coordinate={point}>
        <View collapsable={false} style={styles.destination}>
          <Icon name="pin-outline" tint="white" size={18} />
        </View>
      </Mapbox.PointAnnotation>
    </Mapbox.MapView>
    <View pointerEvents="none" style={[styles.info, { bottom: 10, left: 10, right: 10 }]}>
      <Quiet style={styles.caption}>Tap anywhere on the map to adjust the pin.</Quiet>
    </View>
  </View>;
}
