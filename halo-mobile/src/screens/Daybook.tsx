import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RouteArt } from '../components/RouteArt';
import { SessionNotice } from '../components/SessionNotice';
import { AvatarStack, Button, color, Copy, Disclosure, Dock, Icon, Page, Quiet, Row, Status, Strong, Title } from '../components/ui';
import { formatTime, useSession } from '../session';
import { SavedJourneyRow } from './SavedJourneys';

export default function Daybook() {
  const { account } = useSession();
  return <DaybookContent key={account ?? 'local'} />;
}

function DaybookContent() {
  const { data, isDemo, refresh, refreshing } = useSession();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(interval);
  }, []);

  const trip = data?.trips.find(item => item.is_pinned) ?? data?.trips[0];
  const otherTrips = data?.trips.filter(item => item.id !== trip?.id).slice(0, 2) ?? [];
  const eligibleCircles = data?.circles.filter(item => item.members.length > 1) ?? [];
  const circle = trip?.default_circle_id ? eligibleCircles.find(item => item.id === trip.default_circle_id) : eligibleCircles[0];
  const names = circle?.members.filter(member => member.user_id !== data?.me.id).map(member => member.name || 'Circle member') ?? [];
  const own = data?.journeys.filter(journey => journey.sender_id === data.me.id) ?? [];
  const active = own.find(journey => journey.status === 'active' || journey.status === 'overdue');
  const history = own.filter(journey => journey.status === 'arrived' || journey.status === 'cancelled');
  const goingHome = trip?.destination_label.toLowerCase() === 'home';
  const eta = trip ? new Date(now + trip.estimated_minutes * 60_000).toISOString() : '';
  const origin = trip?.origin_label.toLowerCase() === 'work' ? 'work' : trip?.origin_label;
  const departure = goingHome && origin && origin.length <= 24 && !trip?.origin_current ? `Leaving ${origin}.\n` : '';
  const open = (id: string) => router.push({ pathname: '/journey/[id]', params: { id } });
  const plan = (sharing = false) => {
    if (trip) router.push({ pathname: '/plan-journey', params: { tripId: trip.id, ...(sharing ? { sharing: 'open' } : {}) } });
  };
  const startDock = data && !active ? <Dock aboveTabs>
    {trip ? <Button label="Plan journey" icon="arrow-forward" onPress={() => plan()} />
      : <Button label="Save a journey" icon="add" onPress={() => router.push('/save-journey')} />}
  </Dock> : null;

  return (
    <Page onSos={() => router.push('/sos')} onRefresh={() => void refresh()} refreshing={refreshing} footer={startDock}>
      {!data ? <><Title>Daybook</Title><SessionNotice /></> : (
        <>
          {active ? <>
            <Strong style={styles.eyebrow}>Your journey</Strong>
            <Title>{active.status === 'overdue' ? 'Check-in overdue.' : active.is_checkin ? 'Check-in active.' : 'On your way.'}</Title>
            <Copy>{active.is_checkin ? 'Check in by' : 'Expected by'} {formatTime(active.expected_arrival_at)} · {active.circle_name}</Copy>
            <Status label={active.status === 'overdue' ? 'Your circle has an overdue update' : 'Departure shared'}
              icon={active.status === 'overdue' ? 'warning-outline' : 'checkmark-circle-outline'} urgent={active.status === 'overdue'} />
            <Button label="Open journey" icon="arrow-forward" onPress={() => open(active.id)} />
          </> : <>
            {trip ? <RouteArt origin={trip.origin_label} destination={trip.destination_label}>
              <Strong style={styles.eyebrow}>{goingHome ? 'Heading home' : trip.name}</Strong>
              <Title time={formatTime(eta)}>{`${departure}${goingHome ? 'Home' : 'Arriving'} by `}</Title>
            </RouteArt> : <>
              <Title>Where are you headed?</Title>
              <Copy>Save a regular trip to plan your next departure.</Copy>
            </>}
            {trip && circle && names.length ? (
              <View style={[styles.tripCard, styles.sharing]}>
                <AvatarStack names={names.slice(0, 2)} />
                <View style={styles.sharingCopy}>
                  <Strong>{names.slice(0, 2).join(' and ')}{names.length > 2 ? ` +${names.length - 2}` : ''}</Strong>
                  <Quiet style={styles.sharingDetail}>{circle.name} · Updates only</Quiet>
                </View>
                {isDemo || eligibleCircles.length > 1 ? <Button label="Sharing" variant="link" style={styles.inlineAction} onPress={() => plan(true)} /> : null}
              </View>
            ) : null}
            {trip ? <View style={styles.saved}>
              <View style={styles.savedHeading}>
                <Strong style={styles.savedTitle}>Saved journeys</Strong>
                <Button label="Manage" variant="link" style={styles.inlineAction} onPress={() => router.push('/saved-journeys')} />
              </View>
              <View style={styles.tripCard}>
                {otherTrips.map(item => <SavedJourneyRow key={item.id} trip={item} />)}
                <Row title="Add a journey" leading={<Icon name="add" tint={color.violet} size={18} />} onPress={() => router.push('/save-journey')} />
              </View>
            </View> : null}
            <Button label="Quick check-in" variant="secondary" icon="time-outline" onPress={() => router.push('/quick-checkin')} />
          </>}
          <SessionNotice />
          {history.length ? (
            <Disclosure title="Recent journeys" icon="time-outline">
              {history.slice(0, 4).map(item => (
                <Row key={item.id} title={item.is_checkin ? (item.status === 'arrived' ? 'Checked in safe' : 'Check-in cancelled') : (item.status === 'arrived' ? 'Home safe' : 'Journey cancelled')}
                  detail={item.circle_name} leading={<Icon name={item.status === 'arrived' ? 'checkmark-circle-outline' : 'close-circle-outline'} tint={color.lilacText} />}
                  trailing={<Quiet>{item.closed_at ? formatTime(item.closed_at) : ''}</Quiet>} onPress={() => open(item.id)} />
              ))}
            </Disclosure>
          ) : null}
        </>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  eyebrow: { color: color.lilacText },
  tripCard: { borderRadius: 14, borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', paddingHorizontal: 11 },
  sharing: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  sharingCopy: { flex: 1, minWidth: 0, gap: 1 },
  sharingDetail: { fontSize: 13 },
  inlineAction: { minHeight: 44, paddingHorizontal: 3 },
  saved: { gap: 3 },
  savedHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  savedTitle: { fontSize: 17 },
});
