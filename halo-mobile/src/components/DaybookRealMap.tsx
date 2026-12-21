import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NativeModules, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import type { SavedTrip } from '../api';
import { directions, type Coordinate } from '../directions';
import { RouteArt } from './RouteArt';
import { Icon, color } from './ui';

const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim();
function loadMaps(): typeof import('@rnmapbox/maps').default | undefined {
  if (!token?.startsWith('pk.') || !NativeModules.RNMBXModule) return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Native module must be checked before import.
  return require('@rnmapbox/maps').default;
}
const maps = loadMaps();
if (maps && token) void maps.setAccessToken(token);

const DAYBOOK_MAP_STYLE = JSON.stringify({
  version: 8,
  glyphs: 'mapbox://fonts/mapbox/{fontstack}/{range}.pbf',
  sources: { streets: { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#F1E8F5' } },
    {
      id: 'parks',
      type: 'fill',
      source: 'streets',
      'source-layer': 'landuse',
      filter: ['in', 'class', 'park', 'grass', 'wood'],
      paint: { 'fill-color': '#E3EAD9' },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'streets',
      'source-layer': 'water',
      paint: { 'fill-color': '#D6CEEE' },
    },
    {
      id: 'roads',
      type: 'line',
      source: 'streets',
      'source-layer': 'road',
      filter: ['!in', 'class', 'path', 'construction', 'rail', 'ferry'],
      paint: {
        'line-color': '#FFFCFA',
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.9, 16, 4.5],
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
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.2, 16, 9.5],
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
        'text-padding': 24,
        'text-letter-spacing': 0.04,
      },
      paint: {
        'text-color': '#6F5D83',
        'text-halo-color': '#F7F2FA',
        'text-halo-width': 1.6,
      },
    },
  ],
});

function validCoord(point: unknown): point is Coordinate {
  return (
    Array.isArray(point) &&
    Number.isFinite(point[0]) &&
    Math.abs(point[0]) <= 180 &&
    Number.isFinite(point[1]) &&
    Math.abs(point[1]) <= 90
  );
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
  const padLng = Math.max(0.0025, (east - west) * 0.16);
  const padLat = Math.max(0.0025, (north - south) * 0.14);
  return {
    ne: [east + padLng, north + padLat],
    sw: [west - padLng, south - padLat],
  };
}

/**
 * Reversible experiment: renders the real Mapbox map behind the main Daybook
 * hero for saved journeys that have origin & destination coordinates (e.g.
 * Maya's "Sector 49 -> C-154 South City"). Falls back cleanly to RouteArt.
 */
