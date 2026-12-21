import type { Circle, SavedTrip } from './api';

export const modes = [
  { id: 'drive', name: 'Drive' },
  { id: 'cab', name: 'Cab' },
  { id: 'transit', name: 'Metro' },
  { id: 'walk', name: 'Walk' },
] as const;

export type TravelMode = (typeof modes)[number]['id'];
export function estimateArrival(minutes: number, now = Date.now()) {
  return Math.min(now + 86_400_000, Math.ceil((now + minutes * 60_000) / 60_000) * 60_000);
}

export function eligibleCircles(circles: Circle[], ownerId: number) {
  return circles.filter(circle => circle.members.some(member => member.user_id !== ownerId));
}

export function journeyCircle(circles: Circle[], id?: string | null) {
  return id ? circles.find(circle => circle.id === id) : circles.length === 1 ? circles[0] : undefined;
}

export function journeyChipLabel(trip: SavedTrip) {
  if (trip.name.toLowerCase() === `${trip.origin_label} to ${trip.destination_label}`.toLowerCase()) {
    return `${trip.origin_label} → ${trip.destination_label}`;
  }
  return trip.name;
}
