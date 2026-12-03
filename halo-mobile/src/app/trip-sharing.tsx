import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { SessionNotice } from '../components/SessionNotice';
import { AvatarStack, Button, color, Copy, Dock, Icon, Page, Quiet, Strong, Title } from '../components/ui';
import { useSession } from '../session';

export default function TripSharing() {
  const { circleId } = useLocalSearchParams<{ circleId: string }>();
  const { data } = useSession();
  const circle = data?.circles.find(item => item.id === circleId);
  const names = circle?.members.filter(member => member.user_id !== data?.me.id)
    .map(member => member.name || 'Circle member') ?? [];
  const back = () => router.canGoBack() ? router.back() : router.replace('/');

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
  people: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 5 },
  copy: { flex: 1, minWidth: 0, gap: 4 },
  options: { gap: 12, marginTop: 9 },
  option: { borderColor: color.line, borderWidth: 1, borderRadius: 14, padding: 16, flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  selected: { backgroundColor: color.lilac, borderColor: '#C8B2EF' },
  unavailable: { color: color.muted },
});