export function DaybookRealMap({
  trip,
  variant,
  children,
  controls,
  heightLimit,
}: {
  trip?: SavedTrip;
  variant: number;
  children: ReactNode;
  controls: ReactNode;
  heightLimit?: number;
}) {
  const Mapbox = maps;
  const { width, height } = useWindowDimensions();
  const [failed, setFailed] = useState(false);
  const [styleReady, setStyleReady] = useState(false);
  const [routeResult, setRouteResult] = useState<{ key: string; points: Coordinate[] } | null>(null);
  const [headingHeight, setHeadingHeight] = useState(118);

  const origin = useMemo<Coordinate | null>(() => {
    const place = trip?.origin_place;
    if (!place || trip?.origin_current) return null;
    const coord: Coordinate = [place.longitude, place.latitude];
    return validCoord(coord) ? coord : null;
  }, [trip?.origin_current, trip?.origin_place]);

  const destination = useMemo<Coordinate | null>(() => {
    const place = trip?.destination_place;
    if (!place) return null;
    const coord: Coordinate = [place.longitude, place.latitude];
    return validCoord(coord) ? coord : null;
  }, [trip?.destination_place]);

  const isWalk = trip?.default_mode === 'walk';
  const routeKey = origin && destination ? `${origin[0]},${origin[1]}:${destination[0]},${destination[1]}:${isWalk ? 'w' : 'd'}` : '';

  useEffect(() => {
    if (!Mapbox || !origin || !destination || !token) return;
    const controller = new AbortController();
    let active = true;
    void directions(origin, destination, isWalk, controller.signal)
      .then(({ points }) => {
        if (active && points.length >= 2) {
          setRouteResult({ key: routeKey, points });
        }
      })
      .catch(() => {
        // Silently keep straight origin-destination line if directions fails.
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [Mapbox, destination, isWalk, origin, routeKey]);

  const activeRoutePoints = routeResult && routeResult.key === routeKey ? routeResult.points : null;

  const pointsForBounds = useMemo(() => {
    const pts: Coordinate[] = [];
    if (activeRoutePoints?.length) pts.push(...activeRoutePoints);
    if (origin) pts.push(origin);
    if (destination) pts.push(destination);
    return pts;
  }, [activeRoutePoints, destination, origin]);

  const lineShape = useMemo(() => {
    const pts =
      activeRoutePoints && activeRoutePoints.length >= 2
        ? activeRoutePoints
        : origin && destination
          ? [origin, destination]
          : null;
    if (!pts) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'LineString' as const, coordinates: pts },
    };
  }, [activeRoutePoints, destination, origin]);

  if (!Mapbox || failed || !origin || !destination || pointsForBounds.length === 0) {
    return (
      <RouteArt
        origin={trip?.origin_label}
        destination={trip?.destination_label}
        variant={variant}
        heightLimit={heightLimit}
        controls={controls}
      >
        {children}
      </RouteArt>
    );
  }

  const desiredHeight = Math.min(height * 0.595, height - (width < 360 ? 340 : 312));
  const heroHeight = Math.max(292, Math.min(desiredHeight, heightLimit ?? desiredHeight));
  const goingHome = trip?.destination_label.toLowerCase() === 'home';

  const camera = {
    bounds: frame(pointsForBounds),
    padding: {
      paddingTop: Math.max(96, headingHeight + 20),
      paddingBottom: 76,
      paddingLeft: 40,
      paddingRight: 40,
    },
  };

  return (
    <View style={[styles.hero, { minHeight: heroHeight }]}>
      {/* Real Mapbox Canvas */}
      <View style={StyleSheet.absoluteFill}>
        <Mapbox.MapView
          style={StyleSheet.absoluteFill}
          styleJSON={DAYBOOK_MAP_STYLE}
          surfaceView={false}
          compassEnabled={false}
          scaleBarEnabled={false}
          rotateEnabled={false}
          pitchEnabled={false}
          scrollEnabled={false}
          zoomEnabled={false}
          logoEnabled={false}
          attributionEnabled={false}
          onDidFinishLoadingStyle={() => setStyleReady(true)}
          onMapLoadingError={event => {
            if (!event?.type || event.type === 'source' || event.type === 'style') {
              setFailed(true);
            }
          }}
        >
          <Mapbox.Camera
            key={routeKey}
            defaultSettings={camera}
            bounds={camera.bounds}
            padding={camera.padding}
            animationDuration={0}
            animationMode="none"
          />

          {styleReady && lineShape ? (
            <Mapbox.ShapeSource id="daybook-route" shape={lineShape}>
              <Mapbox.LineLayer
                id="daybook-route-casing"
                style={{ lineColor: '#FFFFFF', lineWidth: 10, lineCap: 'round', lineJoin: 'round' }}
              />
              <Mapbox.LineLayer
                id="daybook-route-line"
                style={{ lineColor: color.violet, lineWidth: 5, lineCap: 'round', lineJoin: 'round' }}
              />
            </Mapbox.ShapeSource>
          ) : null}

          <Mapbox.PointAnnotation id="daybook-origin" coordinate={origin}>
            <View collapsable={false} style={styles.originDot} />
          </Mapbox.PointAnnotation>

          <Mapbox.PointAnnotation id="daybook-dest" coordinate={destination}>
            <View collapsable={false} style={styles.destHalo}>
              <View style={styles.destDot}>
                <Icon
                  name={goingHome ? 'home-outline' : 'pin-outline'}
                  tint={color.white}
                  size={14}
                />
              </View>
            </View>
          </Mapbox.PointAnnotation>
        </Mapbox.MapView>

        {/* Soft paper gradient fade behind heading & chips (matches RouteArt feel) */}
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none" aria-hidden>
          <Defs>
            <LinearGradient id="daybook-real-fade" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor={color.paper} stopOpacity={0.96} />
              <Stop offset="26%" stopColor={color.paper} stopOpacity={0.72} />
              <Stop offset="48%" stopColor={color.paper} stopOpacity={0} />
              <Stop offset="86%" stopColor={color.paper} stopOpacity={0} />
              <Stop offset="100%" stopColor={color.paper} stopOpacity={0.28} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#daybook-real-fade)" />
        </Svg>
      </View>

      <View
        style={styles.heading}
        onLayout={event => {
          const next = Math.round(event.nativeEvent.layout.height);
          if (next > 0 && Math.abs(next - headingHeight) > 4) setHeadingHeight(next);
        }}
      >
        {children}
      </View>
      <View style={styles.spacer} />
      <View style={styles.controls}>{controls}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { marginHorizontal: -22, overflow: 'hidden', backgroundColor: '#F1E8F5' },
  heading: { paddingHorizontal: 22, paddingTop: 9, gap: 3, zIndex: 1 },
  spacer: { flexGrow: 1, minHeight: 145 },
  controls: { paddingHorizontal: 18, paddingBottom: 8, zIndex: 1 },
  originDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: color.violet,
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
  destHalo: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(130, 95, 252, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  destDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: color.violet,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
