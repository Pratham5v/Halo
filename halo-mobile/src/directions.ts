export type Coordinate = [number, number];
export type CongestionLevel = 'low' | 'moderate' | 'heavy' | 'severe' | 'unknown';
export type Route = {
  points: Coordinate[];
  minutes: number;
  km: number;
  congestion?: CongestionLevel[];
};

const VALID_CONGESTION = new Set<CongestionLevel>(['low', 'moderate', 'heavy', 'severe', 'unknown']);

function normalizeCongestion(raw: unknown, expectedSegments: number): CongestionLevel[] | undefined {
  if (!Array.isArray(raw) || raw.length !== expectedSegments) return undefined;
  return raw.map(item => (typeof item === 'string' && VALID_CONGESTION.has(item as CongestionLevel)
    ? (item as CongestionLevel)
    : 'unknown'));
}

export async function directions(start: Coordinate, end: Coordinate, walking: boolean, signal: AbortSignal): Promise<Route> {
  const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim();
  if (!token) throw new Error('Missing Mapbox token');
  const profile = walking ? 'walking' : 'driving-traffic';
  const annotations = walking ? '' : '&annotations=congestion';
  const url = `https://api.mapbox.com/directions/v5/mapbox/${profile}/${start.join(',')};${end.join(',')}?geometries=geojson&overview=full${annotations}&access_token=${encodeURIComponent(token)}`;
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Directions unavailable');
  const route = (await response.json()).routes?.[0];
  const points = route?.geometry?.coordinates;
  if (!Array.isArray(points) || points.length < 2 || !points.every(p => Array.isArray(p) &&
    Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90)
    || !Number.isFinite(route.duration) || !Number.isFinite(route.distance)) throw new Error('No route');
  const congestion = walking
    ? undefined
    : normalizeCongestion(route?.legs?.[0]?.annotation?.congestion, points.length - 1);
  return {
    points,
    minutes: Math.max(1, Math.ceil(route.duration / 60)),
    km: route.distance / 1000,
    congestion,
  };
}

/**
 * Groups consecutive route segments with identical congestion levels into merged LineStrings
 * so Mapbox renders smooth traffic-colored routes without per-segment cap artifacts.
 */
export function buildRouteTrafficFeatureCollection(
  points: Coordinate[],
  congestion?: CongestionLevel[],
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  if (points.length < 2) {
    return { type: 'FeatureCollection', features: [] };
  }
  if (!congestion || congestion.length !== points.length - 1) {
    return {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { congestion: 'low' },
        geometry: { type: 'LineString', coordinates: points },
      }],
    };
  }

  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  let currentLevel: CongestionLevel = congestion[0];
  let segmentCoords: Coordinate[] = [points[0], points[1]];

  for (let i = 1; i < congestion.length; i += 1) {
    const level = congestion[i];
    if (level === currentLevel) {
      segmentCoords.push(points[i + 1]);
    } else {
      features.push({
        type: 'Feature',
        properties: { congestion: currentLevel },
        geometry: { type: 'LineString', coordinates: segmentCoords },
      });
      currentLevel = level;
      segmentCoords = [points[i], points[i + 1]];
    }
  }

  features.push({
    type: 'Feature',
    properties: { congestion: currentLevel },
    geometry: { type: 'LineString', coordinates: segmentCoords },
  });

  return { type: 'FeatureCollection', features };
}

export function trafficLineColorExpression(
  baseColor: string,
): ['match', ['get', 'congestion'], 'moderate', string, 'heavy', string, 'severe', string, string] {
  return [
    'match',
    ['get', 'congestion'],
    'moderate', '#E59A2B',
    'heavy', '#D94B38',
    'severe', '#AE301D',
    baseColor,
  ];
}
