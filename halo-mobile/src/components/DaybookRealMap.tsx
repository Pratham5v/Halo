import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { NativeModules, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import type { SavedTrip } from '../api';
import {
  buildRouteTrafficFeatureCollection,
  directions,
  trafficLineColorExpression,
  type CongestionLevel,
  type Coordinate,
} from '../directions';
import { s, useResponsiveLayout } from '../layout';
import { CHRISTMAS_PALETTE, useSeasonalTheme } from '../seasonal-theme';
import { FestiveSantaHat, FestiveSnow } from './ChristmasDecor';
import { BreathingRing } from './Motion';
import { RouteArt } from './RouteArt';
import { Avatar, Icon, color } from './ui';

const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim();
function loadMaps(): typeof import('@rnmapbox/maps').default | undefined {
  if (!token?.startsWith('pk.') || !NativeModules.RNMBXModule) return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Native module must be checked before import.
  return require('@rnmapbox/maps').default;
}
const maps = loadMaps();
if (maps && token) void maps.setAccessToken(token);

const DAYBOOK_CHRISTMAS_MAP_STYLE = JSON.stringify({
  version: 8,
  glyphs: 'mapbox://fonts/mapbox/{fontstack}/{range}.pbf',
  sources: { streets: { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': CHRISTMAS_PALETTE.mapBg } },
    {
      id: 'parks',
      type: 'fill',
      source: 'streets',
      'source-layer': 'landuse',
      filter: ['in', 'class', 'park', 'grass', 'wood'],
      paint: { 'fill-color': CHRISTMAS_PALETTE.mapPark },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'streets',
      'source-layer': 'water',
      paint: { 'fill-color': CHRISTMAS_PALETTE.mapWater },
    },
    {
      id: 'roads',
      type: 'line',
      source: 'streets',
      'source-layer': 'road',
      filter: ['!in', 'class', 'path', 'construction', 'rail', 'ferry'],
      paint: {
        'line-color': '#FFFFFF',
        'line-opacity': 0.55,
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.7, 16, 3.2],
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
        'line-opacity': 0.96,
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.0, 16, 8.2],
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
        'text-padding': 20,
        'text-letter-spacing': 0.05,
      },
      paint: {
        'text-color': CHRISTMAS_PALETTE.accentDark,
        'text-halo-color': CHRISTMAS_PALETTE.paper,
        'text-halo-width': 1.5,
      },
    },
  ],
});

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
  profileName,
  profileAvatar,
  variant,
  children,
  controls,
  heightLimit,
}: {
  trip?: SavedTrip;
  profileName?: string;
  profileAvatar?: string | null;
  variant: number;
  children: ReactNode;
  controls: ReactNode;
  heightLimit?: number;
}) {
  const Mapbox = maps;
  const { height, short, compact, tight } = useResponsiveLayout();
  const [failed, setFailed] = useState(false);
  const [styleReady, setStyleReady] = useState(false);
  const [routeResult, setRouteResult] = useState<{ key: string; points: Coordinate[]; congestion?: CongestionLevel[] } | null>(null);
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
      .then(({ points, congestion }) => {
        if (active && points.length >= 2) {
          setRouteResult({ key: routeKey, points, congestion });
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
  const activeRouteCongestion = routeResult && routeResult.key === routeKey ? routeResult.congestion : undefined;

  const pointsForBounds = useMemo(() => {
    const pts: Coordinate[] = [];
    if (activeRoutePoints?.length) pts.push(...activeRoutePoints);
    if (origin) pts.push(origin);
    if (destination) pts.push(destination);
    return pts;
  }, [activeRoutePoints, destination, origin]);

  const lineShape = useMemo(() => {
    const raw =
      activeRoutePoints && activeRoutePoints.length >= 2
        ? activeRoutePoints
        : origin && destination
          ? [origin, destination]
          : null;
    if (!raw) return null;
    // Drop micro-kink vertices (< ~14m) near snap points so corners around the avatar stay smooth.
    const minDist = 0.00013;
    const pts: Coordinate[] = [raw[0]];
    for (let i = 1; i < raw.length - 1; i += 1) {
      const prev = pts[pts.length - 1];
      if (Math.hypot(raw[i][0] - prev[0], raw[i][1] - prev[1]) >= minDist) {
        pts.push(raw[i]);
      }
    }
    const last = raw[raw.length - 1];
    if (pts.length === 1 || Math.hypot(last[0] - pts[pts.length - 1][0], last[1] - pts[pts.length - 1][1]) >= minDist * 0.5) {
      pts.push(last);
    } else {
      pts[pts.length - 1] = last;
    }
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'LineString' as const, coordinates: pts },
    };
  }, [activeRoutePoints, destination, origin]);

  const trafficLineShape = useMemo(() => {
    if (activeRoutePoints && activeRoutePoints.length >= 2 && activeRouteCongestion?.length === activeRoutePoints.length - 1) {
      return buildRouteTrafficFeatureCollection(activeRoutePoints, activeRouteCongestion);
    }
    return lineShape;
  }, [activeRouteCongestion, activeRoutePoints, lineShape]);

  const routePoints = lineShape?.geometry.coordinates ?? null;
  const seasonal = useSeasonalTheme();

  // Precompute cumulative arc length so the sheen glides at constant visual speed along curved roads.
  const arcData = useMemo(() => {
    if (!routePoints || routePoints.length < 2) return null;
    const cum: number[] = [0];
    let total = 0;
    for (let i = 1; i < routePoints.length; i += 1) {
      const dx = routePoints[i][0] - routePoints[i - 1][0];
      const dy = routePoints[i][1] - routePoints[i - 1][1];
      total += Math.hypot(dx, dy);
      cum.push(total);
    }
    return total > 0 ? { pts: routePoints, cum, total } : null;
  }, [routePoints]);

  if (!Mapbox || failed || !origin || !destination || pointsForBounds.length === 0) {
    return (
      <RouteArt
        origin={trip?.origin_label}
        destination={trip?.destination_label}
        profileName={profileName}
        profileAvatar={profileAvatar}
        variant={variant}
        heightLimit={heightLimit}
        controls={controls}
      >
        {children}
      </RouteArt>
    );
  }

  const reserve = Math.round((tight ? 344 : compact ? 328 : 312) * (compact ? 0.92 : 1));
  const maxFraction = short ? 0.56 : compact ? 0.58 : 0.595;
  const desiredHeight = Math.min(height * maxFraction, height - reserve);
  const minHero = Math.round((short ? 236 : compact ? 264 : 292));
  const heroHeight = Math.max(minHero, Math.min(desiredHeight, heightLimit ?? desiredHeight));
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
    <View style={[styles.hero, { minHeight: heroHeight, backgroundColor: seasonal.isChristmas ? CHRISTMAS_PALETTE.mapBg : '#F1E8F5' }]}>
      {/* Real Mapbox Canvas */}
      <View style={StyleSheet.absoluteFill}>
        <Mapbox.MapView
          style={StyleSheet.absoluteFill}
          styleJSON={seasonal.useFrostMap ? DAYBOOK_CHRISTMAS_MAP_STYLE : DAYBOOK_MAP_STYLE}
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

          {styleReady && trafficLineShape ? (
            <Mapbox.ShapeSource id="daybook-route" shape={trafficLineShape}>
              <Mapbox.LineLayer
                id="daybook-route-glow"
                style={{
                  lineColor: CHRISTMAS_PALETTE.gold,
                  lineWidth: 22,
                  lineBlur: 9,
                  lineOpacity: seasonal.isChristmas ? 0.46 : 0,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
              <Mapbox.LineLayer
                id="daybook-route-casing"
                style={{ lineColor: '#FFFFFF', lineWidth: 10.5, lineCap: 'round', lineJoin: 'round' }}
              />
              <Mapbox.LineLayer
                id="daybook-route-line"
                style={{
                  lineColor: trafficLineColorExpression(seasonal.accent),
                  lineWidth: 6,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
            </Mapbox.ShapeSource>
          ) : null}
          {styleReady && lineShape && arcData ? (
            <DaybookRoutePulse
              Mapbox={Mapbox}
              arcData={arcData}
              lineColor={seasonal.isChristmas ? '#F8DC94' : '#FFFFFF'}
            />
          ) : null}

          <Mapbox.MarkerView id="daybook-origin" coordinate={origin} anchor={{ x: 0.5, y: 0.635 }} allowOverlap>
            <View collapsable={false} style={{ width: 38, height: 52, paddingTop: 14, alignItems: 'center' }}>
              <View style={styles.originAvatarRing}>
                {profileName ? (
                  <Avatar name={profileName} size={32} portrait={profileAvatar ?? undefined} />
                ) : (
                  <View style={styles.originDotInner} />
                )}
              </View>
              {seasonal.isChristmas ? (
                <FestiveSantaHat
                  size={25}
                  style={{ position: 'absolute', top: 0, left: 6, transform: [{ rotate: '-10deg' }] }}
                />
              ) : null}
            </View>
          </Mapbox.MarkerView>

          <Mapbox.MarkerView id="daybook-dest" coordinate={destination} allowOverlap>
            <View collapsable={false} style={[styles.destHalo, seasonal.isChristmas && { backgroundColor: 'rgba(230, 196, 114, 0.24)' }]}>
              <BreathingRing
                size={42}
                color={seasonal.isChristmas ? CHRISTMAS_PALETTE.gold : '#825FFC'}
                duration={2900}
                maxScale={1.95}
                peakOpacity={seasonal.isChristmas ? 0.42 : 0.34}
              />
              <View style={[styles.destDot, { backgroundColor: seasonal.accent }]}>
                <Icon
                  name={goingHome ? 'home-outline' : 'pin-outline'}
                  tint={color.white}
                  size={17}
                />
              </View>
            </View>
          </Mapbox.MarkerView>
        </Mapbox.MapView>

        {/* Soft paper gradient fade behind heading & chips (matches RouteArt feel) */}
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none" aria-hidden>
          <Defs>
            <LinearGradient id="daybook-real-fade" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor={seasonal.paper} stopOpacity={0.98} />
              <Stop offset="28%" stopColor={seasonal.paper} stopOpacity={0.78} />
              <Stop offset="50%" stopColor={seasonal.paper} stopOpacity={0} />
              <Stop offset="86%" stopColor={seasonal.paper} stopOpacity={0} />
              <Stop offset="100%" stopColor={seasonal.paper} stopOpacity={0.24} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#daybook-real-fade)" />
        </Svg>
        {seasonal.isChristmas ? <FestiveSnow dense /> : null}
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

type ArcData = { pts: Coordinate[]; cum: number[]; total: number };
const EMPTY_FC = { type: 'FeatureCollection' as const, features: [] };

// Isolated so the 30fps GeoJSON pulse NEVER re-renders Mapbox.MapView, markers, or snowfall.
const DaybookRoutePulse = memo(function DaybookRoutePulse({
  Mapbox,
  arcData,
  lineColor,
}: {
  Mapbox: typeof import('@rnmapbox/maps').default;
  arcData: ArcData;
  lineColor: string;
}) {
  const [focused, setFocused] = useState(true);
  const [pulsePhase, setPulsePhase] = useState(-1);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  useEffect(() => {
    if (!focused) return;
    let rafId = 0;
    let cancelled = false;
    let lastEmit = 0;
    let wasResting = false;
    const start = Date.now();
    const glideMs = 3200;
    const restMs = 3000;
    const cycleMs = glideMs + restMs;
    const frameInterval = 33; // ~30Hz GeoJSON updates — silky without flooding the Mapbox bridge

    const step = (now: number) => {
      if (cancelled) return;
      const elapsed = (Date.now() - start) % cycleMs;
      if (elapsed <= glideMs) {
        wasResting = false;
        if (now - lastEmit >= frameInterval) {
          lastEmit = now;
          const raw = elapsed / glideMs;
          const eased = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
          setPulsePhase(eased);
        }
      } else if (!wasResting) {
        wasResting = true;
        setPulsePhase(-1);
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [arcData, focused]);

  const pulseShape = useMemo(() => {
    if (pulsePhase < 0) return EMPTY_FC;
    const { pts, cum, total } = arcData;
    const headDist = pulsePhase * total;
    const span = total * 0.08;
    const tailDist = Math.max(0, headDist - span);
    const pointAt = (dist: number): Coordinate => {
      let lo = 0;
      let hi = cum.length - 1;
      while (lo < hi - 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= dist) lo = mid;
        else hi = mid;
      }
      const segLen = cum[hi] - cum[lo] || 1;
      const f = Math.min(1, Math.max(0, (dist - cum[lo]) / segLen));
      return [
        pts[lo][0] + (pts[hi][0] - pts[lo][0]) * f,
        pts[lo][1] + (pts[hi][1] - pts[lo][1]) * f,
      ];
    };
    const seg: Coordinate[] = [pointAt(tailDist)];
    for (let i = 1; i < cum.length - 1; i += 1) {
      if (cum[i] > tailDist && cum[i] < headDist) seg.push(pts[i]);
    }
    seg.push(pointAt(headDist));
    if (seg.length < 2) return EMPTY_FC;
    return {
      type: 'FeatureCollection' as const,
      features: [{
        type: 'Feature' as const,
        properties: {},
        geometry: { type: 'LineString' as const, coordinates: seg },
      }],
    };
  }, [arcData, pulsePhase]);

  const opacity =
    pulsePhase < 0 ? 0 : pulsePhase < 0.1 ? pulsePhase / 0.1 : pulsePhase > 0.88 ? (1 - pulsePhase) / 0.12 : 0.92;

  return (
    <Mapbox.ShapeSource id="daybook-route-pulse" shape={pulseShape}>
      <Mapbox.LineLayer
        id="daybook-route-pulse-glow"
        style={{
          lineColor,
          lineWidth: 3.8,
          lineOpacity: opacity,
          lineCap: 'round',
          lineJoin: 'round',
        }}
      />
    </Mapbox.ShapeSource>
  );
});

const styles = StyleSheet.create({
  hero: { marginHorizontal: s(-22), overflow: 'hidden', backgroundColor: '#F1E8F5' },
  heading: { paddingHorizontal: s(22), paddingTop: s(9), gap: s(3), zIndex: 1 },
  spacer: { flexGrow: 1, minHeight: s(145) },
  controls: { paddingHorizontal: s(18), paddingBottom: s(8), zIndex: 1 },
  originAvatarRing: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#2B1F42',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 5,
    elevation: 4,
  },
  originDotInner: {
    width: s(12),
    height: s(12),
    borderRadius: s(6),
    backgroundColor: color.violet,
  },
  destHalo: {
    width: s(56),
    height: s(56),
    borderRadius: s(28),
    backgroundColor: 'rgba(130, 95, 252, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  destDot: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    backgroundColor: color.violet,
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
