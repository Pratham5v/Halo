import { StyleSheet, View } from 'react-native';

import type { NearbyTravelPlace } from '../api';
import { Icon, Quiet, color } from './ui';

import { s } from '../layout';
export const hasNearbyRealMaps = false;

export function NearbyHelpRealMap(_props: {
  center: [number, number] | null;
  places: NearbyTravelPlace[];
  selectedPlaceId?: string;
  onSelect: (id: string) => void;
}) {
  return (
    <View style={styles.fallback}>
      <Icon name="locate-outline" size={22} tint={color.violet} />
      <Quiet>Map preview is available in the mobile app.</Quiet>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: {
    height: s(140),
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#F4EFFA',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(6),
  },
});
