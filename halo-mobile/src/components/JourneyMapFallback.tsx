import { StyleSheet, Text, View } from 'react-native';
import type { Journey } from '../api';
import { color, Icon, Quiet } from './ui';

import { s, sf } from '../layout';
export function JourneyMapFallback({ trip, height, message }: { trip: Journey; height: number; message: string }) {
  return <View style={[styles.panel, { height }]}>
    <Icon name="route-outline" tint={color.violet} size={25} />
    <Text maxFontSizeMultiplier={1.2} numberOfLines={2} style={styles.destination}>{trip.saved_trip?.destination_label ?? 'Journey in progress'}</Text>
    <Quiet style={styles.note}>{message}</Quiet>
  </View>;
}

const styles = StyleSheet.create({
  panel: { backgroundColor: '#F0EBF7', justifyContent: 'center', alignItems: 'center', paddingHorizontal: s(48), paddingBottom: s(28), gap: s(6) },
  destination: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(24), textAlign: 'center', color: color.ink },
  note: { textAlign: 'center', fontSize: sf(13) },
});
