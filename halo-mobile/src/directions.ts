export type Coordinate = [number, number];
export type Route = { points: Coordinate[]; minutes: number; km: number };

export async function directions(start: Coordinate, end: Coordinate, walking: boolean, signal: AbortSignal): Promise<Route> {
  const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim();
  if (!token) throw new Error('Missing Mapbox token');
  const profile = walking ? 'walking' : 'driving-traffic';
  const url = `https://api.mapbox.com/directions/v5/mapbox/${profile}/${start.join(',')};${end.join(',')}?geometries=geojson&overview=full&access_token=${encodeURIComponent(token)}`;
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Directions unavailable');
  const route = (await response.json()).routes?.[0];
  const points = route?.geometry?.coordinates;
  if (!Array.isArray(points) || points.length < 2 || !points.every(p => Array.isArray(p) &&
    Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90)
    || !Number.isFinite(route.duration) || !Number.isFinite(route.distance)) throw new Error('No route');
  return { points, minutes: Math.max(1, Math.ceil(route.duration / 60)), km: route.distance / 1000 };
}
