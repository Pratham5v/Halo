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
import { TravelPostcardSheet } from '../../components/TravelPostcardSheet';
import { TravelTimesSheet } from '../../components/TravelTimesSheet';
import { AvatarStack, Icon, Quiet, Strong, color } from '../../components/ui';
import { formatClockLabel, getCallWindowStatus } from '../../country-packs';
import type { Coordinate } from '../../directions';
import { findCurrentCoordinate } from '../../foreground-place';
import { useTravelAudience, useTravelMode } from '../../travel-mode';

export function TravelDaybookScreen() {
  const router = useRouter();
  const {
    palette,
    activeTrip,
    tripScope,
    tripPhase,
    countryPack,
    homeTimezone,
    destinationTimezone,
    stops,
    originPlace,
    destinationPlace,
    stayPlace,
    routePoints,
    stopIndex,
    setStopIndex,
    setTravelActive,
    offlineSaved,
    isOffline,
    dailyCheckinEnabled,
    dailyCheckinHour,
    callWindowStartHour,
    callWindowEndHour,
  } = useTravelMode();
  const { audience } = useTravelAudience();
  const { height: windowHeight } = useWindowDimensions();

  const [audienceOpen, setAudienceOpen] = useState(false);
  const [timesOpen, setTimesOpen] = useState(false);
  const [postcardOpen, setPostcardOpen] = useState(false);
  const [sheetDetent, setSheetDetent] = useState<'peek' | 'resting' | 'expanded'>('resting');
  const expanded = sheetDetent === 'expanded';
  const [userLocation, setUserLocation] = useState<Coordinate | null>(null);
  const [clockTick, setClockTick] = useState(() => Date.now());
  const [available, setAvailable] = useState(() => Math.max(520, windowHeight - 135));
  const [coreHeight, setCoreHeight] = useState(0);

  const isArrived = tripPhase === 'arrived';
  const isAbroad = tripScope === 'abroad';

  useEffect(() => {
    if (!isArrived) return;
    const timer = setInterval(() => setClockTick(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [isArrived]);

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
  const totalDays = (() => {
    if (!activeTrip?.leaving_at || !activeTrip?.returning_at) return 3;
    const diff = new Date(activeTrip.returning_at).getTime() - new Date(activeTrip.leaving_at).getTime();
    return Math.max(1, Math.round(diff / (24 * 60 * 60 * 1000)));
  })();
  const currentDay = (() => {
    const startRef = activeTrip?.arrived_at || activeTrip?.leaving_at;
    if (!startRef) return 1;
    const diff = Math.max(0, clockTick - new Date(startRef).getTime());
    return Math.min(totalDays, Math.floor(diff / (24 * 60 * 60 * 1000)) + 1);
  })();
  const dayHeadline = isArrived
    ? `${destLabel}. Day ${currentDay} of ${totalDays}.`
    : `Take ${destLabel} slowly.`;
  const dayPill = isArrived
    ? isAbroad
      ? `${countryPack.name} · ${countryPack.emergencyNumber}`
      : `Day ${currentDay} in ${destLabel}`
    : `Day 1 in ${destLabel}`;
  const clocks = useMemo(
    () =>
      getCallWindowStatus(
        homeTimezone,
        destinationTimezone,
        new Date(clockTick),
        callWindowStartHour,
        callWindowEndHour,
      ),
    [callWindowEndHour, callWindowStartHour, clockTick, destinationTimezone, homeTimezone],
  );
  const localHour = useMemo(() => {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: destinationTimezone,
        hour: '2-digit',
        hour12: false,
      }).formatToParts(new Date(clockTick));
      return Number(parts.find(p => p.type === 'hour')?.value ?? '12') % 24;
    } catch {
      return new Date(clockTick).getHours();
    }
  }, [clockTick, destinationTimezone]);
  const eveningPromptActive = isArrived && localHour >= 18;

  const peek = 104;
  const resting = useMemo(() => {
    const measured = coreHeight ? coreHeight + 68 : 344;
    return Math.min(Math.max(268, available - 175), Math.max(306, measured));
  }, [available, coreHeight]);

  const maxSheetHeight = Math.max(resting + 1, available - 8);
  const restingOffset = Math.max(0, maxSheetHeight - resting);
  const peekOffset = Math.max(restingOffset, maxSheetHeight - peek);
  const travelUp = Math.max(1, restingOffset);
  const travelDown = Math.max(1, peekOffset - restingOffset);
  const fullMapHeight = Math.max(260, available);

  const detentValue = useCallback((d: 'peek' | 'resting' | 'expanded') => {
    return d === 'expanded' ? 1 : d === 'peek' ? -1 : 0;
  }, []);

  const snapTo = useCallback(
    (target: 'peek' | 'resting' | 'expanded') => {
      setSheetDetent(target);
      if (target !== 'expanded') {
        scrollRef.current?.scrollTo({ y: 0, animated: false });
        scrollY.current = 0;
      }
      animating.current = true;
      Animated.spring(progress, {
        toValue: detentValue(target),
        overshootClamping: true,
        useNativeDriver: true,
      }).start(() => {
        animating.current = false;
      });
    },
    [detentValue, progress],
  );

  const snap = useCallback(
    (open: boolean) => snapTo(open ? 'expanded' : 'resting'),
    [snapTo],
  );

  const mapDyToProgress = useCallback(
    (startVal: number, dy: number) => {
      const startPx =
        startVal >= 0
          ? restingOffset * (1 - startVal)
          : restingOffset + travelDown * -startVal;
      const nextPx = Math.max(0, Math.min(peekOffset, startPx + dy));
      if (nextPx <= restingOffset) {
        return 1 - nextPx / travelUp;
      }
      return -((nextPx - restingOffset) / travelDown);
    },
    [peekOffset, restingOffset, travelDown, travelUp],
  );

  const pickReleaseDetent = useCallback(
    (endVal: number, dy: number, vy: number): 'peek' | 'resting' | 'expanded' => {
      if (Math.abs(vy) > 0.55 || Math.abs(dy) > 48) {
        if (dy < 0) {
          return dragStart.current < -0.35 ? 'resting' : 'expanded';
        }
        return dragStart.current > 0.35 ? 'resting' : 'peek';
      }
      if (endVal > 0.45) return 'expanded';
      if (endVal < -0.45) return 'peek';
      return 'resting';
    },
    [],
  );

  const grabDrag = useMemo(
    () =>
      // Gesture callbacks only read refs after a touch begins.
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          dragStart.current = detentValue(sheetDetent);
          if (animating.current) {
            progress.stopAnimation(value => {
              dragStart.current = value;
            });
          }
        },
        onPanResponderMove: (_, { dy }) => {
          if (Math.abs(dy) < 3) return;
          progress.setValue(mapDyToProgress(dragStart.current, dy));
        },
        onPanResponderRelease: (_, { dy, vy }) => {
          if (Math.abs(dy) < 5) {
            snapTo(sheetDetent === 'resting' ? 'expanded' : 'resting');
          } else {
            const endVal = mapDyToProgress(dragStart.current, dy);
            snapTo(pickReleaseDetent(endVal, dy, vy));
          }
        },
        onPanResponderTerminate: () => snapTo(sheetDetent),
      }),
    [detentValue, mapDyToProgress, pickReleaseDetent, progress, sheetDetent, snapTo],
  );

  const sheetDrag = useMemo(
    () =>
      // Gesture callbacks only read refs after a touch begins.
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => {
          const vertical = Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.25;
          if (!vertical) return false;
          if (sheetDetent === 'expanded') return dy > 0 && scrollY.current <= 2;
          return true;
        },
        onPanResponderGrant: () => {
          dragStart.current = detentValue(sheetDetent);
          if (animating.current) {
            progress.stopAnimation(value => {
              dragStart.current = value;
            });
          }
        },
        onPanResponderMove: (_, { dy }) => {
          progress.setValue(mapDyToProgress(dragStart.current, dy));
        },
        onPanResponderRelease: (_, { dy, vy }) => {
          if (Math.abs(dy) < 12 && Math.abs(vy) < 0.25) {
            snapTo(sheetDetent);
            return;
          }
          const endVal = mapDyToProgress(dragStart.current, dy);
          snapTo(pickReleaseDetent(endVal, dy, vy));
        },
        onPanResponderTerminate: () => snapTo(sheetDetent),
      }),
    [detentValue, mapDyToProgress, pickReleaseDetent, progress, sheetDetent, snapTo],
  );

  const openStayDirections = () => {
    const target =
      stayPlace.latitude && stayPlace.longitude
        ? `${stayPlace.latitude},${stayPlace.longitude}`
        : stayPlace.address || stayPlace.name;
    void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(target)}`);
  };

  const sheetTranslateY = progress.interpolate({
    inputRange: [-1, 0, 1],
    outputRange: [peekOffset, restingOffset, 0],
  });

  // Hide real GPS dot when previewing a far-away destination (e.g. Lisbon while in India)
  // so the map stays focused on the city instead of zooming across continents.
  const localUserLocation = useMemo<Coordinate | null>(() => {
    if (!userLocation) return null;
    if (!isArrived) return userLocation;
    const dLat = Math.abs(userLocation[1] - destinationPlace.latitude);
    const dLng = Math.abs(userLocation[0] - destinationPlace.longitude);
    return dLat < 1.5 && dLng < 1.5 ? userLocation : null;
  }, [destinationPlace.latitude, destinationPlace.longitude, isArrived, userLocation]);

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
          activeStopLabel={activeStop.mapLabel}
          stopIndex={stopIndex}
          height={fullMapHeight}
          originCoord={isArrived ? null : [originPlace.longitude, originPlace.latitude]}
          destinationCoord={isArrived ? null : [destinationPlace.longitude, destinationPlace.latitude]}
          userLocation={localUserLocation}
          stopMarkers={stopMarkers}
          routePoints={isArrived ? null : routePoints}
          bottomOffset={sheetDetent === 'peek' ? peek + 14 : resting + 12}
          offlineBadgeLabel={
            isOffline
              ? offlineSaved
                ? 'Offline · Saved pack ready'
                : 'Offline · Limited data'
              : null
          }
          onNeedHand={() => router.push('/travel-help')}
        />

        <Animated.View
          {...sheetDrag.panHandlers}
          style={[
            styles.sheet,
            {
              height: maxSheetHeight,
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
                {expanded ? 'Show map' : isArrived ? 'Checklist & offline kit' : 'Stops & offline kit'}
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
              <Text style={styles.headline}>{dayHeadline}</Text>

              {isArrived ? (
                <>
                  <Pressable
                    onPress={() => router.push('/travel-stay')}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.nextStopCard, pressed && { opacity: 0.78 }]}
                  >
                    <View style={[styles.stopIconCircle, { backgroundColor: palette.mist }]}>
                      <TravelGlyph name="home" tint={palette.mistInk} size={18} />
                    </View>
                    <View style={styles.stopCopy}>
                      <Text style={styles.stopEyebrow}>
                        {eveningPromptActive ? 'GET HOME SAFE' : 'GO TO MY STAY'}
                      </Text>
                      <Strong style={styles.stopStatus}>{stayPlace.name}</Strong>
                    </View>
                    <Text style={[styles.etaText, { color: palette.accent }]}>Start →</Text>
                  </Pressable>

                  {isAbroad ? (
                    <Pressable
                      onPress={() => setTimesOpen(true)}
                      accessibilityRole="button"
                      accessibilityLabel="Edit calling window"
                      style={({ pressed }) => [styles.clockCard, pressed && { opacity: 0.8 }]}
                    >
                      <View style={styles.clockRow}>
                        <View style={styles.clockCell}>
                          <Text numberOfLines={1} style={styles.clockLabel}>{destLabel}</Text>
                          <Strong style={styles.clockTime}>{clocks.localTime}</Strong>
                        </View>
                        <View style={styles.clockDivider} />
                        <View style={styles.clockCell}>
                          <Text numberOfLines={1} style={styles.clockLabel}>
                            Home · {clocks.shortOffsetLabel}
                          </Text>
                          <Strong style={styles.clockTime}>{clocks.homeTime}</Strong>
                        </View>
                        <Icon name="chevron-forward" size={15} tint={color.muted} />
                      </View>
                      <View style={styles.clockStatusRow}>
                        <View
                          style={[
                            styles.clockStatusDot,
                            { backgroundColor: clocks.goodTime ? '#1F8A68' : '#B7A9BA' },
                          ]}
                        />
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.clockStatusText,
                            { color: clocks.goodTime ? '#1F6E56' : color.muted },
                          ]}
                        >
                          {clocks.statusLabel} · {clocks.homeWindowLabel} home
                        </Text>
                      </View>
                    </Pressable>
                  ) : null}

                  {isAbroad ? (
                    <View style={styles.abroadGrid}>
                      <Pressable
                        onPress={() => router.push('/travel-local-help')}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.abroadTile, pressed && { opacity: 0.78 }]}
                      >
                        <View style={[styles.abroadIcon, { backgroundColor: palette.mist }]}>
                          <TravelGlyph name="phone" tint={palette.mistInk} size={16} />
                        </View>
                        <View style={styles.abroadCopy}>
                          <Strong style={styles.toolLabel}>Local help</Strong>
                          <Text style={styles.abroadSub}>Call {countryPack.emergencyNumber}</Text>
                        </View>
                      </Pressable>

                      <Pressable
                        onPress={() => router.push('/travel-local-help')}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.abroadTile, pressed && { opacity: 0.78 }]}
                      >
                        <View style={[styles.abroadIcon, { backgroundColor: palette.mist }]}>
                          <TravelGlyph name="home" tint={palette.mistInk} size={16} />
                        </View>
                        <View style={styles.abroadCopy}>
                          <Strong style={styles.toolLabel}>Embassy</Strong>
                          <Text style={styles.abroadSub} numberOfLines={1}>
                            {countryPack.embassy ? 'Hours & call' : 'Consulate info'}
                          </Text>
                        </View>
                      </Pressable>

                      <Pressable
                        onPress={() => router.push('/travel-phrases')}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.abroadTile, pressed && { opacity: 0.78 }]}
                      >
                        <View style={[styles.abroadIcon, { backgroundColor: palette.mist }]}>
                          <Icon name="message-outline" tint={palette.mistInk} size={15} />
                        </View>
                        <View style={styles.abroadCopy}>
                          <Strong style={styles.toolLabel}>Say it</Strong>
                          <Text style={styles.abroadSub}>{countryPack.languageName}</Text>
                        </View>
                      </Pressable>

                      <Pressable
                        onPress={() => router.push('/travel-places')}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.abroadTile, pressed && { opacity: 0.78 }]}
                      >
                        <View style={[styles.abroadIcon, { backgroundColor: palette.mist }]}>
                          <TravelGlyph name="pin" tint={palette.mistInk} size={16} />
                        </View>
                        <View style={styles.abroadCopy}>
                          <Strong style={styles.toolLabel}>My places</Strong>
                          <Text style={styles.abroadSub} numberOfLines={1}>
                            {stayPlace.name}
                          </Text>
                        </View>
                      </Pressable>
                    </View>
                  ) : (
                    <View style={styles.toolsRow}>
                      <Pressable
                        onPress={() => router.push('/travel-places')}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.toolBtn, pressed && { opacity: 0.75 }]}
                      >
                        <TravelGlyph name="home" tint={color.ink} size={18} />
                        <Strong style={styles.toolLabel}>My places</Strong>
                      </Pressable>

                      <Pressable
                        onPress={() => router.push('/travel-local-help')}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.toolBtn, pressed && { opacity: 0.75 }]}
                      >
                        <TravelGlyph name="phone" tint={color.ink} size={18} />
                        <Strong style={styles.toolLabel}>Local help</Strong>
                      </Pressable>

                      <Pressable
                        onPress={() =>
                          router.push({ pathname: '/travel-nearby', params: { category: 'all' } })
                        }
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.toolBtn, pressed && { opacity: 0.75 }]}
                      >
                        <TravelGlyph name="pin" tint={color.ink} size={18} />
                        <Strong style={styles.toolLabel}>Nearby</Strong>
                      </Pressable>
                    </View>
                  )}
                </>
              ) : (
                <>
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
                </>
              )}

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
                  <Quiet style={styles.circleSub}>
                    {isOffline
                      ? 'Offline · Messages send when signal returns'
                      : `Trip updates only · ${audience.countLabel}`}
                  </Quiet>
                </View>
                <View style={[styles.managePill, { backgroundColor: palette.mist }]}>
                  <Text style={[styles.manageText, { color: palette.mistInk }]}>MANAGE</Text>
                </View>
              </Pressable>
            </View>

            <View style={styles.drawerSection}>
              {!isArrived ? (
                <Pressable
                  onPress={() => router.push('/travel-city-arrival')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.arrivedPromptRow, pressed && { opacity: 0.78 }]}
                >
                  <View style={[styles.stopIconCircle, { backgroundColor: palette.mist }]}>
                    <TravelGlyph name="check" tint={palette.mistInk} size={16} />
                  </View>
                  <View style={styles.stopCopy}>
                    <Strong style={{ fontSize: 14 }}>Reached {destLabel}?</Strong>
                    <Quiet style={{ fontSize: 12.5 }}>
                      Switch to your on-the-ground stay &amp; local help
                    </Quiet>
                  </View>
                  <Icon name="chevron-forward" tint={color.ink} size={16} />
                </Pressable>
              ) : null}

              <Pressable
                onPress={() => setPostcardOpen(true)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.arrivedPromptRow, pressed && { opacity: 0.78 }]}
              >
                <View style={[styles.stopIconCircle, { backgroundColor: palette.mist }]}>
                  <TravelGlyph name="camera" tint={palette.mistInk} size={16} />
                </View>
                <View style={styles.stopCopy}>
                  <Strong style={{ fontSize: 14 }}>Send a postcard</Strong>
                  <Quiet style={{ fontSize: 12.5 }}>
                    Share a moment, short line or snapshot with your circle
                  </Quiet>
                </View>
                <Icon name="chevron-forward" tint={color.ink} size={16} />
              </Pressable>

              <Pressable
                onPress={() => setTimesOpen(true)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.arrivedPromptRow, pressed && { opacity: 0.78 }]}
              >
                <View style={[styles.stopIconCircle, { backgroundColor: palette.mist }]}>
                  <TravelGlyph name="rest" tint={palette.mistInk} size={16} />
                </View>
                <View style={styles.stopCopy}>
                  <Strong style={{ fontSize: 14 }}>
                    {isAbroad ? 'Calling & “I’m OK” times' : 'Daily “I’m OK” reminder'}
                  </Strong>
                  <Quiet style={{ fontSize: 12.5 }}>
                    {dailyCheckinEnabled
                      ? `Reminder at ${formatClockLabel(dailyCheckinHour, 0)} · ${isAbroad ? clocks.homeWindowLabel + ' call window' : 'tap to edit'}`
                      : isAbroad
                        ? `Call window ${clocks.homeWindowLabel} home · reminder off`
                        : 'Optional calm daily reminder · off'}
                  </Quiet>
                </View>
                <View style={[styles.managePill, { backgroundColor: dailyCheckinEnabled ? '#E4F2ED' : palette.mist }]}>
                  <Text style={[styles.manageText, { color: dailyCheckinEnabled ? '#16745D' : palette.mistInk }]}>
                    {dailyCheckinEnabled ? formatClockLabel(dailyCheckinHour, 0) : 'EDIT'}
                  </Text>
                </View>
              </Pressable>

              <Pressable
                onPress={() => router.push('/travel-pocket-check')}
                accessibilityRole="button"
                style={({ pressed }) => [styles.arrivedPromptRow, pressed && { opacity: 0.78 }]}
              >
                <View style={[styles.stopIconCircle, { backgroundColor: palette.mist }]}>
                  <TravelGlyph name="check" tint={palette.mistInk} size={16} />
                </View>
                <View style={styles.stopCopy}>
                  <Strong style={{ fontSize: 14 }}>Pocket check</Strong>
                  <Quiet style={{ fontSize: 12.5 }}>
                    Passport, keys, charger &amp; everyday essentials
                  </Quiet>
                </View>
                <Icon name="chevron-forward" tint={color.ink} size={16} />
              </Pressable>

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

      {timesOpen ? (
        <TravelTimesSheet visible onClose={() => setTimesOpen(false)} />
      ) : null}

      {postcardOpen ? (
        <TravelPostcardSheet visible onClose={() => setPostcardOpen(false)} />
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
  clockCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 8,
  },
  clockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  clockCell: { flex: 1, minWidth: 0, gap: 1 },
  clockLabel: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 11.5,
    color: color.muted,
  },
  clockTime: { fontSize: 16.5, letterSpacing: -0.3 },
  clockDivider: {
    width: 1,
    height: 30,
    backgroundColor: color.line,
  },
  clockStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 7,
    borderTopWidth: 1,
    borderColor: 'rgba(231, 220, 232, 0.7)',
  },
  clockStatusDot: { width: 6, height: 6, borderRadius: 3 },
  clockStatusText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 11.5,
  },
  abroadGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  abroadTile: {
    width: '48%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 15,
    paddingHorizontal: 11,
    paddingVertical: 11,
  },
  abroadIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  abroadCopy: { flex: 1, minWidth: 0, gap: 1 },
  abroadSub: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 11.5,
    color: color.muted,
  },
  arrivedPromptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 16,
    padding: 12,
    marginBottom: 4,
  },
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
