import { useMemo, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import type { Coordinate } from '../directions';
import { TRAVEL_PALETTES } from '../travel-mode';
import { TravelMapCanvas, type TravelMapMarker } from './TravelRealMap';
import { color, Icon } from './ui';

import { s as scale } from '../layout';
const mapPalette = {
  ...TRAVEL_PALETTES.violet,
  accent: '#176C61',
  mist: '#DDF0E9',
  mistInk: '#205D52',
};
const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim();

function project([lng, lat]: Coordinate): Coordinate {
  const safeLat = Math.max(-85, Math.min(85, lat)) * Math.PI / 180;
  return [(lng + 180) / 360, (1 - Math.log(Math.tan(safeLat) + 1 / Math.cos(safeLat)) / Math.PI) / 2];
}

function StaticMap({ center, markers, onSelect, showUser }: {
  center: Coordinate; markers: TravelMapMarker[]; onSelect: (id: string) => void; showUser: boolean;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [failed, setFailed] = useState(false);
  const map = useMemo(() => {
    if (!size.width || !size.height) return null;
    const origin = project(center);
    const points = markers.map(m => project(m.coordinate));
    const dx = Math.max(0.000001, ...points.map(p => Math.abs(p[0] - origin[0])));
    const dy = Math.max(0.000001, ...points.map(p => Math.abs(p[1] - origin[1])));
    const scale = Math.min(Math.max(60, size.width - 72) / (2 * dx), Math.max(60, size.height - 80) / (2 * dy));
    const zoom = Math.max(10, Math.min(17, Math.log2(scale / 512)));
    const world = 512 * Math.pow(2, zoom);
    return {
      zoom,
      positions: points.map(p => ({
        x: size.width / 2 + (p[0] - origin[0]) * world,
        y: size.height / 2 + (p[1] - origin[1]) * world,
      })),
    };
  }, [center, markers, size]);
  const url = map && token?.startsWith('pk.')
    ? 'https://api.mapbox.com/styles/v1/mapbox/light-v11/static/' + center[0] + ',' + center[1] + ',' + map.zoom.toFixed(2)
      + '/'+ size.width + 'x' + size.height + '@2x?access_token=' + encodeURIComponent(token)
    : null;
  return (
    <View style={s.fallback} onLayout={e => {
      const { width, height } = e.nativeEvent.layout;
      if (width > 0 && height > 0) setSize({ width: Math.round(width), height: Math.round(height) });
    }}>
      {url && !failed ? (
        <>
          <Image source={{ uri: url }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setFailed(true)} />
          {map?.positions.map((p, index) => {
            const marker = markers[index];
            const tint = marker.tint || mapPalette.accent;
            return <Pressable key={marker.id} accessibilityRole="button" accessibilityLabel={'Select helper ' + (index + 1)}
              onPress={() => onSelect(marker.id)} style={[s.pin, {
                left: p.x - 16, top: p.y - 16, borderColor: tint,
                backgroundColor: marker.selected ? tint : '#FFFCFA',
              }]}>
              <Icon name={marker.icon || 'locate-outline'} size={15} tint={marker.selected ? color.white : tint} />
            </Pressable>;
          })}
          {showUser ? <View pointerEvents="none" style={[s.user, { left: size.width / 2 - 9, top: size.height / 2 - 9 }]} /> : null}
        </>
      ) : <Text maxFontSizeMultiplier={1.12} style={s.unavailable}>Map unavailable. Check your connection and map settings.</Text>}
    </View>
  );
}

export function HelpingHandsMap({ center, markers, onSelect, showUser }: {
  center: Coordinate; markers: TravelMapMarker[]; onSelect: (id: string) => void; showUser: boolean;
}) {
  const fallback = <StaticMap center={center} markers={markers} onSelect={onSelect} showUser={showUser} />;
  return (
    <TravelMapCanvas palette={mapPalette} height="100%" userLocation={showUser ? center : null} markers={markers}
      onMarkerPress={onSelect} interactive bottomPadding={40} fallback={fallback} />
  );
}

const s = StyleSheet.create({
  fallback: { flex: 1, backgroundColor: '#E9EFEA', overflow: 'hidden', justifyContent: 'center', alignItems: 'center' },
  unavailable: { color: color.muted, fontFamily: 'DMSans_400Regular', padding: scale(20), textAlign: 'center' },
  pin: { position: 'absolute', width: scale(32), height: scale(32), borderRadius: scale(16), borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  user: { position: 'absolute', width: scale(18), height: scale(18), borderRadius: scale(9), borderWidth: 3, borderColor: '#FFFFFF', backgroundColor: '#176C61' },
});
