import { Linking, Pressable, StyleSheet, View } from 'react-native';

import type { SOSLocation } from '../api';
import { formatTime, useAction } from '../session';
import { color, Icon, Notice, Quiet, Strong } from './ui';

export function SOSLocationDetails({ location }: { location: SOSLocation }) {
  const action = useAction();
  const { latitude, longitude, accuracy, captured_at } = location;
  const captured = new Date(captured_at);
  const date = captured.toDateString() === new Date().toDateString()
    ? '' : `${captured.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, `;
  const maps = () => void action.run(() => Linking.openURL(
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latitude},${longitude}`)}`,
  ));

  return <View style={styles.card}>
    <View style={styles.row}>
      <View style={styles.icon}><Icon name="locate-outline" size={21} tint={color.red} /></View>
      <View style={styles.detail}>
        <Strong>Last known location</Strong>
        <Quiet>Captured {date}{formatTime(captured_at)}{accuracy != null ? ` · ±${Math.ceil(accuracy)} m` : ''}</Quiet>
      </View>
    </View>
    <Pressable accessibilityRole="link" onPress={maps} style={styles.link}>
      <Strong style={styles.linkText}>Open in Maps</Strong><Icon name="arrow-forward" size={16} tint={color.violet} />
    </Pressable>
    <Notice text={action.error} />
  </View>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFDFC', borderRadius: 17, borderWidth: 1, borderColor: color.line, padding: 12, gap: 5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  detail: { flex: 1, minWidth: 0 },
  icon: { width: 42, height: 42, borderRadius: 21, backgroundColor: color.rose, alignItems: 'center', justifyContent: 'center' },
  link: { alignSelf: 'flex-start', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  linkText: { color: color.violet, fontSize: 14 },
});
