import {
  buildRouteTrafficFeatureCollection,
  directions,
  trafficLineColorExpression,
  type CongestionLevel,
} from '../directions';
import { useFocusEffect } from 'expo-router';
import * as Location from 'expo-location';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, NativeModules, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import type { Journey, Place } from '../api';
import { distanceMeters, isWithinArrivalRadius, notifyArrivalProximity } from '../checkin-notifications';
import { reportHaloError } from '../sentry';
import { useSeasonalTheme, CHRISTMAS_PALETTE } from '../seasonal-theme';
import { useSession } from '../session';
import { FestiveSleigh } from './ChristmasDecor';
import { JourneyMapFallback } from './JourneyMapFallback';
import { Avatar, color, Icon, Quiet, Strong } from './ui';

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

export type LiveRouteEta = { minutes: number; km: number; predictedArrivalMs: number };

type Props = {
  trip: Journey;
  height: number;
  sosEdge: 'left' | 'right';
  onLiveEta?: (eta: LiveRouteEta) => void;
  onNearDestination?: () => void;
};
export function RealJourneyMap({ trip, height, sosEdge, onLiveEta, onNearDestination }: Props) {
  const dest = trip.sender_destination;
  if (!maps || !dest || !valid([dest.longitude, dest.latitude])) {
    return <JourneyMapFallback trip={trip} height={height}
      message={!dest ? 'No destination pin saved for this journey.' : 'Map unavailable in this build.'} />;
  }
  return <RoutePreview key={trip.id} sosEdge={sosEdge} trip={trip} height={height} destination={dest} Mapbox={maps} onLiveEta={onLiveEta} onNearDestination={onNearDestination} />;
}

