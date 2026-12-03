export const modes = [
  { id: 'walk', name: 'Walk' }, { id: 'transit', name: 'Transit' },
  { id: 'cab', name: 'Cab' }, { id: 'drive', name: 'Drive' },
] as const;

export type TravelMode = (typeof modes)[number]['id'];
