import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Linking,
  PanResponder,
  Platform,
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

import { s, sf } from '../../layout';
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
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (audienceOpen) { setAudienceOpen(false); return true; }
      if (timesOpen) { setTimesOpen(false); return true; }
      if (postcardOpen) { setPostcardOpen(false); return true; }
      if (sheetDetent === 'expanded') { setSheetDetent('resting'); return true; }
      void setTravelActive(false);
      return true;
    });
    return () => sub.remove();
  }, [audienceOpen, postcardOpen, setTravelActive, sheetDetent, timesOpen]);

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
        .filter(s => {
          if (typeof s.latitude !== 'number' || typeof s.longitude !== 'number') return false;
          if (!isArrived) return true;
          return (
            Math.abs(s.latitude - destinationPlace.latitude) < 1.5 &&
            Math.abs(s.longitude - destinationPlace.longitude) < 1.5
          );
        })
        .map((s, idx) => ({
          id: s.id,
          coordinate: [s.longitude as number, s.latitude as number] as Coordinate,
          selected: idx === stopIndex,
        })),
    [destinationPlace.latitude, destinationPlace.longitude, isArrived, stopIndex, stops],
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
              <Text maxFontSizeMultiplier={1.2} style={styles.handleCueText}>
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
              <Text maxFontSizeMultiplier={1.1} accessibilityRole="header" style={styles.headline}>{dayHeadline}</Text>
              {!(isArrived && isAbroad) ? (
                <Quiet style={styles.stageSubtitle}>
                  {isArrived ? `Local time · ${clocks.localTime}`
                    : `${activeStop.title} · ${activeStop.etaLabel}`}
                </Quiet>
              ) : null}
              {isArrived && isAbroad ? (
                <Pressable accessibilityRole="button" accessibilityLabel="View local and home times"
                  onPress={() => setTimesOpen(true)} style={styles.stageClock}>
                  <View style={styles.stageClockTop}>
                    <Text maxFontSizeMultiplier={1.1} numberOfLines={1} style={styles.stageClockText}>{destLabel} · {clocks.localTime}</Text>
                    <View style={styles.stageClockSep} />
                    <Text maxFontSizeMultiplier={1.1} numberOfLines={1} style={styles.stageClockText}>Home · {clocks.homeTime}</Text>
                    <Icon name="chevron-forward" tint={palette.mistInk} size={14} />
                  </View>
                  <View style={styles.stageClockStatus}>
                    <View
                      style={[
                        styles.clockStatusDot,
                        { backgroundColor: clocks.goodTime ? '#1F8A68' : '#B7A9BA' },
                      ]}
                    />
                    <Text maxFontSizeMultiplier={1.1}
                      numberOfLines={1}
                      style={[
                        styles.clockStatusText,
                        { color: clocks.goodTime ? '#1F6E56' : color.muted },
                      ]}>
                      {clocks.statusLabel} · {clocks.homeWindowLabel} home
                    </Text>
                  </View>
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button"
                onPress={() => router.push(isArrived ? '/travel-stay' : '/travel-arrival')}
                style={({ pressed }) => [styles.stagePrimary, { backgroundColor: palette.accent }, pressed && { opacity: 0.8 }]}>
                <TravelGlyph name={isArrived ? 'home' : 'check'} tint={color.white} size={19} />
                <Text maxFontSizeMultiplier={1.12} style={styles.stagePrimaryText}>
                  {isArrived
                    ? eveningPromptActive
                      ? 'Get home safe'
                      : 'Go to my stay'
                    : 'I’ve reached this stop'}
                </Text>
                <Icon name="arrow-forward" tint={color.white} size={18} />
              </Pressable>
              <View style={styles.stageActions}>
                {isArrived ? (
                  isAbroad ? (
                    <>
                      <Pressable accessibilityRole="button" onPress={() => router.push('/travel-local-help')}
                        style={({ pressed }) => [styles.stageAction, pressed && { opacity: 0.75 }]}>
                        <TravelGlyph name="phone" tint={palette.mistInk} size={18} />
                        <Strong style={styles.stageActionText}>Local help</Strong>
                      </Pressable>
                      <Pressable accessibilityRole="button" onPress={() => router.push('/travel-local-help')}
                        style={({ pressed }) => [styles.stageAction, pressed && { opacity: 0.75 }]}>
                        <TravelGlyph name="home" tint={palette.mistInk} size={18} />
                        <Strong style={styles.stageActionText}>Embassy</Strong>
                      </Pressable>
                      <Pressable accessibilityRole="button" onPress={() => router.push('/travel-phrases')}
                        style={({ pressed }) => [styles.stageAction, pressed && { opacity: 0.75 }]}>
                        <Icon name="message-outline" tint={palette.mistInk} size={18} />
                        <Strong style={styles.stageActionText}>Say it</Strong>
                      </Pressable>
                    </>
                  ) : (
                    <>
                      <Pressable accessibilityRole="button" onPress={() => router.push('/travel-places')}
                        style={({ pressed }) => [styles.stageAction, pressed && { opacity: 0.75 }]}>
                        <TravelGlyph name="home" tint={palette.mistInk} size={18} />
                        <Strong style={styles.stageActionText}>My places</Strong>
                      </Pressable>
                      <Pressable accessibilityRole="button" onPress={() => router.push('/travel-local-help')}
                        style={({ pressed }) => [styles.stageAction, pressed && { opacity: 0.75 }]}>
                        <TravelGlyph name="phone" tint={palette.mistInk} size={18} />
                        <Strong style={styles.stageActionText}>Local help</Strong>
                      </Pressable>
                      <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/travel-nearby', params: { category: 'all' } })}
                        style={({ pressed }) => [styles.stageAction, pressed && { opacity: 0.75 }]}>
                        <TravelGlyph name="pin" tint={palette.mistInk} size={18} />
                        <Strong style={styles.stageActionText}>Nearby</Strong>
                      </Pressable>
                    </>
                  )
                ) : (
                  <>
                    <Pressable accessibilityRole="button" onPress={() => router.push('/travel-disruption')}
                      style={({ pressed }) => [styles.stageAction, pressed && { opacity: 0.75 }]}>
                      <TravelGlyph name="fuel" tint={palette.mistInk} size={18} />
                      <Strong style={styles.stageActionText}>Fuel</Strong>
                    </Pressable>
                    <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/travel-nearby', params: { category: 'food' } })}
                      style={({ pressed }) => [styles.stageAction, pressed && { opacity: 0.75 }]}>
                      <TravelGlyph name="food" tint={palette.mistInk} size={18} />
                      <Strong style={styles.stageActionText}>Food</Strong>
                    </Pressable>
                    <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/travel-nearby', params: { category: 'rest' } })}
                      style={({ pressed }) => [styles.stageAction, pressed && { opacity: 0.75 }]}>
                      <TravelGlyph name="rest" tint={palette.mistInk} size={18} />
                      <Strong style={styles.stageActionText}>Rest</Strong>
                    </Pressable>
                  </>
                )}
              </View>
              <Pressable accessibilityRole="button" onPress={() => setAudienceOpen(true)}
                style={({ pressed }) => [styles.circleLine, pressed && { opacity: 0.78 }]}>
                {audience.names.length ? <AvatarStack names={audience.names} size={30} /> :
                  <View style={[styles.emptyAvatarBadge, { backgroundColor: palette.mist }]}>
                    <Icon name="people-outline" tint={palette.mistInk} size={16} />
                  </View>}
                <View style={styles.circleCopy}>
                  <Strong style={styles.circleTitle}>{audience.title}</Strong>
                  <Quiet style={styles.circleSub}>{isOffline ? 'Offline · Updates wait for signal' :
                    audience.peopleCount ? 'Trip updates · Manage sharing' : 'Choose who gets updates'}</Quiet>
                </View>
                <Icon name="chevron-forward" tint={palette.mistInk} size={17} />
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
                        <Text maxFontSizeMultiplier={1.2}
                          style={[
                            styles.stepNumText,
                            { color: isCurrent ? color.white : palette.mistInk },
                          ]}>
                          {idx + 1}
                        </Text>
                      </View>
                      <View style={styles.stopRowCopy}>
                        <Strong style={styles.stopRowTitle}>{stop.title}</Strong>
                        <Quiet style={styles.stopRowSub}>{stop.statusLine}</Quiet>
                      </View>
                      <Text maxFontSizeMultiplier={1.1}
                        style={[
                          styles.stopRowEta,
                          { color: stop.arrived_at ? '#16745D' : isCurrent ? palette.accent : color.muted },
                        ]}>
                        {stop.arrived_at ? 'Arrived ✓' : stop.etaLabel}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>


              <View style={styles.sectionDivider} />
              <Text maxFontSizeMultiplier={1.2} style={styles.essentialsHeading}>Trip essentials</Text>
              {([
                { label: 'My places', detail: stayPlace.name, route: '/travel-places', glyph: 'home' },
                { label: 'Trip docs', detail: 'Documents on this phone', route: '/travel-docs', glyph: 'lock' },
                { label: 'Pocket check', detail: 'Keys, charger and travel essentials', route: '/travel-pocket-check', glyph: 'check' },
                { label: 'Offline kit', detail: offlineSaved ? 'Saved on device' : 'Save for offline', route: '/travel-offline', glyph: 'signal' },
              ] as const).map(item => (
                <Pressable key={item.label} accessibilityRole="button" onPress={() => router.push(item.route)}
                  style={({ pressed }) => [styles.arrivedPromptRow, pressed && { opacity: 0.78 }]}>
                  <View style={[styles.stopIconCircle, { backgroundColor: palette.mist }]}>
                    <TravelGlyph name={item.glyph} tint={palette.mistInk} size={16} />
                  </View>
                  <View style={styles.stopCopy}>
                    <Strong>{item.label}</Strong><Quiet style={{ fontSize: 12.5 }}>{item.detail}</Quiet>
                  </View>
                  <Icon name="chevron-forward" tint={color.muted} size={16} />
                </Pressable>
              ))}
              <View style={styles.sectionDivider} />
              <Text maxFontSizeMultiplier={1.2} style={styles.essentialsHeading}>Sharing &amp; reminders</Text>
              {([
                { label: 'Trip sharing', detail: audience.title, glyph: 'route', action: () => setAudienceOpen(true) },
                { label: 'Calling & “I’m OK” times', detail: dailyCheckinEnabled ? `Reminder at ${formatClockLabel(dailyCheckinHour, 0)}` : 'Daily reminder off', glyph: 'rest', action: () => setTimesOpen(true) },
                { label: 'Send a postcard', detail: 'Share a moment with your circle', glyph: 'camera', action: () => setPostcardOpen(true) },
              ] as const).map(item => (
                <Pressable key={item.label} accessibilityRole="button" onPress={item.action}
                  style={({ pressed }) => [styles.arrivedPromptRow, pressed && { opacity: 0.78 }]}>
                  <View style={[styles.stopIconCircle, { backgroundColor: palette.mist }]}>
                    <TravelGlyph name={item.glyph} tint={palette.mistInk} size={16} />
                  </View>
                  <View style={styles.stopCopy}>
                    <Strong>{item.label}</Strong><Quiet style={{ fontSize: 12.5 }}>{item.detail}</Quiet>
                  </View>
                  <Icon name="chevron-forward" tint={color.muted} size={16} />
                </Pressable>
              ))}
              <View style={styles.sectionDivider} />
              <Pressable accessibilityRole="button" onPress={openStayDirections} style={styles.editTripRow}>
                <TravelGlyph name="navigation" tint={palette.mistInk} size={16} />
                <Strong style={styles.editTripText}>Directions to my stay</Strong>
                <Icon name="chevron-forward" tint={color.muted} size={15} />
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => router.push('/travel-prepare')} style={styles.editTripRow}>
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
  stageClock: { gap: s(6), paddingHorizontal: s(13), paddingVertical: s(10), borderRadius: s(14), backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: color.line },
  stageClockTop: { flexDirection: 'row', alignItems: 'center', gap: s(10) },
  stageClockSep: { width: 1, height: s(14), backgroundColor: color.line },
  stageClockStatus: { flexDirection: 'row', alignItems: 'center', gap: s(6), paddingTop: s(6), borderTopWidth: 1, borderColor: 'rgba(231, 220, 232, 0.7)' },
  stageClockText: { flex: 1, fontFamily: 'DMSans_700Bold', color: color.ink, fontSize: sf(12.5) },
  stageBadge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: s(7), paddingHorizontal: s(10), paddingVertical: s(5), borderRadius: s(20), backgroundColor: '#EEE7F7' },
  stageDot: { width: s(7), height: s(7), borderRadius: s(4) },
  stageLabel: { fontFamily: 'DMSans_700Bold', fontSize: sf(12) },
  stageSubtitle: { fontSize: sf(14), lineHeight: sf(20) },
  stagePrimary: { minHeight: s(50), borderRadius: s(16), paddingHorizontal: s(15), flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(9) },
  stagePrimaryText: { color: color.white, fontFamily: 'DMSans_700Bold', fontSize: sf(15), flexShrink: 1 },
  stageActions: { flexDirection: 'row', gap: s(9) },
  stageAction: { flex: 1, minHeight: s(62), borderWidth: 1, borderColor: color.line, borderRadius: s(14), backgroundColor: '#FFFCFA', alignItems: 'center', justifyContent: 'center', gap: s(4), paddingHorizontal: s(4) },
  stageActionText: { fontSize: sf(13), flexShrink: 1 },
  essentialsHeading: { fontFamily: 'PlayfairDisplay_700Bold', color: color.ink, fontSize: sf(22), marginTop: 2 },
  sectionDivider: { height: 1, backgroundColor: color.line, marginVertical: s(10) },
  page: { flex: 1, backgroundColor: color.paper },
  stage: { flex: 1, position: 'relative', overflow: 'hidden' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: color.paper,
    borderTopLeftRadius: s(28),
    borderTopRightRadius: s(28),
    borderTopWidth: 1,
    borderColor: 'rgba(231, 220, 232, 0.9)',
    paddingHorizontal: s(22),
    boxShadow: '0 -10px 26px rgba(48, 19, 51, 0.08)',
    overflow: 'hidden',
  },
  grab: {
    marginHorizontal: s(-22),
    paddingTop: s(10),
    paddingBottom: s(8),
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(5),
  },
  handle: {
    width: s(40),
    height: s(4),
    borderRadius: 2,
    backgroundColor: '#DDD1E5',
  },
  handleCueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
  },
  handleCueText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    color: color.muted,
    letterSpacing: 0.3,
  },
  sheetScrollContent: {
    paddingBottom: s(24),
    gap: s(16),
  },
  coreBlock: {
    gap: s(12),
  },
  dayTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(10),
  },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(31),
    lineHeight: sf(35),
    letterSpacing: -0.9,
    color: color.ink,
    flex: 1,
  },
  weatherPill: {
    paddingHorizontal: s(12),
    paddingVertical: s(7),
    borderRadius: 999,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
  },
  weatherText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12),
    color: color.ink,
  },
  nextStopCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(11),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(18),
    padding: s(13),
  },
  stopIconCircle: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopCopy: { flex: 1, minWidth: 0, gap: 2 },
  stopEyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    letterSpacing: 0.4,
    color: color.muted,
  },
  stopStatus: { fontSize: sf(15) },
  etaText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(13.5),
  },
  toolsRow: {
    flexDirection: 'row',
    gap: s(8),
  },
  toolBtn: {
    flex: 1,
    minHeight: s(62),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(15),
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(5),
    paddingVertical: s(10),
  },
  toolLabel: { fontSize: sf(13) },
  clockCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(16),
    paddingHorizontal: s(14),
    paddingVertical: s(11),
    gap: s(8),
  },
  clockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
  },
  clockCell: { flex: 1, minWidth: 0, gap: 1 },
  clockLabel: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(11.5),
    color: color.muted,
  },
  clockTime: { fontSize: sf(16.5), letterSpacing: -0.3 },
  clockDivider: {
    width: 1,
    height: s(30),
    backgroundColor: color.line,
  },
  clockStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingTop: s(7),
    borderTopWidth: 1,
    borderColor: 'rgba(231, 220, 232, 0.7)',
  },
  clockStatusDot: { width: s(6), height: s(6), borderRadius: s(3) },
  clockStatusText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
  },
  abroadGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(8),
  },
  abroadTile: {
    width: '48%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(9),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(15),
    paddingHorizontal: s(11),
    paddingVertical: s(11),
  },
  abroadIcon: {
    width: s(32),
    height: s(32),
    borderRadius: s(16),
    alignItems: 'center',
    justifyContent: 'center',
  },
  abroadCopy: { flex: 1, minWidth: 0, gap: 1 },
  abroadSub: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(11.5),
    color: color.muted,
  },
  arrivedPromptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(11),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(16),
    padding: s(12),
    marginBottom: s(4),
  },
  circleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    paddingTop: s(11),
    borderTopWidth: 1,
    borderColor: color.line,
  },
  circleCopy: { flex: 1, minWidth: 0 },
  circleTitle: { fontSize: sf(13.5) },
  circleSub: { fontSize: sf(11.5), lineHeight: sf(16) },
  managePill: {
    paddingHorizontal: s(11),
    paddingVertical: s(6),
    borderRadius: 999,
  },
  manageText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 0.4,
  },
  emptyAvatarBadge: {
    width: s(30),
    height: s(30),
    borderRadius: s(15),
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerSection: {
    gap: s(11),
    paddingTop: s(12),
    borderTopWidth: 1,
    borderColor: color.line,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  drawerTitle: { fontSize: sf(13.5) },
  drawerMeta: { fontSize: sf(11.5) },
  stopList: { gap: s(8) },
  stopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(15),
    paddingHorizontal: s(12),
    paddingVertical: s(10),
  },
  stepNum: {
    width: s(26),
    height: s(26),
    borderRadius: s(13),
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12),
  },
  stopRowCopy: { flex: 1, minWidth: 0, gap: 1 },
  stopRowTitle: { fontSize: sf(14) },
  stopRowSub: { fontSize: sf(12), lineHeight: sf(16) },
  stopRowEta: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12.5),
  },
  essentialsRow: {
    flexDirection: 'row',
    gap: s(8),
  },
  essentialCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(14),
    paddingHorizontal: s(11),
    paddingVertical: s(11),
  },
  essentialCopy: { flex: 1, minWidth: 0 },
  essentialTitle: { fontSize: sf(13) },
  essentialSub: { fontSize: sf(11.5), lineHeight: sf(15) },
  essentialSubText: {
    fontFamily: 'DMSans_400Regular',
    color: color.muted,
    fontSize: sf(11.5),
    lineHeight: sf(15),
  },
  editTripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(14),
    paddingHorizontal: s(13),
    paddingVertical: s(12),
  },
  editTripText: { flex: 1, fontSize: sf(13.5) },
});
