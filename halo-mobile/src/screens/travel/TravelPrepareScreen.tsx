import { useEffect, useState } from 'react';
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import type {
  TravelSafePlaceRecord,
  TravelTripScope,
  TravelTripStopRecord,
} from '../../api';
import { PlacePicker, type JourneyStop } from '../../components/PlacePicker';
import { TravelAudienceSheet } from '../../components/TravelAudienceSheet';
import {
  MiniTripMap,
  TravelGlyph,
  TravelHeader,
  TravelPrimaryButton,
} from '../../components/TravelChrome';
import { AvatarStack, Icon, Notice, Quiet, Strong, color } from '../../components/ui';
import { getCallWindowStatus, getCountryPack } from '../../country-packs';
import { directions, type Coordinate } from '../../directions';
import { jaipurTripSeed } from '../../travel-data';
import {
  buildDefaultJaipurTripInput,
  buildDefaultLisbonTripInput,
  useTravelAudience,
  useTravelMode,
} from '../../travel-mode';

import { s, sf } from '../../layout';
const DURATION_OPTIONS = [1, 2, 3, 5, 7] as const;

function formatDateBadge(iso: string, includeTime = false) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const datePart = date.toLocaleDateString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  if (!includeTime) return datePart;
  const timePart = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `${datePart} · ${timePart}`;
}

function formatDurationLabel(minutes: number | null) {
  if (!minutes || minutes <= 0) return jaipurTripSeed.destinationSubtitle;
  if (minutes < 60) return `About ${minutes} min`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `About ${hrs} hr ${mins} min` : `About ${hrs} hr`;
}

export function TravelPrepareScreen() {
  const { activeTrip } = useTravelMode();
  return <TravelPrepareForm key={activeTrip?.id ?? 'new'} />;
}

