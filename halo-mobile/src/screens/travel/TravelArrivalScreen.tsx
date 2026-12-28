import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import {
  TravelGlyph,
  TravelHeader,
  TravelPrimaryButton,
} from '../../components/TravelChrome';
import { AvatarStack, Icon, Quiet, Strong, color } from '../../components/ui';
import { useTravelAudience, useTravelMode } from '../../travel-mode';

export function TravelArrivalScreen() {
  const router = useRouter();
  const { palette, activeTrip, stops, stopIndex, setStopIndex, postTripUpdate } = useTravelMode();
  const { audience } = useTravelAudience();

  const [arrivedIndex] = useState(stopIndex);
  const recordedKeyRef = useRef<string | null>(null);
  const [deliveredCount, setDeliveredCount] = useState<number | null>(null);
  const [arrivedClock] = useState(() =>
    new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
  );

  const stop = stops[arrivedIndex] ?? stops[0];
  const isFinalStop = arrivedIndex >= stops.length - 1;
  const nextStop = stops[(arrivedIndex + 1) % stops.length];
  const displayedClock = stop.arrived_at
    ? new Date(stop.arrived_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : arrivedClock;

  useEffect(() => {
    if (stop.arrived_at) return;
    const key = `${activeTrip?.id ?? 'local'}:${arrivedIndex}`;
    if (recordedKeyRef.current === key) return;
    recordedKeyRef.current = key;
    void postTripUpdate('arrived_stop', arrivedIndex).then(result => {
      setDeliveredCount(result.deliveredCount);
    });
  }, [activeTrip?.id, arrivedIndex, postTripUpdate, stop.arrived_at]);

  const handleBackToDaybook = () => {
    if (!isFinalStop) {
      setStopIndex(arrivedIndex + 1);
      router.navigate('/');
      return;
    }
    router.replace('/travel-city-arrival');
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag="TRIP COMPLETE"
        palette={palette}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.arrivalHero}>
          <View style={[styles.orbitOuter, { backgroundColor: palette.orbitOuter }]}>
            <View style={[styles.orbitDashed, { borderColor: palette.orbitRing }]} />
            <View style={[styles.orbitInner, { backgroundColor: palette.orbitInner }]}>
              <View style={[styles.arrivalCheck, { backgroundColor: palette.accent }]}>
                <TravelGlyph name="check" tint={color.white} size={30} />
              </View>
            </View>
          </View>

          <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>JOURNEY COMPLETE</Text>
          <Text maxFontSizeMultiplier={1.1} style={styles.headline}>Arrived safe.</Text>
          <Quiet style={styles.lede}>
            {stop.title} · {displayedClock}
          </Quiet>
        </View>

        <View style={styles.arrivalRow}>
          {audience.names.length ? (
            <AvatarStack names={audience.names} size={32} />
          ) : (
            <View style={[styles.lockCircle, { backgroundColor: palette.mist }]}>
              <Icon name="people-outline" tint={palette.mistInk} size={17} />
            </View>
          )}
          <View style={styles.rowCopy}>
            <Strong style={styles.rowTitle}>
              {audience.peopleCount > 0 ? `${audience.title} were notified` : 'You checked in safely'}
            </Strong>
            <Quiet style={styles.rowSub}>
              {deliveredCount && deliveredCount > 0
                ? `Posted to Inbox & pushed to ${deliveredCount} ${deliveredCount === 1 ? 'person' : 'people'} at ${displayedClock}`
                : stop.arrived_at
                  ? `Already recorded safe at ${displayedClock}`
                  : `Arrival update recorded at ${displayedClock}`}
            </Quiet>
          </View>
          <View style={styles.okCircle}>
            <TravelGlyph name="check" tint="#16745D" size={14} />
          </View>
        </View>

        <View style={styles.arrivalRow}>
          <View style={[styles.lockCircle, { backgroundColor: palette.mist }]}>
            <TravelGlyph name="lock" tint={palette.mistInk} size={17} />
          </View>
          <View style={styles.rowCopy}>
            <Strong style={styles.rowTitle}>Location stayed private</Strong>
            <Quiet style={styles.rowSub}>Only trip updates were shared.</Quiet>
          </View>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Strong style={styles.statValue}>{stop.etaLabel}</Strong>
            <Text maxFontSizeMultiplier={1.12} style={styles.statLabel}>Trip time</Text>
          </View>
          <View style={styles.statBox}>
            <Strong style={styles.statValue}>
              {arrivedIndex + 1}/{stops.length}
            </Strong>
            <Text maxFontSizeMultiplier={1.12} style={styles.statLabel}>Stops</Text>
          </View>
          <View style={styles.statBox}>
            <Strong style={styles.statValue}>{displayedClock}</Strong>
            <Text maxFontSizeMultiplier={1.12} style={styles.statLabel}>Arrived</Text>
          </View>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <TravelPrimaryButton
          label={isFinalStop ? 'Open local companion' : `Continue to ${nextStop.title}`}
          icon={isFinalStop ? 'check' : 'arrow-right'}
          palette={palette}
          onPress={handleBackToDaybook}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 20,
    gap: 10,
    flexGrow: 1,
    justifyContent: 'space-evenly',
  },
  arrivalHero: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  orbitOuter: {
    width: 180,
    height: 180,
    borderRadius: 90,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    position: 'relative',
  },
  orbitDashed: {
    position: 'absolute',
    top: 12,
    right: 12,
    bottom: 12,
    left: 12,
    borderRadius: 78,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  orbitInner: {
    width: 128,
    height: 128,
    borderRadius: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrivalCheck: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 14px 28px rgba(48, 19, 51, 0.22)',
  },
  eyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 10.5,
    letterSpacing: 1.2,
    color: color.muted,
    marginBottom: 6,
  },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: 40,
    lineHeight: 44,
    letterSpacing: -1,
    color: color.ink,
    textAlign: 'center',
  },
  lede: {
    fontSize: 13.5,
    lineHeight: 19,
    marginTop: 4,
    textAlign: 'center',
  },
  arrivalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 17,
    paddingHorizontal: 13,
    paddingVertical: 12,
  },
  rowCopy: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { fontSize: 15 },
  rowSub: { fontSize: 13, lineHeight: 18 },
  okCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#E4F2ED',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  statBox: {
    flex: 1,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 11,
    alignItems: 'center',
    gap: 2,
  },
  statValue: { fontSize: 15 },
  statLabel: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 11,
    color: color.muted,
  },
  footer: {
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 14,
    backgroundColor: color.paper,
    borderTopWidth: 1,
    borderColor: color.line,
  },
});
