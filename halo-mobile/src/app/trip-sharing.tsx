import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { SessionNotice } from '../components/SessionNotice';
import { AvatarStack, Button, color, Copy, Dock, Icon, Page, Quiet, Strong, Title } from '../components/ui';
import { useSession } from '../session';

import { s } from '../layout';
export default function TripSharing() {
  const { circleId, journeyId } = useLocalSearchParams<{ circleId: string; journeyId?: string }>();
  const { data } = useSession();
  const journey = data?.journeys.find(item => item.id === journeyId && item.sender_id === data.me.id);
  const savedTrip = data?.trips.find(item => item.id === journey?.saved_trip_id);
  const circle = data?.circles.find(item => item.id === (journey?.circle_id ?? circleId));
  const names = circle?.members.filter(member => member.user_id !== data?.me.id)
    .map(member => member.name || 'Circle member') ?? [];
  const back = () => router.canGoBack() ? router.back() : router.replace('/');

  if (journeyId) return (
    <Page onBack={back} onSos={() => router.push('/sos')} footer={<Dock><Button label="Done" onPress={back} /></Dock>}>
      <Title compact>Trip sharing</Title>
      {!data ? <SessionNotice /> : journey ? <>
        <View style={styles.people}>
          <Icon name="people-outline" tint={color.violet} />
          <View style={styles.copy}>
            <Strong>{journey.circle_name}</Strong>
            <Quiet>Circle selected for this journey</Quiet>
          </View>
        </View>
        <View style={[styles.option, styles.selected]}>
          <Icon name="lock-closed-outline" tint={color.violet} />
          <View style={styles.copy}>
            <Strong>{journey.location_active ? 'Live sharing on' : journey.sharing_mode === 'demo_route' && journey.status === 'active' ? 'Trip updates and demo route' : 'Trip updates only'}</Strong>
            <Quiet>{journey.location_active ? 'Only selected contacts see your location.' : 'Live location is off.'}</Quiet>
          </View>
        </View>
        {!journey.is_checkin && journey.status === 'active' && <Button label="Manage live sharing" onPress={() => router.push({ pathname: '/journey/[id]', params: { id: journey.id } })} />}
        <Copy>{savedTrip ? 'You can change the default Circle for future trips.' : 'Choose a different Circle when planning your next journey.'}</Copy>
        {savedTrip ? <Button label="Edit saved journey" variant="secondary" icon="pencil-outline"
          onPress={() => router.push({ pathname: '/save-journey', params: { tripId: savedTrip.id } })} /> : null}
      </> : <Copy>This journey has ended or is no longer available.</Copy>}
    </Page>
  );

  return (
    <Page onBack={back} onSos={() => router.push('/sos')} footer={<Dock><Button label="Done" onPress={back} /></Dock>}>
      <Title>Trip sharing</Title>
      {!data ? <SessionNotice /> : circle && names.length ? (
        <View style={styles.people}>
          <AvatarStack names={names} />
          <View style={styles.copy}>
            <Strong>{names.join(', ')}</Strong>
            <Quiet>{circle.name} · Departure, ETA and arrival updates</Quiet>
          </View>
        </View>
      ) : <Copy>Choose a circle with other members on Daybook to share a trip.</Copy>}
      <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel="Trip sharing options">
        <View accessible accessibilityRole="radio" aria-checked={true}
          accessibilityLabel="Trip updates only. Your exact location stays private, including if you miss your check-in."
          style={[styles.option, styles.selected]}>
          <Icon name="radio-button-on" size={24} tint={color.violet} />
          <View style={styles.copy}>
            <Strong>Trip updates only</Strong>
            <Quiet>Your exact location stays private, including if you miss your check-in.</Quiet>
          </View>
        </View>
        <View accessible accessibilityRole="radio" aria-checked={false} aria-disabled={true}
          accessibilityLabel="Share an illustrated demo route from Plan journey."
          style={styles.option}>
          <Icon name="radio-button-off" size={24} tint={color.muted} />
          <View style={styles.copy}>
            <Strong style={styles.unavailable}>Share a demo route</Strong>
            <Quiet>Choose this on Plan journey to share an illustration while the trip is active.</Quiet>
          </View>
        </View>
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  people: { flexDirection: 'row', alignItems: 'center', gap: s(12), marginVertical: s(5) },
  copy: { flex: 1, minWidth: 0, gap: s(4) },
  options: { gap: s(12), marginTop: s(9) },
  option: { borderColor: color.line, borderWidth: 1, borderRadius: s(14), padding: s(16), flexDirection: 'row', alignItems: 'flex-start', gap: s(11) },
  selected: { backgroundColor: color.lilac, borderColor: '#C8B2EF' },
  unavailable: { color: color.muted },
});