function TravelPrepareForm() {
  const router = useRouter();
  const {
    palette,
    offlineSaved,
    prepared,
    activeTrip,
    tripScope: initialScope,
    tripPhase: initialPhase,
    countryCode: initialCountryCode,
    homeTimezone: initialHomeTimezone,
    destinationTimezone: initialDestTimezone,
    safePlaces: initialSafePlaces,
    pocketChecklist,
    originPlace: initialOrigin,
    destinationPlace: initialDestination,
    stayPlace: initialStay,
    stops: initialStops,
    routePoints: contextRoutePoints,
    routeMinutes: contextRouteMinutes,
    saveTripPlan,
    endActiveTrip,
    syncBusy,
    syncError,
  } = useTravelMode();
  const { audience } = useTravelAudience();

  const [scope, setScope] = useState<TravelTripScope>(initialScope);
  const [alreadyThere, setAlreadyThere] = useState<boolean>(initialPhase === 'arrived');
  const [countryCode, setCountryCode] = useState<string>(initialCountryCode);
  const [homeTimezone] = useState<string>(initialHomeTimezone);
  const [destinationTimezone, setDestinationTimezone] = useState<string>(initialDestTimezone);
  const [safePlaces, setSafePlaces] = useState<TravelSafePlaceRecord[]>(initialSafePlaces);
  const [originPlace, setOriginPlace] = useState(initialOrigin);
  const [destinationPlace, setDestinationPlace] = useState(initialDestination);
  const [stayPlace, setStayPlace] = useState(initialStay);
  const [stops, setStops] = useState<TravelTripStopRecord[]>(() =>
    initialStops.map(s => ({
      id: s.id,
      title: s.title,
      address: s.address,
      latitude: s.latitude,
      longitude: s.longitude,
      eta_minutes: s.eta_minutes,
      arrived_at: s.arrived_at,
    })),
  );
  const [leavingOffsetDays, setLeavingOffsetDays] = useState<0 | 1>(0);
  const [durationIdx, setDurationIdx] = useState(2); // 3 days default
  const [saveOffline, setSaveOffline] = useState(offlineSaved);
  const [audienceOpen, setAudienceOpen] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<'from' | 'to' | 'stay' | 'add-stop' | null>(null);
  const [previewRoute, setPreviewRoute] = useState<Coordinate[] | null>(null);
  const [previewMinutes, setPreviewMinutes] = useState<number | null>(null);

  const matchesContextRoute =
    originPlace.latitude === initialOrigin.latitude &&
    originPlace.longitude === initialOrigin.longitude &&
    destinationPlace.latitude === initialDestination.latitude &&
    destinationPlace.longitude === initialDestination.longitude;

  useEffect(() => {
    if (matchesContextRoute && contextRoutePoints?.length) {
      return;
    }
    const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim();
    if (!token) return;
    const start: Coordinate = [originPlace.longitude, originPlace.latitude];
    const end: Coordinate = [destinationPlace.longitude, destinationPlace.latitude];
    if (start[0] === end[0] && start[1] === end[1]) return;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    let active = true;
    void directions(start, end, false, controller.signal)
      .then(result => {
        if (active) {
          setPreviewRoute(result.points);
          setPreviewMinutes(result.minutes);
        }
      })
      .catch(() => {
        if (active) {
          setPreviewRoute(null);
          setPreviewMinutes(null);
        }
      })
      .finally(() => clearTimeout(timer));

    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    contextRoutePoints,
    destinationPlace.latitude,
    destinationPlace.longitude,
    matchesContextRoute,
    originPlace.latitude,
    originPlace.longitude,
  ]);

  const displayedRoute = matchesContextRoute && contextRoutePoints?.length ? contextRoutePoints : previewRoute;
  const displayedMinutes = matchesContextRoute && contextRouteMinutes ? contextRouteMinutes : previewMinutes;

  const leavingDate = (() => {
    const base = new Date();
    if (leavingOffsetDays === 1) {
      base.setDate(base.getDate() + 1);
      base.setHours(8, 0, 0, 0);
    }
    return base;
  })();
  const durationDays = DURATION_OPTIONS[durationIdx] ?? 3;
  const returningDate = new Date(leavingDate.getTime() + durationDays * 24 * 60 * 60 * 1000);

  const handleChoosePlace = (chosen: JourneyStop) => {
    const place = chosen.place ?? {
      name: chosen.label,
      address: chosen.label,
      latitude: destinationPlace.latitude,
      longitude: destinationPlace.longitude,
    };
    const named = { ...place, name: chosen.label };
    if (pickerTarget === 'from') {
      setOriginPlace(named);
    } else if (pickerTarget === 'to') {
      setDestinationPlace(named);
      if (stops.length === 0 || stops.every(s => s.id === 'hawa-mahal' || s.id === 'amber-fort' || s.id === 'hotel-pearl')) {
        setStops([
          {
            id: `dest-${Date.now()}`,
            title: named.name,
            address: named.address,
            latitude: named.latitude,
            longitude: named.longitude,
            eta_minutes: previewMinutes ?? 25,
            arrived_at: null,
          },
        ]);
        setStayPlace(named);
      }
    } else if (pickerTarget === 'stay') {
      setStayPlace(named);
    } else if (pickerTarget === 'add-stop') {
      setStops(prev => [
        ...prev,
        {
          id: `stop-${Date.now()}`,
          title: named.name,
          address: named.address,
          latitude: named.latitude,
          longitude: named.longitude,
          eta_minutes: 20,
          arrived_at: null,
        },
      ]);
    }
    setPickerTarget(null);
  };

  useEffect(() => {
    if (Platform.OS !== 'android' || !pickerTarget) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setPickerTarget(null);
      return true;
    });
    return () => sub.remove();
  }, [pickerTarget]);

  if (pickerTarget) {
    return (
      <PlacePicker
        origin={pickerTarget === 'from'}
        onChoose={handleChoosePlace}
        onBack={() => setPickerTarget(null)}
      />
    );
  }

  const handleLoadJaipurPreset = () => {
    const preset = buildDefaultJaipurTripInput(audience.selectedCircleIds);
    setScope('city');
    setAlreadyThere(false);
    setCountryCode('IN');
    setDestinationTimezone('Asia/Kolkata');
    if (preset.origin_place) setOriginPlace(preset.origin_place);
    if (preset.destination_place) setDestinationPlace(preset.destination_place);
    if (preset.stay_place) setStayPlace(preset.stay_place);
    if (preset.safe_places) setSafePlaces(preset.safe_places);
    if (preset.stops) setStops(preset.stops);
    setLeavingOffsetDays(0);
    setDurationIdx(2);
  };

  const handleLoadLisbonPreset = () => {
    const preset = buildDefaultLisbonTripInput(audience.selectedCircleIds);
    setScope('abroad');
    setAlreadyThere(true);
    setCountryCode('PT');
    setDestinationTimezone('Europe/Lisbon');
    if (preset.origin_place) setOriginPlace(preset.origin_place);
    if (preset.destination_place) setDestinationPlace(preset.destination_place);
    if (preset.stay_place) setStayPlace(preset.stay_place);
    if (preset.safe_places) setSafePlaces(preset.safe_places);
    if (preset.stops) setStops(preset.stops);
    setLeavingOffsetDays(0);
    setDurationIdx(3);
  };

  const handleSelectScope = (nextScope: TravelTripScope) => {
    if (nextScope === scope) return;
    if (nextScope === 'abroad') {
      handleLoadLisbonPreset();
    } else {
      handleLoadJaipurPreset();
    }
  };

  const selectedCountry = getCountryPack(countryCode);
  const abroadMeta = getCallWindowStatus(homeTimezone, destinationTimezone);
  const nightsLabel = `${durationDays} ${durationDays === 1 ? 'night' : 'nights'}`;

  const handlePrepare = async () => {
    const phase = alreadyThere ? 'arrived' : 'transit';
    const nextSafePlaces: TravelSafePlaceRecord[] = safePlaces.some(p => p.kind === 'stay')
      ? safePlaces.map(p =>
          p.kind === 'stay'
            ? {
                ...p,
                label: stayPlace.name,
                address: stayPlace.address,
                latitude: stayPlace.latitude,
                longitude: stayPlace.longitude,
              }
            : p,
        )
      : [
          {
            id: 'primary-stay',
            label: stayPlace.name,
            kind: 'stay',
            address: stayPlace.address,
            latitude: stayPlace.latitude,
            longitude: stayPlace.longitude,
          },
          ...safePlaces,
        ];

    const { error } = await saveTripPlan(
      {
        title: `${originPlace.name} to ${destinationPlace.name}`,
        scope,
        transport_mode: 'road',
        phase,
        country_code: countryCode,
        home_timezone: homeTimezone,
        destination_timezone: destinationTimezone,
        origin_label: originPlace.name,
        origin_place: originPlace,
        destination_label: destinationPlace.name,
        destination_place: destinationPlace,
        leaving_at: leavingDate.toISOString(),
        returning_at: returningDate.toISOString(),
        arrived_at: alreadyThere ? new Date().toISOString() : null,
        stay_name: stayPlace.name,
        stay_place: stayPlace,
        safe_places: nextSafePlaces,
        pocket_checklist: pocketChecklist,
        stops:
          stops.length > 0
            ? stops
            : [
                {
                  id: 'primary-destination',
                  title: destinationPlace.name,
                  address: destinationPlace.address,
                  latitude: destinationPlace.latitude,
                  longitude: destinationPlace.longitude,
                  eta_minutes: displayedMinutes ?? 25,
                  arrived_at: null,
                },
              ],
        audience_circle_ids: audience.selectedCircleIds,
        audience_contacts: audience.selectedContactRecords,
        offline_saved: saveOffline,
      },
      saveOffline,
    );
    if (error) return;
    if (saveOffline && !prepared) {
      router.replace({ pathname: '/travel-offline', params: { setup: '1' } });
      return;
    }
    router.navigate('/');
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag="PREPARE"
        palette={palette}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        onSos={() => router.push('/sos')}
      />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.titleBlock}>
          <View style={styles.eyebrowRow}>
            <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>
              {scope === 'abroad' ? `ABROAD · ${selectedCountry.name.toUpperCase()}` : 'TRAVEL PLAN'}
            </Text>
            {scope === 'city' && destinationPlace.name !== 'Jaipur' ? (
              <Pressable onPress={handleLoadJaipurPreset} accessibilityRole="button">
                <Text maxFontSizeMultiplier={1.2} style={[styles.presetLink, { color: palette.accent }]}>
                  Use Jaipur sample
                </Text>
              </Pressable>
            ) : scope === 'abroad' && destinationPlace.name !== 'Lisbon' ? (
              <Pressable onPress={handleLoadLisbonPreset} accessibilityRole="button">
                <Text maxFontSizeMultiplier={1.2} style={[styles.presetLink, { color: palette.accent }]}>
                  Use Lisbon sample
                </Text>
              </Pressable>
            ) : null}
          </View>
          <Text maxFontSizeMultiplier={1.1} style={styles.headline}>
            {scope === 'abroad' ? `${destinationPlace.name}, sorted.` : 'A few days away.'}
          </Text>
          <Quiet style={styles.lede}>
            Tap any place or stop to plan your trip.
          </Quiet>
        </View>

        <View style={styles.scopeRow}>
          {([
            { id: 'city' as const, label: 'City', sub: 'Domestic · Road' },
            { id: 'abroad' as const, label: 'Abroad', sub: 'International' },
          ]).map(option => {
            const active = scope === option.id;
            return (
              <Pressable
                key={option.id}
                onPress={() => handleSelectScope(option.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={({ pressed }) => [
                  styles.scopePill,
                  active && { backgroundColor: palette.mist, borderColor: palette.accent },
                  pressed && { opacity: 0.8 },
                ]}
              >
                <Strong
                  style={
                    active
                      ? { ...styles.scopeLabel, color: palette.mistInk }
                      : styles.scopeLabel
                  }
                >
                  {option.label}
                </Strong>
                <Text maxFontSizeMultiplier={1.2} style={styles.scopeSub}>{option.sub}</Text>
              </Pressable>
            );
          })}
        </View>

        <Pressable
          onPress={() => setAlreadyThere(prev => !prev)}
          accessibilityRole="switch"
          accessibilityState={{ checked: alreadyThere }}
          style={({ pressed }) => [styles.alreadyRow, pressed && { opacity: 0.8 }]}
        >
          <View style={styles.alreadyCopy}>
            <Strong style={styles.alreadyTitle}>Already in {destinationPlace.name}</Strong>
            <Quiet style={styles.alreadySub}>
              {alreadyThere
                ? 'Starts directly on the ground with stay & local help'
                : 'Starts on the road, then switches on arrival'}
            </Quiet>
          </View>
          <View
            style={[
              styles.switchTrack,
              alreadyThere && { backgroundColor: palette.accent },
            ]}
          >
            <View style={[styles.switchThumb, alreadyThere && styles.switchThumbOn]} />
          </View>
        </Pressable>

        <Notice text={syncError} />

        <View style={styles.tripCard}>
          <View style={styles.routeTop}>
            <Text maxFontSizeMultiplier={1.2} style={styles.routeHeading} numberOfLines={1}>
              {alreadyThere ? (
                <>
                  <Text maxFontSizeMultiplier={1.2} style={styles.routeConnector}>Staying in</Text>{' '}
                  {destinationPlace.name}
                </>
              ) : (
                <>
                  {originPlace.name}{' '}
                  <Text maxFontSizeMultiplier={1.2} style={styles.routeConnector}>to</Text>{' '}
                  {destinationPlace.name}
                </>
              )}
            </Text>
            <View style={[styles.roundIcon, { backgroundColor: palette.mist }]}>
              <TravelGlyph name={alreadyThere ? 'home' : 'route'} tint={palette.mistInk} size={17} />
            </View>
          </View>

          <MiniTripMap
            palette={palette}
            fromLabel={originPlace.name}
            toLabel={destinationPlace.name}
            originCoord={alreadyThere ? null : [originPlace.longitude, originPlace.latitude]}
            destinationCoord={[destinationPlace.longitude, destinationPlace.latitude]}
            routePoints={alreadyThere ? null : displayedRoute}
            destinationOnly={alreadyThere}
          />

          <View style={styles.routePoints}>
            <Pressable
              onPress={() => setPickerTarget('from')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.pointBtn, pressed && { opacity: 0.7 }]}
            >
              <View style={styles.pointTitleRow}>
                <Strong style={styles.pointTitle}>{originPlace.name}</Strong>
                <Icon name="pencil-outline" size={13} tint={palette.mistInk} />
              </View>
              <Quiet style={styles.pointSub}>Starting point</Quiet>
            </Pressable>
            <Pressable
              onPress={() => setPickerTarget('to')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.pointBtn, styles.pointRight, pressed && { opacity: 0.7 }]}
            >
              <View style={styles.pointTitleRow}>
                <Strong style={styles.pointTitle}>{destinationPlace.name}</Strong>
                <Icon name="pencil-outline" size={13} tint={palette.mistInk} />
              </View>
              <Quiet style={styles.pointSub}>{formatDurationLabel(displayedMinutes)}</Quiet>
            </Pressable>
          </View>
        </View>

        <View style={styles.whenRow}>
          <Pressable
            onPress={() => setLeavingOffsetDays(prev => (prev === 0 ? 1 : 0))}
            accessibilityRole="button"
            style={({ pressed }) => [styles.dateBox, pressed && { opacity: 0.78 }]}
          >
            <Text maxFontSizeMultiplier={1.12} style={styles.dateLabel}>LEAVING</Text>
            <Strong style={styles.dateValue}>
              {formatDateBadge(leavingDate.toISOString(), true)}
            </Strong>
          </Pressable>
          <Pressable
            onPress={() => setDurationIdx(prev => (prev + 1) % DURATION_OPTIONS.length)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.dateBox, pressed && { opacity: 0.78 }]}
          >
            <Text maxFontSizeMultiplier={1.12} style={styles.dateLabel}>RETURNING</Text>
            <Strong style={styles.dateValue}>
              {formatDateBadge(returningDate.toISOString())}
            </Strong>
          </Pressable>
        </View>

        <Text maxFontSizeMultiplier={1.1} style={styles.tripMetaNote}>
          {scope === 'abroad'
            ? `${nightsLabel} · ${abroadMeta.offsetLabel} · Emergency ${selectedCountry.emergencyNumber}`
            : nightsLabel}
        </Text>

        <View style={styles.stopsCard}>
          <View style={styles.stopsHead}>
            <Strong style={styles.shareTitle}>Planned stops &amp; stay</Strong>
            <Pressable
              onPress={() => setPickerTarget('add-stop')}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.editPill,
                { backgroundColor: palette.mist },
                pressed && { opacity: 0.72 },
              ]}
            >
              <Text maxFontSizeMultiplier={1.2} style={[styles.editText, { color: palette.mistInk }]}>+ ADD STOP</Text>
            </Pressable>
          </View>

          {stops.map((stop, idx) => (
            <View key={stop.id} style={styles.stopChipRow}>
              <Text maxFontSizeMultiplier={1.12} style={styles.stopIndex}>{idx + 1}</Text>
              <Text maxFontSizeMultiplier={1.2} style={styles.stopName} numberOfLines={1}>
                {stop.title}
              </Text>
              {stops.length > 1 ? (
                <Pressable
                  onPress={() => setStops(prev => prev.filter(s => s.id !== stop.id))}
                  accessibilityLabel={`Remove ${stop.title}`}
                  style={styles.removeIcon}
                >
                  <Icon name="close-circle-outline" size={16} tint={color.muted} />
                </Pressable>
              ) : null}
            </View>
          ))}

          <Pressable
            onPress={() => setPickerTarget('stay')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.stayRow, pressed && { opacity: 0.75 }]}
          >
            <TravelGlyph name="home" tint={palette.mistInk} size={15} />
            <Text maxFontSizeMultiplier={1.2} style={styles.stayText} numberOfLines={1}>
              Safe base: <Strong style={{ fontSize: 12.5 }}>{stayPlace.name}</Strong>
            </Text>
            <Text maxFontSizeMultiplier={1.2} style={[styles.presetLink, { color: palette.accent }]}>Change</Text>
          </Pressable>
        </View>

        <View style={styles.shareCard}>
          <Pressable
            onPress={() => setAudienceOpen(true)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.shareTop, pressed && { opacity: 0.78 }]}
          >
            {audience.names.length ? (
              <AvatarStack names={audience.names} size={32} />
            ) : (
              <View style={[styles.roundIcon, { backgroundColor: palette.mist }]}>
                <Icon name="people-outline" tint={palette.mistInk} size={17} />
              </View>
            )}
            <View style={styles.shareCopy}>
              <Strong style={styles.shareTitle}>{audience.title}</Strong>
              <Quiet style={styles.shareSub}>
                {audience.peopleCount > 0
                  ? 'Departure, ETA and arrival updates · Auto-expires on return'
                  : 'Choose a circle or contacts for updates'}
              </Quiet>
            </View>
            <View style={[styles.editPill, { backgroundColor: palette.mist }]}>
              <Text maxFontSizeMultiplier={1.2} style={[styles.editText, { color: palette.mistInk }]}>EDIT</Text>
            </View>
          </Pressable>
          <View style={styles.privacyRow}>
            <TravelGlyph name="lock" tint={color.muted} size={15} />
            <Text maxFontSizeMultiplier={1.2} style={styles.privacyText}>
              Live location stays off unless you share it. Temporary access ends {formatDateBadge(returningDate.toISOString())}.
            </Text>
          </View>
        </View>

        <Pressable
          onPress={() => setSaveOffline(prev => !prev)}
          accessibilityRole="switch"
          accessibilityState={{ checked: saveOffline }}
          style={({ pressed }) => [
            styles.offlineCard,
            { borderColor: saveOffline ? palette.accent : palette.dashBorder },
            pressed && { opacity: 0.8 },
          ]}
        >
          <View style={[styles.roundIcon, { backgroundColor: palette.mist }]}>
            <TravelGlyph name="signal" tint={palette.mistInk} size={17} />
          </View>
          <View style={styles.offlineCopy}>
            <Strong style={styles.offlineTitle}>Save {destinationPlace.name} for offline</Strong>
            <Quiet style={styles.offlineSub}>
              {saveOffline ? 'Included · route, stays & help numbers' : 'Optional · map and key details'}
            </Quiet>
          </View>
          <View
            style={[
              styles.downloadPill,
              saveOffline
                ? { backgroundColor: '#E4F2ED' }
                : { backgroundColor: palette.softBg },
            ]}
          >
            <Text maxFontSizeMultiplier={1.2}
              style={[
                styles.downloadText,
                { color: saveOffline ? '#16745D' : palette.accent },
              ]}>
              {saveOffline ? 'Saved ✓' : 'Save'}
            </Text>
          </View>
        </Pressable>

        {(() => {
          const missing: { label: string; onPress: () => void }[] = [];
          if (!stayPlace.name) missing.push({ label: 'stay', onPress: () => setPickerTarget('stay') });
          if (!saveOffline) missing.push({ label: 'offline pack', onPress: () => setSaveOffline(true) });
          if (audience.peopleCount === 0) missing.push({ label: 'sharing', onPress: () => setAudienceOpen(true) });
          const doneCount = 3 - missing.length;
          const allReady = missing.length === 0;
          return (
            <Pressable
              accessibilityRole="button"
              disabled={allReady}
              onPress={missing[0]?.onPress}
              style={({ pressed }) => [styles.readinessStrip, !allReady && pressed && { opacity: 0.78 }]}
            >
              <Icon
                name={allReady ? 'checkmark-circle' : 'time-outline'}
                tint={allReady ? '#216653' : palette.accent}
                size={16}
              />
              <Text maxFontSizeMultiplier={1.2} style={styles.readinessStripText}>
                {allReady
                  ? '3/3 ready · Stay, offline & sharing set'
                  : `${doneCount}/3 ready · Add ${missing.map(m => m.label).join(' & ')}`}
              </Text>
              {!allReady ? (
                <Text maxFontSizeMultiplier={1.2} style={[styles.readinessActionText, { color: palette.accent }]}>Set up</Text>
              ) : null}
            </Pressable>
          );
        })()}

        {activeTrip ? (
          <Pressable
            onPress={() => {
              void endActiveTrip().then(() => router.navigate('/'));
            }}
            accessibilityRole="button"
            style={styles.endTripLink}
          >
            <Text maxFontSizeMultiplier={1.2} style={styles.endTripText}>End &amp; expire active trip now</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        <TravelPrimaryButton
          label={syncBusy ? 'Saving…' : prepared ? 'Save trip plan' : 'Save trip & continue'}
          palette={palette}
          onPress={() => {
            if (!syncBusy) void handlePrepare();
          }}
        />
      </View>

      {audienceOpen ? (
        <TravelAudienceSheet visible onClose={() => setAudienceOpen(false)} />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  readinessStrip: { flexDirection: 'row', alignItems: 'center', gap: s(8), paddingHorizontal: s(13), paddingVertical: s(11), borderRadius: s(14), backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: color.line },
  readinessStripText: { flex: 1, fontFamily: 'DMSans_700Bold', fontSize: sf(12.5), color: color.muted },
  readinessActionText: { fontFamily: 'DMSans_700Bold', fontSize: sf(12.5) },

  page: { flex: 1, backgroundColor: color.paper },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: s(22),
    paddingTop: s(8),
    paddingBottom: s(18),
    gap: s(13),
  },
  titleBlock: { gap: s(4) },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.2,
    color: color.muted,
    marginBottom: s(4),
  },
  presetLink: { fontFamily: 'DMSans_700Bold', fontSize: sf(12) },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(34),
    lineHeight: sf(38),
    letterSpacing: -1.1,
    color: color.ink,
  },
  lede: {
    fontSize: sf(14.5),
    lineHeight: sf(20),
    marginTop: 2,
  },
  scopeRow: {
    flexDirection: 'row',
    gap: s(10),
  },
  scopePill: {
    flex: 1,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(16),
    paddingHorizontal: s(14),
    paddingVertical: s(12),
    gap: 2,
  },
  scopeLabel: {
    fontSize: sf(15),
  },
  scopeSub: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12),
    color: color.muted,
  },
  alreadyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(16),
    paddingHorizontal: s(14),
    paddingVertical: s(12),
  },
  alreadyCopy: { flex: 1, gap: 1 },
  alreadyTitle: { fontSize: sf(14) },
  alreadySub: { fontSize: sf(12), lineHeight: sf(16) },
  switchTrack: {
    width: s(44),
    height: s(26),
    borderRadius: s(13),
    backgroundColor: '#DFD7E2',
    padding: s(3),
    justifyContent: 'center',
  },
  switchThumb: {
    width: s(20),
    height: s(20),
    borderRadius: s(10),
    backgroundColor: '#FFFFFF',
  },
  switchThumbOn: {
    alignSelf: 'flex-end',
  },
  tripCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(20),
    padding: s(14),
    gap: s(11),
  },
  routeTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(10),
  },
  routeHeading: {
    flex: 1,
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(16),
    color: color.ink,
    letterSpacing: -0.3,
  },
  routeConnector: {
    fontFamily: 'DMSans_400Regular',
    color: color.muted,
  },
  tripMetaNote: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12.5),
    color: color.muted,
    marginTop: s(-4),
    paddingHorizontal: 2,
  },
  roundIcon: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    alignItems: 'center',
    justifyContent: 'center',
  },
  routePoints: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  pointBtn: { flex: 1 },
  pointRight: { alignItems: 'flex-end' },
  pointTitleRow: { flexDirection: 'row', alignItems: 'center', gap: s(5) },
  pointTitle: { fontSize: sf(13) },
  pointSub: { fontSize: sf(11.5), lineHeight: sf(16) },
  whenRow: {
    flexDirection: 'row',
    gap: s(10),
  },
  dateBox: {
    flex: 1,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(15),
    paddingHorizontal: s(13),
    paddingVertical: s(11),
    gap: s(3),
  },
  dateLabel: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    color: color.muted,
    letterSpacing: 0.5,
  },
  dateValue: { fontSize: sf(13) },
  stopsCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(18),
    padding: s(13),
    gap: s(8),
  },
  stopsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stopChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    paddingVertical: s(4),
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  stopIndex: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
    color: color.muted,
    width: s(16),
  },
  stopName: {
    flex: 1,
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(13.5),
    color: color.ink,
  },
  removeIcon: {
    minWidth: s(36),
    minHeight: s(36),
    alignItems: 'center',
    justifyContent: 'center',
  },
  stayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    paddingTop: 2,
  },
  stayText: {
    flex: 1,
    fontFamily: 'DMSans_400Regular',
    color: color.muted,
    fontSize: sf(12.5),
  },
  shareCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(18),
    padding: s(13),
    gap: s(10),
  },
  shareTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
  },
  shareCopy: { flex: 1, minWidth: 0 },
  shareTitle: { fontSize: sf(13.5) },
  shareSub: { fontSize: sf(12.5), lineHeight: sf(17) },
  editPill: {
    paddingHorizontal: s(11),
    paddingVertical: s(6),
    borderRadius: 999,
  },
  editText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 0.4,
  },
  privacyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: s(8),
    paddingTop: s(9),
    borderTopWidth: 1,
    borderColor: color.line,
  },
  privacyText: {
    flex: 1,
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12.5),
    lineHeight: sf(17),
    color: color.muted,
  },
  offlineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(11),
    paddingHorizontal: s(13),
    paddingVertical: s(11),
    borderRadius: s(16),
    borderWidth: 1.5,
    borderStyle: 'dashed',
    backgroundColor: '#FFFCFA',
  },
  offlineCopy: { flex: 1, minWidth: 0 },
  offlineTitle: { fontSize: sf(13) },
  offlineSub: { fontSize: sf(11.5), lineHeight: sf(16) },
  downloadPill: {
    paddingHorizontal: s(10),
    paddingVertical: s(6),
    borderRadius: 999,
  },
  downloadText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
  },
  endTripLink: { alignSelf: 'center', paddingVertical: s(6) },
  endTripText: { fontFamily: 'DMSans_700Bold', fontSize: sf(12.5), color: '#972B33' },
  footer: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(14),
    backgroundColor: color.paper,
    borderTopWidth: 1,
    borderColor: color.line,
  },
});
