import { memo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { Icon, Strong, color } from './ui';
import {
  DUBAI_METRO_LINES,
  type DubaiLineId,
  type DubaiRoutePlan,
} from '../metro-packs/dubai';

import { s, sf } from '../layout';
// Schematic coordinates (0..420 x 0..385) following Dubai's coastal NE->SW corridor
const NODE_POS: Record<string, [number, number]> = {
  // Red Line (NE -> SW along Sheikh Zayed Rd)
  centrepoint: [368, 54],
  'airport-t3': [332, 78],
  'airport-t1': [302, 98],
  'deira-city-centre': [274, 118],
  union: [232, 136],
  burjuman: [204, 168],
  'world-trade-centre': [182, 198],
  difc: [164, 218],
  'burj-khalifa': [144, 240],
  'business-bay': [124, 260],
  'mall-of-emirates': [98, 286],
  'internet-city': [76, 308],
  'sobha-realty': [54, 330],
  dmcc: [38, 346],
  'expo-2020': [22, 368],

  // Green Line (Etisalat -> Union -> BurJuman -> Creek)
  etisalat: [322, 146],
  'al-qiyadah': [278, 142],
  'baniyas-square': [218, 152],
  'oud-metha': [228, 204],
  'healthcare-city': [256, 224],
  creek: [294, 242],
};

const LINE_PATHS: Record<DubaiLineId, readonly string[]> = {
  red: [
    'centrepoint', 'airport-t3', 'airport-t1', 'deira-city-centre',
    'union', 'burjuman', 'world-trade-centre', 'difc', 'burj-khalifa',
    'business-bay', 'mall-of-emirates', 'internet-city', 'sobha-realty',
    'dmcc', 'expo-2020',
  ],
  green: [
    'etisalat', 'al-qiyadah', 'union', 'baniyas-square',
    'burjuman', 'oud-metha', 'healthcare-city', 'creek',
  ],
};

const INTERCHANGE_IDS = new Set(['union', 'burjuman']);

const SHORT_LABELS: Record<string, string> = {
  centrepoint: 'Centrepoint',
  'airport-t3': 'Airport T3',
  'airport-t1': 'Airport T1',
  union: 'Union',
  burjuman: 'BurJuman',
  'burj-khalifa': 'Dubai Mall',
  'mall-of-emirates': 'Mall of Emirates',
  'sobha-realty': 'Dubai Marina',
  dmcc: 'DMCC',
  'expo-2020': 'Expo 2020',
  etisalat: 'Etisalat',
  'healthcare-city': 'Healthcare City',
  creek: 'Creek',
};

function pointsToPath(ids: readonly string[]): string {
  return ids
    .map((id, idx) => {
      const pos = NODE_POS[id];
      if (!pos) return '';
      return `${idx === 0 ? 'M' : 'L'}${pos[0]} ${pos[1]}`;
    })
    .filter(Boolean)
    .join(' ');
}

const DubaiSchematicSvg = memo(function DubaiSchematicSvg({
  route,
  currentStationId,
  width,
  height,
}: {
  route: DubaiRoutePlan | null;
  currentStationId?: string;
  width: number;
  height: number;
}) {
  const activeStationIds = new Set(route?.stations.map(s => s.id) ?? []);
  const originId = route?.origin.id;
  const destId = route?.destination.id;

  return (
    <Svg width={width} height={height} viewBox="0 0 420 385">
      <Rect width={420} height={385} fill="#FAF4F1" />

      <G opacity={0.45}>
        {[60, 120, 180, 240, 300, 360].map(x => (
          <Line key={`vx-${x}`} x1={x} y1={0} x2={x} y2={385} stroke="#E9DDD8" strokeWidth={1} />
        ))}
        {[65, 130, 195, 260, 325].map(y => (
          <Line key={`hy-${y}`} x1={0} y1={y} x2={420} y2={y} stroke="#E9DDD8" strokeWidth={1} />
        ))}
      </G>

      {/* Soft Persian Gulf / Dubai Creek water tint */}
      <Path
        d="M-10 210 C80 120, 160 65, 240 20 C260 8, 285 -4, 300 -12 L-10 -12 Z"
        fill="#E1EAF2"
        opacity={0.75}
      />
      <Path
        d="M210 132 C226 160, 248 190, 284 226 C306 248, 318 265, 322 288"
        fill="none"
        stroke="#D8E5F0"
        strokeWidth={12}
        strokeLinecap="round"
      />

      {/* Base lines */}
      {(Object.keys(LINE_PATHS) as DubaiLineId[]).map(lineId => {
        const line = DUBAI_METRO_LINES[lineId];
        return (
          <Path
            key={`base-${lineId}`}
            d={pointsToPath(LINE_PATHS[lineId])}
            fill="none"
            stroke={line.color}
            strokeWidth={route ? 3.5 : 5}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={route ? 0.2 : 0.85}
          />
        );
      })}

      {/* Highlighted active route */}
      {route?.segments.map((seg, idx) => {
        const d = pointsToPath(seg.stations.map(s => s.id));
        return (
          <G key={`seg-${seg.lineId}-${idx}`}>
            <Path
              d={d}
              fill="none"
              stroke="#FFFFFF"
              strokeWidth={11}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Path
              d={d}
              fill="none"
              stroke={seg.line.color}
              strokeWidth={6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </G>
        );
      })}

      {/* Stations */}
      {Object.entries(NODE_POS).map(([id, [cx, cy]]) => {
        const onRoute = activeStationIds.has(id);
        const isInterchange = INTERCHANGE_IDS.has(id);
        const isEndpoint = id === originId || id === destId;
        const isCurrent = id === currentStationId;
        const opacity = route && !onRoute ? 0.35 : 1;

        if (isCurrent) {
          return (
            <G key={`n-${id}`}>
              <Circle cx={cx} cy={cy} r={14} fill={color.violet} opacity={0.18} />
              <Circle cx={cx} cy={cy} r={7.5} fill={color.violet} stroke="#FFFFFF" strokeWidth={2.5} />
            </G>
          );
        }

        if (isEndpoint) {
          return (
            <G key={`n-${id}`}>
              <Circle cx={cx} cy={cy} r={9} fill="#FFFFFF" stroke={id === originId ? color.ink : color.violet} strokeWidth={3} />
              <Circle cx={cx} cy={cy} r={3.5} fill={id === originId ? color.ink : color.violet} />
            </G>
          );
        }

        return (
          <Circle
            key={`n-${id}`}
            cx={cx}
            cy={cy}
            r={isInterchange ? 5.4 : onRoute ? 4 : 2.8}
            fill={isInterchange ? '#FFFFFF' : '#FFFCFA'}
            stroke={onRoute ? '#2D1B36' : '#857489'}
            strokeWidth={isInterchange ? 2.4 : 1.6}
            opacity={opacity}
          />
        );
      })}

      {/* Labels */}
      {Object.entries(SHORT_LABELS).map(([id, label]) => {
        const pos = NODE_POS[id];
        if (!pos) return null;
        const [cx, cy] = pos;
        const isEndpoint = id === originId || id === destId;
        const isCurrent = id === currentStationId;
        const alignRight = cx > 255 || id === 'union' || id === 'burjuman';
        const tx = id === 'expo-2020' ? cx + 10 : alignRight ? cx - 10 : cx + 10;
        const anchor = id === 'expo-2020' ? 'start' : alignRight ? 'end' : 'start';
        const ty = id === 'centrepoint' ? cy - 10 : id === 'union' ? cy - 10 : cy + 4;
        return (
          <G key={`lbl-${id}`}>
            <SvgText
              x={tx}
              y={ty}
              textAnchor={anchor}
              fontSize={isEndpoint || isCurrent ? 11.5 : 10}
              fontWeight={isEndpoint || isCurrent ? 'bold' : 'normal'}
              fill="#FAF4F1"
              stroke="#FAF4F1"
              strokeWidth={3.5}
            >
              {label}
            </SvgText>
            <SvgText
              x={tx}
              y={ty}
              textAnchor={anchor}
              fontSize={isEndpoint || isCurrent ? 11.5 : 10}
              fontWeight={isEndpoint || isCurrent ? 'bold' : 'normal'}
              fill={isEndpoint || isCurrent ? '#2A1330' : '#5F4F66'}
            >
              {label}
            </SvgText>
          </G>
        );
      })}
    </Svg>
  );
});

export function DubaiMetroMapModal({
  visible,
  onClose,
  route,
  currentStationId,
}: {
  visible: boolean;
  onClose: () => void;
  route: DubaiRoutePlan | null;
  currentStationId?: string;
}) {
  const [zoom, setZoom] = useState(1.25);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView edges={['top', 'bottom']} style={styles.modalPage}>
        <View style={styles.modalHeader}>
          <Pressable onPress={onClose} accessibilityRole="button" style={styles.iconBtn}>
            <Icon name="chevron-back" size={20} tint={color.ink} />
          </Pressable>
          <View style={{ alignItems: 'center' }}>
            <Strong style={{ fontSize: 15 }}>Dubai Metro network</Strong>
            <Text maxFontSizeMultiplier={1.2} style={styles.modalSub}>Offline schematic map</Text>
          </View>
          <View style={styles.iconSpacer} />
        </View>

        <ScrollView
          style={styles.modalScroll}
          contentContainerStyle={styles.modalScrollInner}
          horizontal
          showsHorizontalScrollIndicator={false}
        >
          <ScrollView showsVerticalScrollIndicator={false}>
            <DubaiSchematicSvg
              route={route}
              currentStationId={currentStationId}
              width={420 * zoom}
              height={385 * zoom}
            />
          </ScrollView>
        </ScrollView>

        <View style={styles.modalFooter}>
          <View style={styles.legendBar}>
            {(Object.keys(DUBAI_METRO_LINES) as DubaiLineId[]).map(lineId => (
              <View key={lineId} style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: DUBAI_METRO_LINES[lineId].color }]} />
                <Text maxFontSizeMultiplier={1.2} style={styles.legendText}>{DUBAI_METRO_LINES[lineId].name}</Text>
              </View>
            ))}
          </View>
          <View style={styles.zoomControls}>
            <Pressable
              onPress={() => setZoom(z => Math.max(0.95, Number((z - 0.25).toFixed(2))))}
              accessibilityLabel="Zoom out"
              style={styles.zoomBtn}
            >
              <Text maxFontSizeMultiplier={1.2} style={styles.zoomGlyph}>−</Text>
            </Pressable>
            <Pressable
              onPress={() => setZoom(1.25)}
              accessibilityLabel="Reset zoom"
              style={styles.fitBtn}
            >
              <Text maxFontSizeMultiplier={1.2} style={styles.fitText}>Fit</Text>
            </Pressable>
            <Pressable
              onPress={() => setZoom(z => Math.min(2.25, Number((z + 0.25).toFixed(2))))}
              accessibilityLabel="Zoom in"
              style={styles.zoomBtn}
            >
              <Text maxFontSizeMultiplier={1.2} style={styles.zoomGlyph}>+</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: s(5) },
  legendDot: { width: s(8), height: s(8), borderRadius: s(4) },
  legendText: { fontFamily: 'DMSans_700Bold', fontSize: sf(11), color: color.muted },
  modalPage: { flex: 1, backgroundColor: '#FAF4F1' },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(18),
    paddingVertical: s(10),
    borderBottomWidth: 1,
    borderColor: '#E7DCE8',
    backgroundColor: color.paper,
  },
  iconBtn: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSpacer: { width: s(38) },
  modalSub: { fontFamily: 'DMSans_400Regular', fontSize: sf(11.5), color: color.muted },
  modalScroll: { flex: 1 },
  modalScrollInner: { alignItems: 'center', justifyContent: 'center', padding: s(12) },
  modalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(10),
    paddingHorizontal: s(18),
    paddingVertical: s(12),
    borderTopWidth: 1,
    borderColor: '#E7DCE8',
    backgroundColor: color.paper,
  },
  legendBar: { flexDirection: 'row', flexWrap: 'wrap', gap: s(10), flex: 1 },
  zoomControls: { flexDirection: 'row', alignItems: 'center', gap: s(6) },
  zoomBtn: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomGlyph: { fontFamily: 'DMSans_700Bold', fontSize: sf(18), color: color.ink },
  fitBtn: {
    height: s(36),
    paddingHorizontal: s(12),
    borderRadius: s(18),
    backgroundColor: color.lilac,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fitText: { fontFamily: 'DMSans_700Bold', fontSize: sf(12), color: color.violet },
});
