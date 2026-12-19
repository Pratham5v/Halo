import { type ReactNode } from 'react';

import type { Coordinate } from '../directions';
import type { TravelPalette } from '../travel-mode';

export const hasTravelRealMaps = false;

export type TravelMapMarker = {
  id: string;
  coordinate: Coordinate;
  selected?: boolean;
  kind?: 'fuel' | 'food' | 'rest' | 'medical' | 'stop';
};

export function TravelMapCanvas({ fallback }: {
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
  return <>{fallback}</>;
}