function RoutePreview({ trip, height, destination, Mapbox, sosEdge, onLiveEta, onNearDestination }: Props & { destination: Place; Mapbox: NonNullable<typeof maps> }) {
  const { width } = useWindowDimensions();
  const seasonal = useSeasonalTheme();
  const { data, profileName, profileAvatar } = useSession();
  const isOwner = data?.me.id === trip.sender_id;
  const senderLabel = isOwner ? (profileName ?? trip.sender_name) : trip.sender_name;
  const senderPortrait = isOwner ? (profileAvatar ?? undefined) : undefined;
  const [position, setPosition] = useState<Coordinate | null>(() => {
    const lp = trip.live_point;
    if (!lp || !valid([lp.longitude, lp.latitude])) return null;
    if (Date.now() - Date.parse(lp.captured_at) > 5 * 60_000) return null;
    return [lp.longitude, lp.latitude];
  });
  const [route, setRoute] = useState<{ points: Coordinate[]; congestion?: CongestionLevel[] } | null>(null);
  const [routeError, setRouteError] = useState('');
  const lastRouteFetchRef = useRef<{ at: number; point: Coordinate } | null>(null);
  const wasAwayRef = useRef(false);
  const arrivalTriggeredRef = useRef(false);
  const onLiveEtaRef = useRef(onLiveEta);
  const onNearDestinationRef = useRef(onNearDestination);
  useEffect(() => {
    onLiveEtaRef.current = onLiveEta;
    onNearDestinationRef.current = onNearDestination;
  }, [onLiveEta, onNearDestination]);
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
        lastRouteFetchRef.current = null;
      }
    });
    setForeground(AppState.currentState === 'active');
    return () => { listener.remove(); setFocused(false); setPosition(null); setRoute(null); lastRouteFetchRef.current = null; };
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
      if (isOwner && trip.status === 'active' && (coords.accuracy == null || coords.accuracy <= 120)) {
        const currentPos = { latitude: coords.latitude, longitude: coords.longitude };
        const dist = distanceMeters(currentPos, destination);
        if (dist > 200) {
          wasAwayRef.current = true;
        } else if (!arrivalTriggeredRef.current && isWithinArrivalRadius(currentPos, destination)) {
          const startedMs = Date.parse(trip.started_at);
          const elapsedMs = Number.isFinite(startedMs) ? Date.now() - startedMs : 0;
          if (wasAwayRef.current || elapsedMs >= 120_000) {
            arrivalTriggeredRef.current = true;
            onNearDestinationRef.current?.();
            void notifyArrivalProximity({
              journeyId: trip.id,
              label: trip.saved_trip?.destination_label,
            });
          }
        }
      }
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
  }, [active, destination, isOwner, trip.id, trip.saved_trip?.destination_label, trip.started_at, trip.status]);

  useEffect(() => {
    if (!active || !position || transit || !token) return;
    const prev = lastRouteFetchRef.current;
    if (prev) {
      const elapsedMs = Date.now() - prev.at;
      const movedDeg = Math.hypot(position[0] - prev.point[0], position[1] - prev.point[1]);
      if (elapsedMs < 90_000 && movedDeg < 0.0023) return;
    }
    const controller = new AbortController();
    let current = true;
    const timer = setTimeout(() => controller.abort(), 12000);
    void directions(position, end, profile === 'walking', controller.signal).then(({ points, minutes, km, congestion }) => {
      if (current) {
        lastRouteFetchRef.current = { at: Date.now(), point: position };
        setRoute({ points, congestion });
        setRouteError('');
        setError('');
        onLiveEtaRef.current?.({ minutes, km, predictedArrivalMs: Date.now() + minutes * 60_000 });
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
    ? { bounds: frame([position, end, ...(route?.points ?? [])]), padding: { paddingTop: 78, paddingBottom: Math.min(104, height * 0.31), paddingLeft: 44, paddingRight: 44 } }
    : { centerCoordinate: end, zoomLevel: 13.5 }, [position, end, route, height]);
  const line = useMemo(() => route ? buildRouteTrafficFeatureCollection(route.points, route.congestion) : null, [route]);

  function retry() {
    if (settings) {
      setSettings(false);
      setError('Retry after enabling location.');
      void Linking.openSettings().catch(() => setError('Open Halo permissions in Settings.'));
      return;
    }
    lastRouteFetchRef.current = null;
    setRoute(null);
    setRouteError('');
    setPosition(null);
    setError('');
    setEnabled(true);
  }

  if (failed) return <View>
    <JourneyMapFallback trip={trip} height={height} message="Map unavailable. Check your connection." />
    <Pressable style={styles.action} accessibilityRole="button" onPress={() => {
      lastRouteFetchRef.current = null;
      setEnabled(true); setPosition(null); setRoute(null); setFailed(false);
    }}><Strong style={styles.label}>Retry map</Strong></Pressable>
  </View>;

  const info = error || (!position ? 'Finding your position…'
    : transit ? 'Position and destination only · Transit routing unavailable'
    : !route ? (routeError || 'Finding your route…') : routeError);
  return <View style={{ height, backgroundColor: '#EFEAF8' }}>
    <Mapbox.MapView style={StyleSheet.absoluteFill} styleJSON={mapStyle} surfaceView={false}
      logoEnabled attributionEnabled logoPosition={{ bottom: 28, left: 10 }} attributionPosition={{ bottom: 28, left: 106 }}
      compassEnabled={false} scaleBarEnabled={false} rotateEnabled={false} pitchEnabled={false}
      onMapLoadingError={event => {
        if (!event?.type || event.type === 'source' || event.type === 'style') {
          reportHaloError('map', new Error(`Mapbox load error (${event?.type ?? 'unknown'})`), {
            extra: { component: 'RoutePreview', event_type: event?.type ?? 'unknown' },
          });
          setFailed(true);
        }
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
        <Mapbox.LineLayer
          id="route-line"
          style={{
            lineColor: trafficLineColorExpression(seasonal.isChristmas ? seasonal.accent : color.violet),
            lineWidth: 5,
            lineCap: 'round',
            lineJoin: 'round',
          }}
        />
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
      <Mapbox.MarkerView id="destination" coordinate={end} allowOverlap allowOverlapWithPuck anchor={{ x: 0.5, y: 0.5 }}>
        <View collapsable={false} style={[styles.destination, seasonal.isChristmas && { backgroundColor: seasonal.accent }]}>
          <Icon name={trip.saved_trip?.destination_label.toLowerCase() === 'home' ? 'home-outline' : 'pin-outline'} tint="white" size={18} />
        </View>
      </Mapbox.MarkerView>
      {position && (seasonal.isChristmas ? (
        <Mapbox.MarkerView id="current-position-sleigh" coordinate={position} allowOverlap allowOverlapWithPuck anchor={{ x: 0.5, y: 0.5 }}>
          <View collapsable={false}>
            <FestiveSleigh size={52} accent={seasonal.accent} />
          </View>
        </Mapbox.MarkerView>
      ) : (
        <Mapbox.MarkerView id="current-position" coordinate={position} allowOverlap allowOverlapWithPuck anchor={{ x: 0.5, y: 0.5 }}>
          <View collapsable={false} style={styles.avatarMarker}>
            <Avatar name={senderLabel || undefined} portrait={senderPortrait} size={34} />
          </View>
        </Mapbox.MarkerView>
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
  avatarMarker: {
    padding: 2.5,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: color.violet,
    backgroundColor: '#FFFFFF',
    boxShadow: '0 4px 12px rgba(48, 19, 51, 0.24)',
  },
});

function accuracyPolygon(center: Coordinate, radiusMeters: number): GeoJSON.Feature<GeoJSON.Polygon> {
  const [lng, lat] = center;
  const clamped = Math.max(8, Math.min(2000, radiusMeters));
  const latDeg = clamped / 111_320;
  const lngDeg = clamped / (111_320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const coords: [number, number][] = [];
  const steps = 48;
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    coords.push([lng + Math.cos(theta) * lngDeg, lat + Math.sin(theta) * latDeg]);
  }
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'Polygon', coordinates: [coords] },
  };
}

export function PreviewMap({
  points, congestion, accent = 'violet', height = 180, embedded = false, accuracyMeters, areaLabel, avatarName, avatarPortrait,
  interactive = false, onInteractChange,
}: {
  points: Coordinate[]; congestion?: CongestionLevel[]; accent?: 'violet' | 'sos'; height?: number; embedded?: boolean;
  accuracyMeters?: number | null; areaLabel?: string | null; avatarName?: string | null; avatarPortrait?: string | null;
  interactive?: boolean; onInteractChange?: (interacting: boolean) => void;
}) {
  const Mapbox = maps;
  const [failed, setFailed] = useState(false);
  const [detached, setDetached] = useState(false);
  const cameraRef = useRef<{ setCamera: (cfg: { centerCoordinate: Coordinate; zoomLevel?: number; animationDuration?: number; animationMode?: 'flyTo' | 'easeTo' | 'moveTo' }) => void } | null>(null);
  const primaryLng = points[0]?.[0];
  const primaryLat = points[0]?.[1];
  const zoomLevel = points.length === 1 && accuracyMeters && accuracyMeters > 120 ? 14 : 15.3;

  useEffect(() => {
    if (!interactive || detached || points.length !== 1 || primaryLng == null || primaryLat == null) return;
    cameraRef.current?.setCamera({
      centerCoordinate: [primaryLng, primaryLat],
      zoomLevel,
      animationDuration: 550,
      animationMode: 'easeTo',
    });
  }, [detached, interactive, points.length, primaryLat, primaryLng, zoomLevel]);

  const accuracyShape = useMemo(() => {
    if (points.length !== 1 || !accuracyMeters || accuracyMeters <= 0) return null;
    return accuracyPolygon(points[0], accuracyMeters);
  }, [points, accuracyMeters]);
  if (!Mapbox || failed || !points.length) return <Quiet>Map unavailable on this build.</Quiet>;
  const pinColor = accent === 'sos' ? '#AE301D' : color.violet;
  const haloFill = accent === 'sos' ? 'rgba(174, 48, 29, 0.08)' : 'rgba(71, 32, 234, 0.08)';
  const haloStroke = accent === 'sos' ? 'rgba(174, 48, 29, 0.22)' : 'rgba(71, 32, 234, 0.22)';
  const camera = points.length > 1 ? { bounds: frame(points), padding: { paddingTop: 30, paddingBottom: 34, paddingLeft: 32, paddingRight: 32 } }
    : { centerCoordinate: points[0], zoomLevel };

  const recenter = () => {
    setDetached(false);
    if (points.length === 1) {
      cameraRef.current?.setCamera({
        centerCoordinate: points[0],
        zoomLevel,
        animationDuration: 450,
        animationMode: 'flyTo',
      });
    }
  };

  return <View
    onTouchStart={interactive ? () => onInteractChange?.(true) : undefined}
    onTouchEnd={interactive ? () => onInteractChange?.(false) : undefined}
    onTouchCancel={interactive ? () => onInteractChange?.(false) : undefined}
    style={[{ height, overflow: 'hidden', position: 'relative' }, !embedded && { borderRadius: 16, borderWidth: 1, borderColor: color.line }]}
  >
    <Mapbox.MapView
      style={StyleSheet.absoluteFill}
      styleJSON={mapStyle}
      surfaceView={false}
      scaleBarEnabled={false}
      compassEnabled={false}
      onMapLoadingError={() => {
        reportHaloError('map', new Error('Mapbox preview load error'), {
          critical: accent === 'sos',
          extra: { component: 'PreviewMap', accent },
        });
        setFailed(true);
      }}
      onCameraChanged={interactive ? event => {
        if (event?.gestures?.isGestureActive) setDetached(true);
      } : undefined}
      scrollEnabled={interactive}
      zoomEnabled={interactive}
      rotateEnabled={interactive}
      pitchEnabled={false}
    >
      {interactive && points.length === 1 ? (
        <Mapbox.Camera
          ref={cameraRef as never}
          defaultSettings={{ centerCoordinate: points[0], zoomLevel }}
        />
      ) : (
        <Mapbox.Camera {...camera} animationDuration={0} />
      )}
      {accuracyShape ? (
        <Mapbox.ShapeSource id="preview-accuracy" shape={accuracyShape}>
          <Mapbox.FillLayer id="accuracy-fill" style={{ fillColor: haloFill }} />
          <Mapbox.LineLayer id="accuracy-ring" style={{ lineColor: haloStroke, lineWidth: 1 }} />
        </Mapbox.ShapeSource>
      ) : null}
      {points.length > 1 && <Mapbox.ShapeSource id="preview-route" shape={buildRouteTrafficFeatureCollection(points, congestion)}>
        <Mapbox.LineLayer id="outline" style={{ lineColor: '#FFFFFF', lineWidth: 9, lineCap: 'round', lineJoin: 'round' }} />
        <Mapbox.LineLayer id="line" style={{ lineColor: trafficLineColorExpression(pinColor), lineWidth: 5, lineCap: 'round', lineJoin: 'round' }} />
      </Mapbox.ShapeSource>}
      {points.length === 1 && (avatarName || avatarPortrait) ? (
        <Mapbox.MarkerView id="preview-avatar" coordinate={points[0]} allowOverlap>
          <View collapsable={false} pointerEvents="none" style={[previewStyles.avatarHaloRing, { borderColor: pinColor }]}>
            <View style={previewStyles.avatarInnerBorder}>
              <Avatar name={avatarName ?? undefined} portrait={avatarPortrait ?? undefined} size={38} />
            </View>
          </View>
        </Mapbox.MarkerView>
      ) : (
        (points.length > 1 ? [points[0], points[points.length - 1]] : points).map((point, i) =>
          <Mapbox.PointAnnotation key={String(i)} id={'marker' + i} coordinate={point}>
            <View collapsable={false} style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 4, borderColor: i ? pinColor : '#FFFFFF', backgroundColor: i ? '#FFFFFF' : pinColor }} />
          </Mapbox.PointAnnotation>)
      )}
    </Mapbox.MapView>
    {areaLabel ? (
      <View pointerEvents="none" style={previewStyles.areaPill}>
        <View style={[previewStyles.areaDot, { backgroundColor: pinColor }]} />
        <Strong numberOfLines={1} style={previewStyles.areaText}>{areaLabel}</Strong>
      </View>
    ) : null}
    {interactive && detached && points.length === 1 ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Recenter map on your location"
        onPress={recenter}
        style={({ pressed }) => [previewStyles.recenterBtn, pressed && { opacity: 0.78 }]}
      >
        <Icon name="locate-outline" size={18} tint={pinColor} />
      </Pressable>
    ) : null}
  </View>;
}

const previewStyles = StyleSheet.create({
  areaPill: {
    position: 'absolute',
    top: s(10),
    left: s(10),
    maxWidth: '78%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(10),
    paddingVertical: s(5),
    borderRadius: 999,
    backgroundColor: 'rgba(255, 252, 250, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(231, 220, 232, 0.95)',
  },
  areaDot: { width: 6, height: 6, borderRadius: 3 },
  areaText: { fontSize: sf(11.5), lineHeight: sf(15), color: color.ink, flexShrink: 1 },
  avatarHaloRing: {
    padding: 2.5,
    borderRadius: 999,
    borderWidth: 2,
    backgroundColor: '#FFFFFF',
    boxShadow: '0 6px 18px rgba(48, 19, 51, 0.24)',
  },
  avatarInnerBorder: {
    borderRadius: 999,
    overflow: 'hidden',
  },
  recenterBtn: {
    position: 'absolute',
    right: s(10),
    bottom: s(10),
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    backgroundColor: 'rgba(255, 252, 250, 0.96)',
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 4px 12px rgba(48, 19, 51, 0.16)',
  },
});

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
      onMapLoadingError={() => {
        reportHaloError('map', new Error('Mapbox pin-drop load error'), {
          extra: { component: 'PinDropMap' },
        });
        setFailed(true);
      }}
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
