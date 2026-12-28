import { memo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { Icon, Strong, color } from './ui';
import {
  DELHI_METRO_LINES,
  type MetroLineId,
  type MetroRoutePlan,
} from '../metro-packs/delhi';

import { s, sf } from '../layout';
// Normalized schematic coordinates (0..420 x 0..380) inspired by real Delhi geography
const NODE_POS: Record<string, [number, number]> = {
  // Yellow Line (North -> South)
  'samaypur-badli': [182, 26],
  'kashmere-gate': [182, 74],
  'chandni-chowk': [182, 102],
  'new-delhi': [182, 130],
  'rajiv-chowk': [182, 162],
  'central-secretariat': [182, 198],
  ina: [182, 230],
  aiims: [182, 254],
  'green-park': [182, 276],
  'hauz-khas': [182, 300],
  saket: [182, 326],
  'qutab-minar': [160, 348],
  'mg-road': [124, 358],
  'millennium-city-centre': [82, 358],

  // Blue Line (West -> East)
  'dwarka-sec-21': [28, 224],
  'janakpuri-west': [62, 192],
  'rajouri-garden': [92, 162],
  'kirti-nagar': [122, 162],
  'karol-bagh': [152, 162],
  'mandi-house': [232, 162],
  'yamuna-bank': [274, 162],
  'noida-sec-18': [316, 200],
  'botanical-garden': [346, 232],
  'noida-electronic-city': [384, 194],

  // Violet Line (Kashmere Gate -> SE)
  'lal-quila': [224, 104],
  'lajpat-nagar': [232, 240],
  'kalkaji-mandir': [262, 300],
  'nehru-enclave': [296, 316],
  govindpuri: [324, 336],
  badarpur: [358, 356],

  // Magenta Line (Janakpuri West -> Botanical Garden)
  'terminal-1-igi': [86, 258],
  munirka: [130, 294],
  'okhla-bird-sanctuary': [318, 278],
};

const LINE_PATHS: Record<MetroLineId, readonly string[]> = {
  yellow: [
    'samaypur-badli', 'kashmere-gate', 'chandni-chowk', 'new-delhi',
    'rajiv-chowk', 'central-secretariat', 'ina', 'aiims', 'green-park',
    'hauz-khas', 'saket', 'qutab-minar', 'mg-road', 'millennium-city-centre',
  ],
  blue: [
    'dwarka-sec-21', 'janakpuri-west', 'rajouri-garden', 'kirti-nagar',
    'karol-bagh', 'rajiv-chowk', 'mandi-house', 'yamuna-bank',
    'noida-sec-18', 'botanical-garden', 'noida-electronic-city',
  ],
  violet: [
    'kashmere-gate', 'lal-quila', 'mandi-house', 'central-secretariat',
    'lajpat-nagar', 'kalkaji-mandir', 'nehru-enclave', 'govindpuri', 'badarpur',
  ],
  magenta: [
    'janakpuri-west', 'terminal-1-igi', 'munirka', 'hauz-khas',
    'kalkaji-mandir', 'okhla-bird-sanctuary', 'botanical-garden',
  ],
};

const INTERCHANGE_IDS = new Set([
  'kashmere-gate',
  'rajiv-chowk',
  'central-secretariat',
  'mandi-house',
  'hauz-khas',
  'janakpuri-west',
  'kalkaji-mandir',
  'botanical-garden',
]);

const SHORT_LABELS: Record<string, string> = {
  'samaypur-badli': 'Badli',
  'kashmere-gate': 'Kashmere Gate',
  'rajiv-chowk': 'Rajiv Chowk',
  'central-secretariat': 'Central Sect.',
  'hauz-khas': 'Hauz Khas',
  'millennium-city-centre': 'Gurugram',
  'dwarka-sec-21': 'Dwarka 21',
  'janakpuri-west': 'Janakpuri W.',
  'mandi-house': 'Mandi House',
  'noida-sec-18': 'Noida 18',
  'botanical-garden': 'Botanical Gdn',
  'noida-electronic-city': 'Noida E. City',
  'kalkaji-mandir': 'Kalkaji',
  'terminal-1-igi': 'IGI T1',
  badarpur: 'Badarpur',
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

const MetroSchematicSvg = memo(function MetroSchematicSvg({
  route,
  currentStationId,
  width,
  height,
  showAllLabels = false,
}: {
  route: MetroRoutePlan | null;
  currentStationId?: string;
  width: number;
  height: number;
  showAllLabels?: boolean;
}) {
  const activeStationIds = new Set(route?.stations.map(s => s.id) ?? []);
  const originId = route?.origin.id;
  const destId = route?.destination.id;

  return (
    <Svg width={width} height={height} viewBox="0 0 420 385">
      <Rect width={420} height={385} fill="#FAF4F1" />

      {/* Subtle architectural grid */}
      <G opacity={0.45}>
        {[60, 120, 180, 240, 300, 360].map(x => (
          <Line key={`vx-${x}`} x1={x} y1={0} x2={x} y2={385} stroke="#E9DDD8" strokeWidth={1} />
        ))}
        {[65, 130, 195, 260, 325].map(y => (
          <Line key={`hy-${y}`} x1={0} y1={y} x2={420} y2={y} stroke="#E9DDD8" strokeWidth={1} />
        ))}
      </G>

      {/* Yamuna River soft tint */}
      <Path
        d="M250 -10 C258 70, 246 120, 262 175 C276 228, 286 270, 314 395"
        fill="none"
        stroke="#E1EAF2"
        strokeWidth={14}
        strokeLinecap="round"
      />

      {/* Base network lines (muted when a route is highlighted) */}
      {(Object.keys(LINE_PATHS) as MetroLineId[]).map(lineId => {
        const line = DELHI_METRO_LINES[lineId];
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

      {/* Highlighted active route segments */}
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

      {/* Station dots */}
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
            r={isInterchange ? 5.2 : onRoute ? 4 : 2.8}
            fill={isInterchange ? '#FFFFFF' : '#FFFCFA'}
            stroke={onRoute ? '#2D1B36' : '#857489'}
            strokeWidth={isInterchange ? 2.4 : 1.6}
            opacity={opacity}
          />
        );
      })}

      {/* Clean station labels */}
      {Object.entries(SHORT_LABELS).map(([id, label]) => {
        const pos = NODE_POS[id];
        if (!pos) return null;
        const onRoute = activeStationIds.has(id);
        const isEndpoint = id === originId || id === destId;
        const isCurrent = id === currentStationId;
        if (!showAllLabels && !isEndpoint && !isCurrent && !(onRoute && INTERCHANGE_IDS.has(id))) {
          return null;
        }
        const [cx, cy] = pos;
        const alignRight = cx > 280;
        const tx = alignRight ? cx - 10 : cx + 10;
        const anchor = alignRight ? 'end' : 'start';
        const ty = id === 'samaypur-badli' ? cy + 4 : id === 'millennium-city-centre' ? cy - 12 : cy + 4;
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

export function DelhiMetroMapModal({
  visible,
  onClose,
  route,
  currentStationId,
}: {
  visible: boolean;
  onClose: () => void;
  route: MetroRoutePlan | null;
  currentStationId?: string;
}) {
  const [zoom, setZoom] = useState(1.25);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
    >
      <SafeAreaView edges={['top', 'bottom']} style={styles.modalPage}>
        <View style={styles.modalHeader}>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            style={styles.iconBtn}
          >
            <Icon name="chevron-back" size={20} tint={color.ink} />
          </Pressable>
          <View style={{ alignItems: 'center' }}>
            <Strong style={{ fontSize: 15 }}>Delhi Metro network</Strong>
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
            <MetroSchematicSvg
              route={route}
              currentStationId={currentStationId}
              width={420 * zoom}
              height={385 * zoom}
              showAllLabels
            />
          </ScrollView>
        </ScrollView>

        <View style={styles.modalFooter}>
          <View style={styles.legendBar}>
            {(Object.keys(DELHI_METRO_LINES) as MetroLineId[]).map(lineId => (
              <View key={lineId} style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: DELHI_METRO_LINES[lineId].color }]} />
                <Text maxFontSizeMultiplier={1.2} style={styles.legendText}>{DELHI_METRO_LINES[lineId].shortName}</Text>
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
  mapCard: {
    borderRadius: s(22),
    borderWidth: 1,
    borderColor: '#E5D8E5',
    backgroundColor: '#FAF4F1',
    overflow: 'hidden',
  },
  mapViewport: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: s(6),
  },
  expandPill: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    backgroundColor: 'rgba(255,252,250,0.94)',
    borderWidth: 1,
    borderColor: '#E4D8E7',
    paddingHorizontal: s(10),
    paddingVertical: s(6),
    borderRadius: 999,
  },
  expandText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
    color: color.ink,
  },
  legendRow: {
    position: 'absolute',
    bottom: 8,
    left: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(8),
    backgroundColor: 'rgba(255,252,250,0.92)',
    borderRadius: 999,
    paddingHorizontal: s(10),
    paddingVertical: s(4),
    borderWidth: 1,
    borderColor: '#EAE0EA',
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: s(4) },
  legendDot: { width: s(7), height: s(7), borderRadius: s(3.5) },
  legendText: { fontFamily: 'DMSans_700Bold', fontSize: sf(10.5), color: color.muted },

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
  legendBar: { flexDirection: 'row', flexWrap: 'wrap', gap: s(8), flex: 1 },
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
