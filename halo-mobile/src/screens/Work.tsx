import { router, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Linking, PanResponder, Platform, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { roads, surroundingRoads } from '../components/RouteArt';
import { Avatar, AvatarStack, Button, color, Icon, Quiet, Strong } from '../components/ui';

import { useWorkMode } from '../work-mode';
import { clock, demoReport, stats } from '../shift-report';
import { arrivals, mayaPhone, profileRoute } from '../work-roster';

import { s, sf } from '../layout';
const streets = [...roads, ...surroundingRoads].join(' ');
const mayaTimeline = [
  ['Check-in missed', '8:20 PM'], ['Expected home', '8:10 PM'],
  ['Location updated', '8:06 PM'], ['Left the office', '7:38 PM'],
];
function openJourney(name = 'Maya') {
  router.push({ pathname: '/work-journey', params: { employee: name } });
}

const dragStyle = Platform.OS === 'web' ? { touchAction: 'none' as const } : {};
type SelectCluster = (names: string[]) => void;
const callMaya = () => Linking.openURL('tel:' + mayaPhone).catch(() => Alert.alert('Unable to open the dialer'));

const MapBackground = memo(function MapBackground({ detail = false }: { detail?: boolean }) {
  const [height, setHeight] = useState(390);
  const top = (detail ? 295 : 275) - height;
  const fade = detail ? 'detailFade' : 'shiftFade';
  return <View pointerEvents="none" style={styles.background} onLayout={({ nativeEvent: { layout } }) => {
    if (layout.width) setHeight(layout.height * 390 / layout.width);
  }}>
    <Svg width="100%" height="100%" viewBox={`0 ${top} 390 ${height}`} aria-hidden>
      <Defs>
        <LinearGradient id={fade} x1="0%" x2="0%" y1="0%" y2="100%">
          <Stop offset="0%" stopColor={color.paper} />
          <Stop offset={detail ? '5%' : '28%'} stopColor={color.paper} stopOpacity={0.95} />
          <Stop offset={detail ? '44%' : '56%'} stopColor={color.paper} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path fill="#DBE4D3" d="M3 117l39 3 6 31H2zM160 165l46-7 3 35-42 6zM281 111l31-14 1 38-31 10zM111 47l30 6-3 36-34-10zM330 192l37-9 1 34-42 13z" />
      <Path d="M-5 277C98 252 115 303 215 235S306 193 403 147" stroke="#D6CBEA" strokeWidth={16} fill="none" />
      <Path d={streets} stroke="white" strokeWidth={3} fill="none" />
      <Path d="M-10 193C122 208 178 166 235 113S313 32 400 40" stroke="white" strokeWidth={9} fill="none" />
      <Rect width={390} height={height} y={top} fill={`url(#${fade})`} />
    </Svg>
  </View>;
});

function Cluster({ names, onSelect, group }: { group: string[] | null; names: string[]; onSelect: SelectCluster }) {
  const selected = group?.[0] === names[0];
  return <Pressable accessibilityRole="button" aria-selected={selected} accessibilityState={{ selected }} accessibilityLabel={`View journeys for ${names.join(', ')}`}
    onPress={() => onSelect(names)} hitSlop={4} style={[styles.pin, selected && styles.chosenPin]}>
    {selected && <View pointerEvents="none" style={styles.selectionRing}/>}
    <View style={styles.tail} />
    <AvatarStack names={names} size={30} />
    <Strong style={styles.count}>{names.length}</Strong>
  </Pressable>;
}

const ShiftMap = memo(function ShiftMap({ compact, onSelect, group, mayaSafe }: { group: string[] | null; compact: boolean; onSelect: SelectCluster; mayaSafe: boolean }) {
  return <View style={[styles.markers, compact && { minHeight: 162 }]}>
    <Text maxFontSizeMultiplier={1.2} style={[styles.sector, { left: '41%', top: 5 }]}>SECTOR 47</Text>
    <Text maxFontSizeMultiplier={1.2} style={[styles.sector, { left: '9%', top: '58%' }]}>SECTOR 49</Text>
    <View style={{ position: 'absolute', left: '9%', top: '15%' }}>
      <Cluster group={group} onSelect={onSelect} names={['Riya', 'Neha', 'Meera']} />
    </View>
    <View style={{ position: 'absolute', left: '30%', bottom: 16 }}>
      <Cluster group={group} onSelect={onSelect} names={['Dev', 'Kabir']} />
    </View>
    <View style={{ position: 'absolute', right: '7%', bottom: 29 }}>
      <Cluster group={group} onSelect={onSelect} names={['Aarav', 'Ishaan']} />
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={mayaSafe ? "View Maya journey" : "View Maya overdue journey"} onPress={() => openJourney()}
      style={[styles.maya, mayaSafe && { backgroundColor: '#21665318' }]}>
      <View style={[styles.pin, !mayaSafe && styles.outline]}>
        <Avatar name="Maya" size={33} />
        <Text maxFontSizeMultiplier={1.15} style={[styles.pinText, mayaSafe && { color: '#216653' }]}>{mayaSafe ? 'Maya · Safe' : 'Maya · 8:06 PM'}</Text>
      </View>
    </Pressable>
  </View>;
});

const JourneyMap = memo(function JourneyMap({ name, updated }: { name: string; updated: string }) {
  const route = 'M57 90C102 85 112 49 155 52S207 39 230 14';
  return <View style={styles.routeArea}>
    <Text maxFontSizeMultiplier={1.2} style={[styles.sector, { left: '8%', top: 12 }]}>SECTOR 47</Text>
    <Text maxFontSizeMultiplier={1.2} style={[styles.sector, { right: '7%', bottom: 27 }]}>SECTOR 49</Text>
    <View style={[styles.bubble, styles.last]}><Strong style={styles.caption}>Last known location · {updated}</Strong></View>
    <View style={styles.track}>
      <Svg width="100%" height="100%" viewBox="0 0 390 110" aria-hidden>
        <Path d={route} stroke="white" strokeWidth={10} fill="none" />
        <Path d={route} stroke={color.violet} strokeWidth={5} fill="none" />
        <Circle cx={57} cy={90} r={7} stroke={color.violet} strokeWidth={4} fill="white" />
      </Svg>
      <View style={styles.halo}><View style={styles.inner}><View style={styles.portrait}><Avatar name={name} size={48} /></View></View></View>
      <View style={[styles.bubble, styles.office]}><Strong style={styles.caption}>Office</Strong></View>
    </View>
  </View>;
});

function Status({ children }: { children: string }) {
  return <View style={styles.status}><View style={styles.dot} /><Strong style={styles.warning}>{children}</Strong></View>;
}

export function WorkHome() {
  const { complete, mayaSafe } = useWorkMode();
  const [expanded, setExpanded] = useState(false);
  const [group, setGroup] = useState<string[] | null>(null);
  const { width, height, fontScale } = useWindowDimensions();
  const compact = height < 765 || width < 375 || fontScale > 1.08;
  const [available, setAvailable] = useState(height - 72);
  const resting = Math.min(compact ? 296 : 354, Math.max(196, available - (compact ? 327 : 338)));
  const travel = Math.max(0, available - resting - 66);
  const [progress] = useState(() => new Animated.Value(0));
  const animating = useRef(false);

  const selectGroup = useCallback((names: string[]) => {
    setGroup(previous => previous?.[0] === names[0] ? null : names);
  }, []);
  const snap = useCallback((open: boolean) => {
    setExpanded(open);
    if (!open) {
      setGroup(null);
    }
    animating.current = true;
    Animated.spring(progress, { toValue: open ? 1 : 0, overshootClamping: true, useNativeDriver: true }).start(() => {
      animating.current = false;
    });
  }, [progress]);

  const dragStart = useRef(0);
  const drag = useMemo(() => {
    // Gesture callbacks access this ref only after a touch begins.
    // eslint-disable-next-line react-hooks/refs
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        dragStart.current = expanded ? 1 : 0;
        if (animating.current) progress.stopAnimation(value => { dragStart.current = value; });
      },
      onPanResponderMove: (_, { dy }) => {
        if (Math.abs(dy) < 4) return;
        progress.setValue(Math.max(0, Math.min(1, dragStart.current - dy / Math.max(1, travel))));
      },
      onPanResponderRelease: (_, { dy, vy }) => {
        if (Math.abs(dy) < 4) snap(!expanded);
        else if (Math.abs(dy) > 32 || Math.abs(vy) > 0.45) snap(dy < 0);
        else snap(expanded);
      },
      onPanResponderTerminate: () => snap(expanded),
    });
  }, [expanded, progress, snap, travel]);

  if (complete) return <SafeAreaView edges={['top']} style={styles.page}>
    <ScrollView contentContainerStyle={{ padding: 22, gap: 20 }}>
      <View style={styles.row}>
        <Text maxFontSizeMultiplier={1.1} style={styles.brand}>halo<Text maxFontSizeMultiplier={1.2} style={{ color: color.violet }}>.</Text></Text>
      </View>
      <Text maxFontSizeMultiplier={1.1} style={styles.title}>Evening shift</Text>
      <View accessibilityLiveRegion="polite" style={{ padding: 20, borderRadius: 24, backgroundColor: '#F0EAFD', gap: 12 }}>
        <Icon name="checkmark-circle" size={40} tint={color.violet} />
        <Strong style={styles.link}>Shift complete · Demo</Strong>
        <Text maxFontSizeMultiplier={1.1} style={styles.headline}>Everyone’s home safe.</Text>
        <Quiet>{stats(demoReport).summary}</Quiet>
        <Button label="View shift summary" onPress={() => router.push('/shift-report?id=demo')} />
      </View>
      <Button label="Shift reports" variant="secondary" onPress={() => router.push('/shift-report')} />
    </ScrollView>
  </SafeAreaView>;
  const rows = group ? arrivals.filter(([name]) => group.includes(name.split(' ')[0])) : arrivals;
  return <SafeAreaView edges={['top']} style={styles.page}>
    <View style={styles.page} onLayout={e => setAvailable(e.nativeEvent.layout.height)}>
      <View style={{ flex: 1, paddingBottom: resting - 30 }}>
        <View style={styles.hero}>
          <MapBackground />
          <View style={styles.bar}>
            <Text maxFontSizeMultiplier={1.1} style={styles.brand}>halo<Text maxFontSizeMultiplier={1.2} style={{ color: color.violet }}>.</Text></Text>
          </View>
          <View style={[styles.heading, compact && { marginTop: 5 }]}>
            <Text maxFontSizeMultiplier={1.1} style={styles.title}>Evening shift</Text>
            <View style={styles.row}>
              <Quiet style={{ fontSize: 13 }}>10 journeys · Demo</Quiet>
              <Pressable accessibilityRole="button" hitSlop={10} onPress={() => router.push('/shift-report')}>
                <Strong style={styles.link}>Shift reports</Strong>
              </Pressable>
            </View>
          </View>
          <ShiftMap group={group} compact={compact} onSelect={selectGroup} mayaSafe={mayaSafe} />
        </View>
      </View>
      <Animated.View style={[styles.sheet, styles.dock, {
        height: resting + travel,
        transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] }) }],
      }]}>
        <View {...drag.panHandlers} style={[styles.grab, styles.grip]} accessible accessibilityRole="button"
          accessibilityLabel={expanded ? 'Collapse journeys' : 'Expand journeys'}
          onAccessibilityTap={() => snap(!expanded)}>
          <View style={styles.handle} />
        </View>
        <ScrollView scrollEnabled={expanded || !!group} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 12 }}>
          {!group && <>
          {mayaSafe ? <Strong style={{ color: '#216653' }}>Maya marked safe · Demo</Strong> : <Status>Overdue by 6 min</Status>}
          <Text maxFontSizeMultiplier={1.1} style={[styles.headline, { fontSize: Math.min(28, width * 0.073) }]}>{mayaSafe ? 'Maya is safe.' : 'Maya has not checked in.'}</Text>
          <Quiet>{mayaSafe ? 'Marked safe by you' : 'Last known location · 8:06 PM'}</Quiet>
          <Button label={mayaSafe ? 'View journey' : 'Check on Maya'} icon="arrow-forward" onPress={() => openJourney()} style={styles.primary} />
          <View style={[styles.divider, compact && { marginVertical: 9 }]} />
          </>}
          <View style={styles.row}>
            <Strong style={styles.section}>{group ? `Nearby journeys · ${rows.length}` : 'Next arrivals'}</Strong>
            <Pressable accessibilityRole="button" hitSlop={10} onPress={() => group ? snap(false) : snap(!expanded)}>
              <Strong style={styles.link}>{group ? 'All journeys' : expanded ? 'Show less' : 'All 10 journeys'}</Strong>
            </Pressable>
          </View>
          {rows.map(([name, time]) =>
            <Pressable key={name} accessibilityRole="button" onPress={() => openJourney(name)}
              style={({ pressed }) => [styles.arrival, pressed && { opacity: 0.6 }]}>
              <Avatar name={name.split(' ')[0]} size={36} />
              <Strong style={{ flex: 1, fontSize: 14 }}>{name}</Strong>
              <Quiet>{time}</Quiet>
              <Icon name="chevron-forward" size={15} tint={color.muted} />
            </Pressable>)}
        </ScrollView>
      </Animated.View>
    </View>
  </SafeAreaView>;
}

