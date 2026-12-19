import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Linking,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { TravelAudienceSheet } from '../../components/TravelAudienceSheet';
import { DaybookCityMap, TravelGlyph, TravelHeader } from '../../components/TravelChrome';
import { AvatarStack, Icon, Quiet, Strong, color } from '../../components/ui';
import type { Coordinate } from '../../directions';
import { findCurrentCoordinate } from '../../foreground-place';
import { jaipurTripSeed } from '../../travel-data';
import { useTravelAudience, useTravelMode } from '../../travel-mode';

export function TravelDaybookScreen() {
  const router = useRouter();
  const {
    palette,
    activeTrip,
    stops,
    originPlace,
    destinationPlace,
    stayPlace,
    routePoints,
    stopIndex,
    setStopIndex,
    setTravelActive,
    offlineSaved,
    postTripUpdate,
  } = useTravelMode();
  const { audience } = useTravelAudience();
  const { height: windowHeight } = useWindowDimensions();

  const [audienceOpen, setAudienceOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [userLocation, setUserLocation] = useState<Coordinate | null>(null);
  const [imOkSent, setImOkSent] = useState(false);
  const [available, setAvailable] = useState(() => Math.max(520, windowHeight - 135));
  const [coreHeight, setCoreHeight] = useState(0);

  const [progress] = useState(() => new Animated.Value(0));
  const animating = useRef(false);
  const dragStart = useRef(0);
  const scrollY = useRef(0);
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    let active = true;
    void findCurrentCoordinate()
      .then(coords => {
        if (active) setUserLocation([coords.longitude, coords.latitude]);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const activeStop = stops[stopIndex] ?? stops[0];
  const destLabel = activeTrip?.destination_label || destinationPlace.name;
  const dayHeadline = `Take ${destLabel} slowly.`;
  const dayPill = `Day 1 in ${destLabel}`;
  const stopsPlannedLabel = `${stops.length} ${stops.length === 1 ? 'stop' : 'stops'} planned`;
  const updatedLabel = activeTrip?.updated_at
    ? `Route synced · ${new Date(activeTrip.updated_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
    : jaipurTripSeed.updatedLabel;

  const resting = useMemo(() => {
    const measured = coreHeight ? coreHeight + 68 : 344;
    return Math.min(Math.max(268, available - 175), Math.max(306, measured));
  }, [available, coreHeight]);

  const travel = Math.max(1, available - resting - 8);
  const mapHeight = Math.max(210, available - resting + 28);

  const snap = useCallback(
    (open: boolean) => {
      setExpanded(open);
      if (!open) {
        scrollRef.current?.scrollTo({ y: 0, animated: false });
        scrollY.current = 0;
      }
      animating.current = true;
      Animated.spring(progress, {
        toValue: open ? 1 : 0,
        overshootClamping: true,
        useNativeDriver: true,
      }).start(() => {
        animating.current = false;
      });
    },
    [progress],
  );

  const grabDrag = useMemo(
    () =>
      // Gesture callbacks only read refs after a touch begins.
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          dragStart.current = expanded ? 1 : 0;
          if (animating.current) {
            progress.stopAnimation(value => {
              dragStart.current = value;
            });
          }
        },
        onPanResponderMove: (_, { dy }) => {
          if (Math.abs(dy) < 3) return;
          const next = Math.max(0, Math.min(1, dragStart.current - dy / travel));
          progress.setValue(next);
        },
        onPanResponderRelease: (_, { dy, vy }) => {
          if (Math.abs(dy) < 5) {
            snap(!expanded);
          } else if (Math.abs(dy) > 32 || Math.abs(vy) > 0.4) {
            snap(dy < 0);
          } else {
            snap(expanded);
          }
        },
        onPanResponderTerminate: () => snap(expanded),
      }),
    [expanded, progress, snap, travel],
  );

  const sheetDrag = useMemo(
    () =>
      // Gesture callbacks only read refs after a touch begins.
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => {
          const vertical = Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.25;
          if (!vertical) return false;
          if (!expanded) return dy < 0;
          return dy > 0 && scrollY.current <= 2;
        },
        onPanResponderGrant: () => {
          dragStart.current = expanded ? 1 : 0;
          if (animating.current) {
            progress.stopAnimation(value => {
              dragStart.current = value;
            });
          }
        },
        onPanResponderMove: (_, { dy }) => {
          const next = Math.max(0, Math.min(1, dragStart.current - dy / travel));
          progress.setValue(next);
        },
        onPanResponderRelease: (_, { dy, vy }) => {
          if (Math.abs(dy) > 32 || Math.abs(vy) > 0.4) {
            snap(dy < 0);
          } else {
            snap(expanded);
          }
        },
        onPanResponderTerminate: () => snap(expanded),
      }),
    [expanded, progress, snap, travel],
  );

  const openStayDirections = () => {
    const target =
      stayPlace.latitude && stayPlace.longitude
        ? `${stayPlace.latitude},${stayPlace.longitude}`
        : stayPlace.address || stayPlace.name;
    void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(target)}`);
  };

  const handleQuickImOk = async () => {
    setImOkSent(true);
    await postTripUpdate('im_ok');
  };

  const sheetTranslateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [travel, 0],
  });

  const stopMarkers = useMemo(
    () =>
      stops
        .filter(s => typeof s.latitude === 'number' && typeof s.longitude === 'number')
        .map((s, idx) => ({
          id: s.id,
          coordinate: [s.longitude as number, s.latitude as number] as Coordinate,
          selected: idx === stopIndex,
        })),
    [stopIndex, stops],
  );

  return (
    <SafeAreaView edges={['top']} style={styles.page}>
      <TravelHeader
        modeTag={`TRAVEL · ${destLabel.toUpperCase()}`}
        palette={palette}
        onBack={() => {
          void setTravelActive(false);
        }}
        onModePress={() => router.push('/travel-prepare')}
        onSos={() => router.push('/sos')}
      />

      <View
        style={styles.stage}
        onLayout={event => {
          const next = Math.round(event.nativeEvent.layout.height);
          if (next > 0) {
            setAvailable(prev => (prev === next ? prev : next));
          }
        }}
      >
        <DaybookCityMap
          palette={palette}
          dayPill={dayPill}
          stopsPlannedLabel={stopsPlannedLabel}
          activeStopLabel={activeStop.mapLabel}
          updatedLabel={updatedLabel}
          stopIndex={stopIndex}
          height={mapHeight}
          originCoord={[originPlace.longitude, originPlace.latitude]}
          destinationCoord={[destinationPlace.longitude, destinationPlace.latitude]}
          userLocation={userLocation}
          stopMarkers={stopMarkers}
          routePoints={routePoints}
          onNeedHand={() => router.push('/travel-help')}
        />

        <Animated.View
          {...sheetDrag.panHandlers}
          style={[
            styles.sheet,
            {
              height: resting + travel,
              transform: [{ translateY: sheetTranslateY }],
            },
          ]}
        >
          <View
            {...grabDrag.panHandlers}
            accessible
            accessibilityRole="button"
            accessibilityLabel={expanded ? 'Collapse itinerary drawer' : 'Expand itinerary drawer'}
            onAccessibilityTap={() => snap(!expanded)}
            style={styles.grab}
          >
            <View style={styles.handle} />
            <View style={styles.handleCueRow}>
              <Text style={styles.handleCueText}>
                {expanded ? 'Show map' : 'Stops & offline kit'}
              </Text>
              <View style={!expanded ? { transform: [{ rotate: '180deg' }] } : undefined}>
                <Icon name="chevron-down" size={12} tint={color.muted} />
              </View>
            </View>
          </View>

          <ScrollView
            ref={scrollRef}
            scrollEnabled={expanded}
            bounces={expanded}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.sheetScrollContent}
            scrollEventThrottle={16}
            onScroll={event => {
              scrollY.current = event.nativeEvent.contentOffset.y;
            }}
          >
            <View
              style={styles.coreBlock}
              onLayout={event => {
                const next = Math.round(event.nativeEvent.layout.height);
                if (next > 0) {
                  setCoreHeight(prev => (Math.abs(prev - next) <= 1 ? prev : next));
                }
              }}
            >
              <View style={styles.dayTitleRow}>
                <Text style={styles.headline}>{dayHeadline}</Text>
                <Pressable
                  onPress={() => {
                    void handleQuickImOk();
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.weatherPill,
                    imOkSent && { backgroundColor: '#E4F2ED', borderColor: '#B8DEC9' },
                    pressed && { opacity: 0.72 },
                  ]}
                >
                  <Text
                    style={[
                      styles.weatherText,
                      imOkSent && { color: '#16745D' },
                    ]}
                  >
                    {imOkSent ? 'I’m OK ✓' : 'I’m OK'}
                  </Text>
                </Pressable>
              </View>

              <Pressable
                onPress={() => router.push('/travel-arrival')}
                accessibilityRole="button"
                style={({ pressed }) => [styles.nextStopCard, pressed && { opacity: 0.78 }]}
              >
                <View style={[styles.stopIconCircle, { backgroundColor: palette.mist }]}>
                  <TravelGlyph name="pin" tint={palette.mistInk} size={18} />
                </View>
                <View style={styles.stopCopy}>
                  <Text style={styles.stopEyebrow}>{activeStop.eyebrow}</Text>
                  <Strong style={styles.stopStatus}>{activeStop.statusLine}</Strong>
                </View>
                <Text style={[styles.etaText, { color: palette.accent }]}>{activeStop.etaLabel} →</Text>
              </Pressable>

              <View style={styles.toolsRow}>
                <Pressable
                  onPress={() => router.push('/travel-disruption')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.toolBtn, pressed && { opacity: 0.75 }]}
                >
                  <TravelGlyph name="fuel" tint={color.ink} size={18} />
                  <Strong style={styles.toolLabel}>Fuel</Strong>
                </Pressable>

                <Pressable
                  onPress={() => router.push({ pathname: '/travel-nearby', params: { category: 'food' } })}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.toolBtn, pressed && { opacity: 0.75 }]}
                >
                  <TravelGlyph name="food" tint={color.ink} size={18} />
                  <Strong style={styles.toolLabel}>Food</Strong>
                </Pressable>

                <Pressable
                  onPress={() => router.push({ pathname: '/travel-nearby', params: { category: 'rest' } })}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.toolBtn, pressed && { opacity: 0.75 }]}
                >
                  <TravelGlyph name="rest" tint={color.ink} size={18} />
                  <Strong style={styles.toolLabel}>Rest</Strong>
                </Pressable>
              </View>

              <Pressable
                onPress={() => setAudienceOpen(true)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.circleLine, pressed && { opacity: 0.78 }]}
              >
                {audience.names.length ? (
                  <AvatarStack names={audience.names} size={30} />
                ) : (
                  <View style={[styles.emptyAvatarBadge, { backgroundColor: palette.mist }]}>
                    <Icon name="people-outline" tint={palette.mistInk} size={16} />
                  </View>
                )}
                <View style={styles.circleCopy}>
                  <Strong style={styles.circleTitle}>{audience.title}</Strong>
                  <Quiet style={styles.circleSub}>Trip updates only · {audience.countLabel}</Quiet>
                </View>
                <View style={[styles.managePill, { backgroundColor: palette.mist }]}>
                  <Text style={[styles.manageText, { color: palette.mistInk }]}>MANAGE</Text>
                </View>
              </Pressable>
            </View>

            <View style={styles.drawerSection}>
              <View style={styles.drawerHeader}>
                <Strong style={styles.drawerTitle}>Planned stops in {destLabel}</Strong>
                <Quiet style={styles.drawerMeta}>Tap to select</Quiet>
              </View>

              <View style={styles.stopList}>
                {stops.map((stop, idx) => {
                  const isCurrent = idx === stopIndex;
                  return (
                    <Pressable
                      key={stop.id}
                      onPress={() => {
                        setStopIndex(idx);
                        snap(false);
                      }}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.stopRow,
                        isCurrent && {
                          borderColor: palette.accent,
                          backgroundColor: palette.softBg,
                        },
                        pressed && { opacity: 0.78 },
                      ]}
                    >
                      <View
                        style={[
                          styles.stepNum,
                          {
                            backgroundColor: isCurrent ? palette.accent : palette.mist,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.stepNumText,
                            { color: isCurrent ? color.white : palette.mistInk },
                          ]}
                        >
                          {idx + 1}
                        </Text>
                      </View>
                      <View style={styles.stopRowCopy}>
                        <Strong style={styles.stopRowTitle}>{stop.title}</Strong>
                        <Quiet style={styles.stopRowSub}>{stop.statusLine}</Quiet>
                      </View>
                      <Text
                        style={[
                          styles.stopRowEta,
                          { color: stop.arrived_at ? '#16745D' : isCurrent ? palette.accent : color.muted },
                        ]}
                      >
                        {stop.arrived_at ? 'Arrived ✓' : stop.etaLabel}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.essentialsRow}>
                <Pressable
                  onPress={() => router.push('/travel-offline')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.essentialCard, pressed && { opacity: 0.78 }]}
                >
                  <Icon
                    name={offlineSaved ? 'checkmark-circle' : 'book-outline'}
                    tint={offlineSaved ? '#16745D' : palette.accent}
                    size={18}
                  />
                  <View style={styles.essentialCopy}>
                    <Strong style={styles.essentialTitle}>Offline kit</Strong>
                    <Quiet style={styles.essentialSub}>
                      {offlineSaved ? 'Saved on device' : 'Save for offline'}
                    </Quiet>
                  </View>
                  <Icon name="chevron-forward" tint={color.muted} size={15} />
                </Pressable>

                <Pressable
                  onPress={openStayDirections}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.essentialCard, pressed && { opacity: 0.78 }]}
                >
                  <TravelGlyph name="home" tint={palette.mistInk} size={17} />
                  <View style={styles.essentialCopy}>
                    <Strong style={styles.essentialTitle}>Safe base</Strong>
                    <Text style={styles.essentialSubText} numberOfLines={1}>
                      {stayPlace.name}
                    </Text>
                  </View>
                  <TravelGlyph name="navigation" tint={palette.accent} size={14} />
                </Pressable>
              </View>

              <Pressable
                onPress={() => router.push('/travel-prepare')}
                accessibilityRole="button"
                style={({ pressed }) => [styles.editTripRow, pressed && { opacity: 0.75 }]}
              >
                <TravelGlyph name="route" tint={palette.mistInk} size={16} />
                <Strong style={styles.editTripText}>Edit trip dates &amp; plan</Strong>
                <Icon name="chevron-forward" tint={color.muted} size={15} />
              </Pressable>
            </View>
          </ScrollView>
        </Animated.View>
      </View>

      {audienceOpen ? (
        <TravelAudienceSheet visible onClose={() => setAudienceOpen(false)} />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  stage: { flex: 1, position: 'relative', overflow: 'hidden' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: color.paper,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: 'rgba(231, 220, 232, 0.9)',
    paddingHorizontal: 22,
    boxShadow: '0 -10px 26px rgba(48, 19, 51, 0.08)',
    overflow: 'hidden',
  },
  grab: {
    marginHorizontal: -22,
    paddingTop: 10,
    paddingBottom: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#DDD1E5',
  },
  handleCueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  handleCueText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 10.5,
    color: color.muted,
    letterSpacing: 0.3,
  },
  sheetScrollContent: {
    paddingBottom: 24,
    gap: 16,
  },
  coreBlock: {
    gap: 12,
  },
  dayTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: 31,
    lineHeight: 35,
    letterSpacing: -0.9,
    color: color.ink,
    flex: 1,
  },
  weatherPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
  },
  weatherText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 12,
    color: color.ink,
  },
  nextStopCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 18,
    padding: 13,
  },
  stopIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopCopy: { flex: 1, minWidth: 0, gap: 2 },
  stopEyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 10.5,
    letterSpacing: 0.4,
    color: color.muted,
  },
  stopStatus: { fontSize: 15 },
  etaText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 13.5,
  },
  toolsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  toolBtn: {
    flex: 1,
    minHeight: 62,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
  },
  toolLabel: { fontSize: 13 },
  circleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 11,
    borderTopWidth: 1,
    borderColor: color.line,
  },
  circleCopy: { flex: 1, minWidth: 0 },
  circleTitle: { fontSize: 13.5 },
  circleSub: { fontSize: 11.5, lineHeight: 16 },
  managePill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  manageText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 11,
    letterSpacing: 0.4,
  },
  emptyAvatarBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerSection: {
    gap: 11,
    paddingTop: 12,
    borderTopWidth: 1,
    borderColor: color.line,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  drawerTitle: { fontSize: 13.5 },
  drawerMeta: { fontSize: 11.5 },
  stopList: { gap: 8 },
  stopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 15,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  stepNum: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 12,
  },
  stopRowCopy: { flex: 1, minWidth: 0, gap: 1 },
  stopRowTitle: { fontSize: 14 },
  stopRowSub: { fontSize: 12, lineHeight: 16 },
  stopRowEta: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 12.5,
  },
  essentialsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  essentialCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 14,
    paddingHorizontal: 11,
    paddingVertical: 11,
  },
  essentialCopy: { flex: 1, minWidth: 0 },
  essentialTitle: { fontSize: 13 },
  essentialSub: { fontSize: 11.5, lineHeight: 15 },
  essentialSubText: {
    fontFamily: 'DMSans_400Regular',
    color: color.muted,
    fontSize: 11.5,
    lineHeight: 15,
  },
  editTripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 12,
  },
  editTripText: { flex: 1, fontSize: 13.5 },
});
