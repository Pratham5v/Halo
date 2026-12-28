import { memo, useMemo, useState, type ReactNode } from 'react';
import { NativeModules, StyleSheet, View } from 'react-native';

import type { Coordinate } from '../directions';
import type { TravelPalette } from '../travel-mode';
import { Icon, color, type IconName } from './ui';

import { s } from '../layout';
const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim();
function loadMaps(): typeof import('@rnmapbox/maps').default | undefined {
  if (!token?.startsWith('pk.') || !NativeModules.RNMBXModule) return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Native module must be checked before import.
  return require('@rnmapbox/maps').default;
}
const maps = loadMaps();
if (maps && token) void maps.setAccessToken(token);

export const hasTravelRealMaps = Boolean(maps);

function buildTravelMapStyle(palette: TravelPalette) {
  return JSON.stringify({
    version: 8,
    glyphs: 'mapbox://fonts/mapbox/{fontstack}/{range}.pbf',
    sources: { streets: { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' } },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': palette.mapBg } },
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
        paint: { 'fill-color': palette.mapRiver },
      },
      {
        id: 'roads',
        type: 'line',
        source: 'streets',
        'source-layer': 'road',
        filter: ['!in', 'class', 'path', 'construction', 'rail', 'ferry'],
        paint: {
          'line-color': '#FFFCFA',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.7, 16, 4.2],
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
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.9, 16, 9.2],
        },
      },
      {
        id: 'areas',
        type: 'symbol',
        source: 'streets',
        'source-layer': 'place_label',
        minzoom: 9,
        layout: {
          'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']],
          'text-font': ['Open Sans Semibold'],
          'text-size': 11,
          'text-padding': 22,
          'text-letter-spacing': 0.05,
        },
        paint: {
          'text-color': palette.mistInk,
          'text-halo-color': '#F9F6FF',
          'text-halo-width': 1.5,
        },
      },
    ],
  });
}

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
  const padLng = Math.max(0.002, (east - west) * 0.14);
  const padLat = Math.max(0.002, (north - south) * 0.14);
  return {
    ne: [east + padLng, north + padLat],
    sw: [west - padLng, south - padLat],
  };
}

export type TravelMapMarker = {
  id: string;
  coordinate: Coordinate;
  selected?: boolean;
  kind?: 'fuel' | 'food' | 'rest' | 'medical' | 'stop';
  tint?: string;
  icon?: IconName;
};