export function WorkJourney() {
  const { employee } = useLocalSearchParams<{ employee?: string }>();
  const trip = arrivals.find(([name]) => name === employee);
  const [name, eta] = trip ?? ['Maya Rao', '8:10 PM'];
  const first = name.split(' ')[0];
  const shared = !['Ananya', 'Vikram'].includes(first);
  const updated = trip ? '8:24 PM' : '8:06 PM';
  const timeline = trip ? [
    ['Expected home', eta],
    ...(shared ? [['Location updated', updated]] : []),
    ['Left the office', clock(demoReport.records.find(row => row.name === name)!.left)],
  ] : mayaTimeline;
  const { checking, acknowledge, mayaSafe, markMayaSafe, complete } = useWorkMode();
  const [menuOpen, setMenuOpen] = useState(false);
  const escalated = !trip && !mayaSafe && !complete;
  const { width, height, fontScale } = useWindowDimensions();
  const compact = height < 765 || width < 375 || fontScale > 1.08;
  return <SafeAreaView style={styles.page}>
    <ScrollView contentContainerStyle={styles.content} bounces={false}>
      <View style={styles.hero}>
        {shared && <MapBackground detail />}
        <View style={styles.bar}>
          <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={styles.round} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
            <Icon name="chevron-back" />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Journey options"
            accessibilityState={{ expanded: menuOpen }} style={styles.round} onPress={() => setMenuOpen(!menuOpen)}>
            <Svg width={22} height={22} viewBox="0 0 22 22">{[5, 11, 17].map(y => <Circle key={y} cx={11} cy={y} r={1.6} fill={color.ink} />)}</Svg>
          </Pressable>
        </View>
        {menuOpen && <View style={styles.options}>
          <Pressable accessibilityRole="button" style={styles.option} onPress={() => {
            setMenuOpen(false);
            const message = ['Halo Work - Demo journey', name, 'Office to Home', 'Expected home ' + eta,
              escalated ? 'Check-in overdue by 6 min' : mayaSafe && !trip ? 'Marked safe by manager' : 'On the way',
              shared ? 'Last known location updated at ' + updated : 'Location: updates only'].join('\n');
            void Share.share({ message }).catch(() => Alert.alert('Unable to share journey details.'));
          }}>
            <Icon name="arrow-forward" tint={color.violet} size={19} /><Strong>Share details</Strong>
          </Pressable>
          {escalated && <Pressable accessibilityRole="button" style={styles.option} onPress={() => {
            setMenuOpen(false);
            void markMayaSafe().catch(() => Alert.alert('Could not update the demo journey. Please try again.'));
          }}>
            <Icon name="checkmark-circle-outline" tint="#216653" size={19} /><Strong>Mark as safe</Strong>
          </Pressable>}
        </View>}
        {shared ? <JourneyMap name={first} updated={updated} /> : (
          <View style={styles.routeArea}>
            <Avatar name={first} size={88} />
            <Quiet>Updates only · Location private</Quiet>
          </View>
        )}
      </View>
      <View style={[styles.sheet, styles.details, compact && { paddingVertical: 10 }]}>
        {trip ? <Strong style={styles.link}>On the way · Expected {eta}</Strong> : mayaSafe ? <Strong style={{ color: '#216653' }}>Marked safe · Demo</Strong> : <Status>Check-in overdue by 6 min</Status>}
        <Pressable accessibilityRole="button" accessibilityLabel={'View profile for ' + name}
          style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 8 }}
          onPress={() => router.navigate(profileRoute(name))}>
          <Text maxFontSizeMultiplier={1.1} style={styles.title}>{name}</Text><Icon name="chevron-forward" tint={color.violet} />
        </Pressable>
        <Quiet style={{ fontSize: width < 360 ? 13 : 15 }}>Office → Home{!trip && '  ·  Cab  ·  HR 26 AB 4217'}</Quiet>
        {trip || mayaSafe ? <Button label="Back to shift" style={styles.call} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} /> : <>
          <Button label="Call Maya" icon="call-outline" style={compact ? { ...styles.call, marginTop: 10 } : styles.call} onPress={callMaya} />
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => router.push({ pathname: '/inbox', params: { workContact: name } })}>
              <Icon name="message-outline" tint={color.violet} size={18} /><Strong style={styles.actionText}>Message</Strong>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityState={{ selected: checking }} style={[styles.secondary, checking && styles.selected]} onPress={acknowledge}>
              <Icon name="checkmark" tint={color.violet} size={18} /><Strong style={styles.actionText}>{checking ? 'You’re checking' : 'I’m checking'}</Strong>
            </Pressable>
          </View>
        </>}
        <View style={[styles.divider, compact && { marginVertical: 9 }]} />
        <Strong style={styles.section}>Journey timeline</Strong>
        <View style={[styles.events, compact && { marginTop: 4 }]}>
          {timeline.map(([label, time], index) =>
            <View key={label} style={styles.event}>
              {index < timeline.length - 1 && <View style={styles.connector} />}
              <View style={[styles.eventDot, !trip && index === 0 && styles.missed]} />
              <Text maxFontSizeMultiplier={1.2} style={[styles.eventText, !trip && index === 0 && styles.late]}>{label}</Text>
              <Quiet style={{ fontSize: 13 }}>{time}</Quiet>
            </View>)}
        </View>
      </View>
    </ScrollView>
  </SafeAreaView>;
}

