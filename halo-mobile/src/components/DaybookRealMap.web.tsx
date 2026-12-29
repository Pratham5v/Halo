import type { ReactNode } from 'react';

import type { SavedTrip } from '../api';
import { RouteArt } from './RouteArt';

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
  return (
    <RouteArt
      origin={trip?.origin_label ?? ''}
      destination={trip?.destination_label ?? ''}
      profileName={profileName}
      profileAvatar={profileAvatar}
      variant={variant}
      controls={controls}
      heightLimit={heightLimit}
    >
      {children}
    </RouteArt>
  );
}
