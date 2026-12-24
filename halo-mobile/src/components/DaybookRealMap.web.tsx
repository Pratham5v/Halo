import type { ReactNode } from 'react';

import type { SavedTrip } from '../api';
import { RouteArt } from './RouteArt';

export function DaybookRealMap({
  trip,
  profileName,
  variant,
  children,
  controls,
  heightLimit,
}: {
  trip?: SavedTrip;
  profileName?: string;
  variant: number;
  children: ReactNode;
  controls: ReactNode;
  heightLimit?: number;
}) {
  return (
    <RouteArt
      origin={trip?.origin_label ?? ''}
      destination={trip?.destination_label ?? ''}
      profileName={profileName}
      variant={variant}
      controls={controls}
      heightLimit={heightLimit}
    >
      {children}
    </RouteArt>
  );
}