const shadow = '0 4px 12px rgba(49, 23, 78, 0.15)';
const red = '#A73220';
const serif = 'PlayfairDisplay_700Bold';
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  content: { flexGrow: 1 },
  hero: { flexGrow: 1, flexShrink: 0, paddingBottom: s(30) },
  background: { ...StyleSheet.absoluteFill, backgroundColor: '#EEE9FA' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: s(23), paddingTop: s(6) },
  brand: { fontFamily: serif, fontSize: sf(34), letterSpacing: -1.7, color: color.ink, lineHeight: sf(44) },
  heading: { paddingHorizontal: s(23), marginTop: s(17), gap: s(4) },
  title: { fontFamily: serif, color: color.ink, fontSize: sf(38), lineHeight: sf(48), letterSpacing: -1.6 },
  markers: { flexGrow: 1, minHeight: s(182), marginTop: s(6) },
  sector: { position: 'absolute', color: '#746584', fontSize: sf(10), fontFamily: 'DMSans_400Regular', letterSpacing: 1 },
  selectionRing: { position: 'absolute', top: -4, left: -4, right: -4, bottom: -4, borderWidth: 3, borderRadius: s(28), borderColor: color.violet },
  chosenPin: { backgroundColor: '#F5F1FF', boxShadow: '0 0 0 8px #643BF12B' },
  pin: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'white', borderRadius: s(26), padding: s(3), boxShadow: shadow },
  tail: { position: 'absolute', left: '46%', bottom: -4, width: s(11), height: s(11), backgroundColor: 'white', transform: [{ rotate: '45deg' }] },
  count: { fontSize: sf(12), color: color.violet, paddingHorizontal: s(5) },
  maya: { position: 'absolute', right: '7%', top: '22%', borderRadius: s(34), padding: s(8), backgroundColor: '#BC39211C' },
  outline: { borderColor: '#B8321F', borderWidth: 2, gap: s(4), paddingRight: s(9) },
  pinText: { color: red, fontSize: sf(12), fontFamily: 'DMSans_700Bold' },
  round: { height: s(44), width: s(44), borderRadius: s(22), alignItems: 'center', justifyContent: 'center', backgroundColor: 'white', boxShadow: shadow },
  options: { position: 'absolute', zIndex: 10, right: 23, top: 57, minWidth: s(190), padding: s(5), backgroundColor: 'white', borderRadius: s(16), borderWidth: 1, borderColor: color.line, boxShadow: shadow },
  option: { minHeight: s(48), paddingHorizontal: s(12), flexDirection: 'row', alignItems: 'center', gap: s(11) },
  routeArea: { flexGrow: 1, minHeight: s(220), alignItems: 'center', justifyContent: 'center', gap: s(31), paddingBottom: s(10) },
  track: { width: '100%', maxWidth: s(430), aspectRatio: 390 / 110 },
  halo: { position: 'absolute', left: `${230 / 390 * 100}%`, top: `${14 / 110 * 100}%`, marginLeft: s(-57), marginTop: s(-57), height: s(114), width: s(114), borderRadius: s(57), alignItems: 'center', justifyContent: 'center', backgroundColor: '#C8402512' },
  inner: { padding: s(11), borderRadius: s(44), backgroundColor: '#C8402520' },
  portrait: { borderRadius: s(30), borderColor: '#BE4229', borderWidth: 3, backgroundColor: 'white', padding: s(3) },
  bubble: { backgroundColor: 'white', borderRadius: s(20), boxShadow: shadow, paddingHorizontal: s(12), paddingVertical: s(6) },
  last: { marginLeft: '17%', zIndex: 1 },
  office: { position: 'absolute', left: '6%', top: '94%' },
  caption: { fontSize: sf(12) },
  sheet: { borderTopLeftRadius: s(30), borderTopRightRadius: s(30), backgroundColor: color.paper, paddingHorizontal: s(22), marginTop: s(-30), paddingBottom: s(19) },
  dock: { position: 'absolute', bottom: 0, width: '100%', paddingBottom: 0, overflow: 'hidden' },
  grab: { marginHorizontal: s(-22), ...dragStyle },
  grip: { height: s(38), justifyContent: 'center' },
  handle: { alignSelf: 'center', width: s(40), height: s(4), borderRadius: 2, backgroundColor: '#DDD1E5', marginTop: s(14), marginBottom: s(17) },
  status: { flexDirection: 'row', alignItems: 'center', gap: s(7) },
  dot: { width: s(8), height: s(8), borderRadius: s(4), backgroundColor: '#B8321F' },
  warning: { color: red, fontSize: sf(13) },
  headline: { fontFamily: serif, color: color.ink, letterSpacing: -1.1, marginTop: s(6), marginBottom: s(4), lineHeight: sf(36) },
  primary: { marginTop: s(14), borderRadius: s(16) },
  divider: { height: 1, backgroundColor: color.line, marginVertical: s(16) },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: s(5) },
  link: { fontSize: sf(13), color: color.violet },
  section: { fontSize: sf(16) },
  arrival: { minHeight: s(46), flexDirection: 'row', alignItems: 'center', gap: s(10) },
  details: { paddingTop: s(24), paddingHorizontal: s(24), paddingBottom: s(24) },
  call: { marginTop: s(20), minHeight: s(54), borderRadius: s(16) },
  actions: { flexDirection: 'row', gap: s(12), marginTop: s(12), marginBottom: s(6) },
  secondary: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(6), borderRadius: s(14), borderColor: '#DED3F3', borderWidth: 1, backgroundColor: 'white', minHeight: s(46), paddingHorizontal: s(6) },
  selected: { backgroundColor: color.lilac },
  actionText: { fontSize: sf(14), color: color.violet, flexShrink: 1, textAlign: 'center' },
  events: { marginTop: s(12) },
  event: { minHeight: s(36), flexDirection: 'row', alignItems: 'center', gap: s(12) },
  connector: { position: 'absolute', top: '50%', height: '100%', left: 3, width: 2, backgroundColor: '#E5DCF1' },
  eventDot: { width: s(8), height: s(8), borderRadius: s(4), backgroundColor: color.paper, borderColor: '#9684BA', borderWidth: 2 },
  missed: { backgroundColor: '#B8321F', borderColor: '#B8321F' },
  eventText: { flex: 1, color: color.ink, fontFamily: 'DMSans_400Regular', fontSize: sf(14) },
  late: { color: red, fontFamily: 'DMSans_700Bold' },
});