export const TravelMapCanvas = memo(function TravelMapCanvas({
  palette,
  height,
  routePoints,
  origin,
  destination,
  userLocation,
  markers = [],
  onMarkerPress,
  interactive = false,
  bottomPadding = 34,
  fallback,
}: {
  palette: TravelPalette;
  height: number | '100%';
  routePoints?: Coordinate[] | null;
  origin?: Coordinate | null;
  destination?: Coordinate | null;
  userLocation?: Coordinate | null;
  markers?: TravelMapMarker[];
  onMarkerPress?: (id: string) => void;
  interactive?: boolean;
  bottomPadding?: number;
  fallback: ReactNode;
}) {
  const Mapbox = maps;
  const [failed, setFailed] = useState(false);
  const [loadedStyle, setLoadedStyle] = useState<string | null>(null);

  const styleJSON = useMemo(() => buildTravelMapStyle(palette), [palette]);

  const pointsForBounds = useMemo(() => {
    const collected: Coordinate[] = [];
    if (routePoints?.length) {
      for (const pt of routePoints) {
        if (validCoord(pt)) collected.push(pt);
      }
    }
    if (origin && validCoord(origin)) collected.push(origin);
    if (destination && validCoord(destination)) collected.push(destination);
    if (userLocation && validCoord(userLocation)) collected.push(userLocation);
    for (const marker of markers) {
      if (validCoord(marker.coordinate)) collected.push(marker.coordinate);
    }
    return collected;
  }, [destination, markers, origin, routePoints, userLocation]);

  const lineShape = useMemo(() => {
    const pts =
      routePoints && routePoints.length >= 2
        ? routePoints
        : origin && destination && validCoord(origin) && validCoord(destination)
          ? [origin, destination]
          : null;
    if (!pts) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'LineString' as const, coordinates: pts },
    };
  }, [destination, origin, routePoints]);

  const boundsKey = useMemo(() => {
    if (pointsForBounds.length === 0) return 'empty';
    const first = pointsForBounds[0];
    const last = pointsForBounds[pointsForBounds.length - 1];
    return `${pointsForBounds.length}:${first[0].toFixed(3)},${first[1].toFixed(3)}:${last[0].toFixed(3)},${last[1].toFixed(3)}`;
  }, [pointsForBounds]);

  if (!Mapbox || failed || pointsForBounds.length === 0) {
    return <>{fallback}</>;
  }

  const camera =
    pointsForBounds.length > 1
      ? {
          bounds: frame(pointsForBounds),
          padding: {
            paddingTop: 42,
            paddingBottom: bottomPadding,
            paddingLeft: 32,
            paddingRight: 32,
          },
        }
      : { centerCoordinate: pointsForBounds[0], zoomLevel: 13.5 };

  return (
    <View style={[styles.wrap, typeof height === 'number' ? { height } : { flex: 1 }, { backgroundColor: palette.mapBg }]}>
      <Mapbox.MapView
        key={styleJSON}
        style={StyleSheet.absoluteFill}
        styleJSON={styleJSON}
        surfaceView={false}
        compassEnabled={false}
        scaleBarEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        scrollEnabled={interactive}
        zoomEnabled={interactive}
        logoEnabled={false}
        attributionEnabled={false}
        onDidFinishLoadingStyle={() => setLoadedStyle(styleJSON)}
        onMapLoadingError={event => {
          if (!event?.type || event.type === 'source' || event.type === 'style') {
            setFailed(true);
          }
        }}
      >
        <Mapbox.Camera key={interactive ? boundsKey : undefined} {...camera} animationDuration={interactive ? 0 : 350} />
        {loadedStyle === styleJSON && lineShape ? (
          <Mapbox.ShapeSource id="travel-route" shape={lineShape}>
            <Mapbox.LineLayer
              id="travel-route-casing"
              style={{ lineColor: '#FFFFFF', lineWidth: 9, lineCap: 'round', lineJoin: 'round' }}
            />
            <Mapbox.LineLayer
              id="travel-route-line"
              style={{ lineColor: palette.accent, lineWidth: 4.5, lineCap: 'round', lineJoin: 'round' }}
            />
          </Mapbox.ShapeSource>
        ) : null}

        {origin && validCoord(origin) ? (
          <Mapbox.PointAnnotation id="travel-origin" coordinate={origin}>
            <View collapsable={false} style={[styles.originDot, { borderColor: palette.accent }]} />
          </Mapbox.PointAnnotation>
        ) : null}

        {destination && validCoord(destination) ? (
          <Mapbox.PointAnnotation id="travel-destination" coordinate={destination}>
            <View collapsable={false} style={[styles.destDot, { backgroundColor: palette.accent }]}>
              <Icon name="pin-outline" tint={color.white} size={15} />
            </View>
          </Mapbox.PointAnnotation>
        ) : null}

        {markers.map(marker => {
          const isSelected = Boolean(marker.selected);
          return (
            <Mapbox.PointAnnotation
              key={marker.id}
              id={`m-${marker.id}`}
              coordinate={marker.coordinate}
              onSelected={() => onMarkerPress?.(marker.id)}
            >
              <View
                collapsable={false}
                style={[
                  styles.markerPin,
                  isSelected
                    ? { backgroundColor: marker.tint || palette.accent, borderColor: color.white, borderWidth: 3 }
                    : { backgroundColor: '#FFFDFA', borderColor: marker.tint || palette.accent, borderWidth: 2 },
                ]}
              >
                <Icon
                  name={marker.icon || (marker.kind === 'stop' ? 'home-outline' : 'locate-outline')}
                  tint={isSelected ? color.white : marker.tint || palette.accent}
                  size={13}
                />
              </View>
            </Mapbox.PointAnnotation>
          );
        })}

        {userLocation && validCoord(userLocation) ? (
          <Mapbox.PointAnnotation id="travel-user" coordinate={userLocation}>
            <View collapsable={false} style={[styles.userRing, { backgroundColor: `${palette.accent}24` }]}>
              <View style={[styles.userDot, { backgroundColor: palette.accent }]} />
            </View>
          </Mapbox.PointAnnotation>
        ) : null}
      </Mapbox.MapView>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { width: '100%', overflow: 'hidden' },
  originDot: {
    width: s(16),
    height: s(16),
    borderRadius: s(8),
    backgroundColor: '#FFFFFF',
    borderWidth: 3.5,
  },
  destDot: {
    width: s(30),
    height: s(30),
    borderRadius: s(15),
    borderWidth: 3,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  markerPin: {
    width: s(28),
    height: s(28),
    borderRadius: s(14),
    alignItems: 'center',
    justifyContent: 'center',
  },
  userRing: {
    width: s(28),
    height: s(28),
    borderRadius: s(14),
    alignItems: 'center',
    justifyContent: 'center',
  },
  userDot: {
    width: s(14),
    height: s(14),
    borderRadius: s(7),
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
});
