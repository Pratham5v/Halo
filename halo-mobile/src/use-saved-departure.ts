import { trackEvent } from './analytics';
import { router } from 'expo-router';
import { useRef } from 'react';

import { ApiError, type SavedTrip } from './api';
import { eligibleCircles, estimateArrival, journeyCircle } from './saved-journeys';
import { useAction, useSession } from './session';

export function useSavedDeparture(fromSheet = false) {
  const { api, data, refresh } = useSession();
  const action = useAction();
  const retry = useRef<{ key: string; eta: string } | null>(null);
  const navigate = fromSheet ? router.replace : router.push;
  const active = data?.journeys.find(journey => journey.sender_id === data.me.id &&
    (journey.status === 'active' || journey.status === 'overdue'));

  function plan(trip?: SavedTrip, sharing = false) {
    navigate({ pathname: '/plan-journey', params: {
      ...(trip ? { tripId: trip.id, fromChip: '1' } : {}), ...(sharing ? { sharing: 'open' } : {}),
    } });
  }

  function start(trip: SavedTrip, displayedEta?: number) {
    if (!api || !data) return;
    if (active) {
      navigate({ pathname: '/journey/[id]', params: { id: active.id } });
      return;
    }
    const circle = journeyCircle(eligibleCircles(data.circles, data.me.id), trip.default_circle_id);
    if (!circle || trip.origin_current || (trip.origin_place && trip.destination_place)) {
      plan(trip);
      return;
    }
    void action.run(async () => {
      const key = JSON.stringify([trip.id, circle.id, trip.default_mode, trip.default_grace_minutes]);
      const eta = displayedEta && displayedEta > Date.now() ? displayedEta : estimateArrival(trip.estimated_minutes);
      if (retry.current?.key !== key) retry.current = { key, eta: new Date(eta).toISOString() };
      let id: string;
      try {
        const journey = await api.start({
          work_shift_id: data.shift?.id,
          saved_trip_id: trip.id, circle_id: circle.id, expected_arrival_at: retry.current.eta,
          is_checkin: false, note: '', grace_minutes: trip.default_grace_minutes ?? 10,
          travel_mode: trip.default_mode ?? 'cab', vehicle_plate: '', sharing_mode: 'updates_only',
        });
        id = journey.id;
        trackEvent('journey_started', {
          mode: trip.default_mode ?? 'cab',
          has_extras: false,
          filtered_members: false,
          sharing_mode: 'updates_only',
          is_saved_trip: true,
          is_from_quick_chip: true,
          has_vehicle_plate: false,
          grace_minutes: trip.default_grace_minutes ?? 10,
        });
      } catch (error) {
        if (!(error instanceof ApiError) || !error.status || error.status >= 500) throw error;
        retry.current = null;
        if (error.status !== 409) throw error;
        const open = (await api.journeys()).find(journey => journey.sender_id === data.me.id &&
          (journey.status === 'active' || journey.status === 'overdue'));
        if (!open) throw error;
        id = open.id;
      }
      retry.current = null;
      void refresh();
      navigate({ pathname: '/journey/[id]', params: { id } });
    });
  }

  return { active, start, plan, action };
}
