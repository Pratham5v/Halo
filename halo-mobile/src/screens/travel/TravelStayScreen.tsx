import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef, useState } from 'react';
import {
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { scheduleCheckinReminder } from '../../checkin-notifications';
import type { Place } from '../../api';
import { buildExtraPeople, JourneySharingSheet, formatSharingSummary, getCircleMemberIds, resolveExtraRecipientIds, resolveSelectedMemberIds, toggleMemberSelection } from '../../components/JourneySharingPicker';
import {
  TravelGlyph,
  TravelHeader,
  TravelPrimaryButton,
} from '../../components/TravelChrome';
import { TravelMapCanvas } from '../../components/TravelRealMap';
import { AvatarStack, Icon, Notice, Quiet, Strong, color } from '../../components/ui';
import { directions, type Coordinate } from '../../directions';
import { findForegroundPlace } from '../../foreground-place';
import { eligibleCircles } from '../../saved-journeys';
import { useSession } from '../../session';
import { useTravelAudience, useTravelMode } from '../../travel-mode';

import { s, sf } from '../../layout';
type RideMode = 'cab' | 'walk' | 'transit';

// Stay journeys are local. A trip preview may be opened from another country.
function distanceBetweenPlaces(a: Place, b: Place): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

function etaIsoFromNow(minutes: number): string {
  return new Date(Date.now() + Math.max(5, minutes) * 60_000).toISOString();
}

export function TravelStayScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ placeId?: string }>();
  const { api, data, refresh } = useSession();
  const {
    palette,
    tripScope,
    countryPack,
    stayPlace,
    safePlaces,
  } = useTravelMode();
  const { audience } = useTravelAudience();

  const chosenSafe = params.placeId
    ? safePlaces.find(item => item.id === params.placeId)
    : safePlaces.find(item => item.kind === 'stay');

  const targetPlace: Place = chosenSafe
    ? {
        name: chosenSafe.label,
        address: chosenSafe.address || stayPlace.address,
        latitude: chosenSafe.latitude ?? stayPlace.latitude,
        longitude: chosenSafe.longitude ?? stayPlace.longitude,
      }
    : stayPlace;

  const localDriverNote =
    chosenSafe?.local_note ||
    (tripScope === 'abroad'
      ? countryPack.phrases.find(p => p.category === 'stay')?.local
      : undefined);

  const [originPlace, setOriginPlace] = useState<Place | null>(null);
  const [locationChecked, setLocationChecked] = useState(false);
  const [routeResult, setRouteResult] = useState<{
    key: string; points: Coordinate[]; minutes: number; km: number;
  } | null>(null);
  const [rideMode, setRideMode] = useState<RideMode>('cab');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [driverCardOpen, setDriverCardOpen] = useState(false);
  const [sharingOpen, setSharingOpen] = useState(false);
  const [selectedCircleId, setSelectedCircleId] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<number[]>([]);
  const [extraRecipientIds, setExtraRecipientIds] = useState<number[]>([]);
  const [addressCopied, setAddressCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyDriverAddress = async () => {
    try {
      const value = `${targetPlace.name}, ${targetPlace.address}`;
      if (Platform.OS === 'web') {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(value);
        }
      } else if (requireOptionalNativeModule('ExpoClipboard')) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const Clipboard: typeof import('expo-clipboard') = require('expo-clipboard');
        await Clipboard.setStringAsync(value);
      }
      setAddressCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setAddressCopied(false), 2000);
    } catch {
      // Ignore if clipboard unavailable.
    }
  };

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    void findForegroundPlace()
      .then(place => {
        if (active) setOriginPlace(place);
      })
      .catch(() => undefined)
      .finally(() => { if (active) setLocationChecked(true); });
    return () => {
      active = false;
    };
  }, []);

  const localOrigin = originPlace && distanceBetweenPlaces(originPlace, targetPlace) <= 100
    ? originPlace : null;

  const routeKey = localOrigin
    ? `${localOrigin.latitude},${localOrigin.longitude}:${targetPlace.latitude},${targetPlace.longitude}:${rideMode}`
    : '';
  const currentRoute = routeResult?.key === routeKey ? routeResult : null;
  const etaMinutes = localOrigin && rideMode === 'transit' ? 18
    : currentRoute ? Math.max(5, Math.round(currentRoute.minutes)) : null;
  const routePoints = currentRoute?.points ?? null;
  const distanceKm = currentRoute?.km ?? null;

  useEffect(() => {
    const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim();
    if (!token || !localOrigin || rideMode === 'transit') return;
    const start: Coordinate = [localOrigin.longitude, localOrigin.latitude];
    const end: Coordinate = [targetPlace.longitude, targetPlace.latitude];
    if (start[0] === end[0] && start[1] === end[1]) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    let active = true;
    void directions(start, end, rideMode === 'walk', controller.signal)
      .then(res => {
        if (active) setRouteResult({ key: routeKey, ...res });
      })
      .catch(() => undefined)
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [localOrigin, rideMode, routeKey, targetPlace.latitude, targetPlace.longitude]);

  const isPrimaryStay = !chosenSafe || chosenSafe.kind === 'stay';

  const personalCircles = data
    ? eligibleCircles(data.circles, data.me.id)
    : [];
  const primaryCircle =
    personalCircles.find(c => c.id === selectedCircleId) ??
    personalCircles.find(c => audience.selectedCircleIds.includes(c.id)) ??
    personalCircles[0] ??
    undefined;
  const primaryMemberIds = data ? getCircleMemberIds(primaryCircle, data.me.id) : [];
  const effectiveMemberIds = resolveSelectedMemberIds(selectedMemberIds, primaryMemberIds);
  const extraPeople = data
    ? buildExtraPeople({
        allCircles: personalCircles,
        emergencyContacts: data.emergencyContacts ?? [],
        selectedCircle: primaryCircle,
        ownerId: data.me.id,
      })
    : [];
  const effectiveExtraIds = resolveExtraRecipientIds(extraRecipientIds, extraPeople);
  const circleMemberNames = [
    ...primaryMemberIds
      .filter(id => effectiveMemberIds.length === 0 || effectiveMemberIds.includes(id))
      .map(id => primaryCircle?.members.find(m => m.user_id === id)?.name || 'Member'),
    ...extraPeople.filter(p => effectiveExtraIds.includes(p.userId)).map(p => p.name),
  ];

  const arrivalTime = etaMinutes === null ? null : new Date(nowMs + etaMinutes * 60_000).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });

  const activeRoutePoints = rideMode === 'transit' ? null : routePoints;
  const activeDistanceKm = rideMode === 'transit' ? null : distanceKm;

  const handleStartJourney = async () => {
    if (!localOrigin || !etaMinutes) {
      setError('A local route and ETA are needed to start this journey.');
      return;
    }
    if (!api || !primaryCircle) {
      setError('Add or join a Halo circle first to share your return journey.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const expected = etaIsoFromNow(etaMinutes);
      const result = await api.start({
        circle_id: primaryCircle.id,
        ...(effectiveMemberIds.length ? { recipient_ids: effectiveMemberIds } : {}),
        ...(effectiveExtraIds.length ? { extra_recipient_ids: effectiveExtraIds } : {}),
        route: {
          origin_label: localOrigin.name || 'Current location',
          origin_place: localOrigin,
          destination_label: targetPlace.name,
          destination_place: targetPlace,
        },
        expected_arrival_at: expected,
        is_checkin: false,
        note: `Heading back to ${targetPlace.name}`,
        grace_minutes: 10,
        travel_mode: rideMode,
        vehicle_plate: '',
        sharing_mode: 'updates_only',
      });
      void scheduleCheckinReminder({
        journeyId: result.id,
        expectedArrivalAt: expected,
        label: targetPlace.name,
        isCheckin: false,
      });
      void refresh();
      router.replace({ pathname: '/journey/[id]', params: { id: result.id } });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t start journey right now.');
    } finally {
      setBusy(false);
    }
  };

  const openExternalMaps = () => {
    const url = `https://www.google.com/maps/dir/?api=1&destination=${targetPlace.latitude},${targetPlace.longitude}`;
    void Linking.openURL(url).catch(() => undefined);
  };

  const svgFallback = (
    <Svg width="100%" height={220} viewBox="0 0 360 220" preserveAspectRatio="xMidYMid slice">
      <Rect width={360} height={220} fill={palette.mapBg} />
      <Path
        d="M-10 56H370M-10 124H370M-10 182H370M68-10v240M176-10v240M286-10v240"
        stroke="#FFFFFF"
        strokeWidth={6}
      />
      {localOrigin && activeRoutePoints?.length ? <>
      <Path
        d="M52 162c44-16 86-42 132-52 38-8 78-22 122-48"
        fill="none"
        stroke={palette.accent}
        strokeWidth={4.5}
        strokeLinecap="round"
      />
      <Circle cx={52} cy={162} r={8} fill="#FFFFFF" stroke={palette.accent} strokeWidth={3.5} />
      <Circle cx={306} cy={62} r={9} fill={palette.accent} stroke="#FFFFFF" strokeWidth={3.5} />
      </> : <Circle cx={180} cy={110} r={9} fill={palette.accent} stroke="#FFFFFF" strokeWidth={3.5} />}
    </Svg>
  );

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag={isPrimaryStay ? 'MY STAY' : 'MY PLACE'}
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
          <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>{isPrimaryStay ? 'GETTING BACK' : 'HEADING TO'}</Text>
          <Text maxFontSizeMultiplier={1.1} style={styles.headline}>{targetPlace.name}</Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.addressLine} numberOfLines={2}>
            {targetPlace.address}
          </Text>
        </View>

        <View style={styles.mapCard}>
          <TravelMapCanvas
            palette={palette}
            height={200}
            origin={localOrigin && activeRoutePoints?.length ? [localOrigin.longitude, localOrigin.latitude] : null}
            destination={[targetPlace.longitude, targetPlace.latitude]}
            routePoints={localOrigin ? activeRoutePoints : null}
            bottomPadding={44}
            fallback={svgFallback}
          />
          <View style={styles.etaBadge}>
            <View style={[styles.etaDot, { backgroundColor: palette.accent }]} />
            <Text maxFontSizeMultiplier={1.1} style={styles.etaBadgeText}>
              {!locationChecked ? 'Checking your location…'
                : !originPlace ? 'Location unavailable · Showing saved stay'
                : !localOrigin ? 'Stay preview · You’re outside the local area'
                : etaMinutes && arrivalTime
                  ? `${rideMode === 'transit' ? 'Transit estimate · ' : ''}${etaMinutes} min · Arrive ${arrivalTime}${activeDistanceKm ? ` · ${activeDistanceKm.toFixed(1)} km` : ''}`
                  : 'Route estimate unavailable · Open Directions'}
            </Text>
          </View>
        </View>

        <View style={styles.modeRow}>
          {([
            { id: 'cab' as const, label: 'Ride / Cab' },
            { id: 'walk' as const, label: 'Walk' },
            { id: 'transit' as const, label: 'Transit' },
          ]).map(item => {
            const selected = rideMode === item.id;
            return (
              <Pressable
                key={item.id}
                onPress={() => setRideMode(item.id)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                style={({ pressed }) => [
                  styles.modePill,
                  selected && { backgroundColor: palette.mist, borderColor: palette.accent },
                  pressed && { opacity: 0.78 },
                ]}
              >
                <Strong
                  style={
                    selected
                      ? { ...styles.modeLabel, color: palette.mistInk }
                      : styles.modeLabel
                  }
                >
                  {item.label}
                </Strong>
              </Pressable>
            );
          })}
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={!personalCircles.length}
          onPress={() => setSharingOpen(open => !open)}
          style={({ pressed }) => [styles.audienceCard, pressed && personalCircles.length > 0 && { opacity: 0.8 }]}
        >
          {circleMemberNames.length > 0 ? (
            <AvatarStack names={circleMemberNames} size={32} />
          ) : (
            <View style={[styles.circleIcon, { backgroundColor: palette.mist }]}>
              <Icon name="people-outline" tint={palette.mistInk} size={17} />
            </View>
          )}
          <View style={styles.audienceCopy}>
            <Strong style={{ fontSize: 14 }}>
              {primaryCircle ? primaryCircle.name : 'Choose a circle'}
            </Strong>
            <Quiet numberOfLines={1} ellipsizeMode="tail" style={{ fontSize: 12.5 }}>
              {primaryCircle && data
                ? `${formatSharingSummary({ circle: primaryCircle, ownerId: data.me.id, selectedMemberIds: effectiveMemberIds, extraPeople, extraRecipientIds: effectiveExtraIds, hasCircles: true })} · ETA ${arrivalTime ?? '—'}`
                : 'Uses your Halo live Journey tracker once a circle is added'}
            </Quiet>
          </View>
          {personalCircles.length > 0 ? (
            <Strong style={{ fontSize: 13, color: color.violet }}>Change</Strong>
          ) : null}
        </Pressable>
        {data && personalCircles.length > 0 ? (
          <JourneySharingSheet
            visible={sharingOpen}
            circles={personalCircles}
            selectedCircle={primaryCircle}
            ownerId={data.me.id}
            selectedMemberIds={effectiveMemberIds}
            extraPeople={extraPeople}
            extraRecipientIds={effectiveExtraIds}
            onSelectCircle={id => {
              setSelectedCircleId(id);
              setSelectedMemberIds([]);
              setExtraRecipientIds([]);
            }}
            onToggleMember={userId => {
              setSelectedMemberIds(prev => toggleMemberSelection(prev, userId, primaryMemberIds));
            }}
            onSelectWholeCircle={() => setSelectedMemberIds([])}
            onToggleExtra={userId => {
              setExtraRecipientIds(prev => { const clean = resolveExtraRecipientIds(prev, extraPeople); return clean.includes(userId) ? clean.filter(id => id !== userId) : [...clean, userId]; });
            }}
            onClose={() => setSharingOpen(false)}
          />
        ) : null}

        <View style={styles.quickRow}>
          <Pressable
            onPress={() => setDriverCardOpen(true)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.quickBtn, pressed && { opacity: 0.78 }]}
          >
            <TravelGlyph name="home" tint={palette.mistInk} size={17} />
            <Strong style={styles.quickLabel}>Show to driver</Strong>
          </Pressable>
          <Pressable
            onPress={openExternalMaps}
            accessibilityRole="button"
            style={({ pressed }) => [styles.quickBtn, pressed && { opacity: 0.78 }]}
          >
            <TravelGlyph name="navigation" tint={palette.mistInk} size={17} />
            <Strong style={styles.quickLabel}>Directions</Strong>
          </Pressable>
        </View>

        <Notice text={error} />
      </ScrollView>

      <View style={styles.footer}>
        <TravelPrimaryButton
          label={busy ? 'Starting journey…' : arrivalTime ? `Start journey · ${arrivalTime}` : 'Start journey'}
          palette={palette}
          onPress={() => {
            if (!busy) void handleStartJourney();
          }}
        />
      </View>

      <Modal
        visible={driverCardOpen}
        animationType="slide"
        onRequestClose={() => setDriverCardOpen(false)}
      >
        <SafeAreaView edges={['top', 'bottom']} style={styles.driverModal}>
          <View style={styles.driverTop}>
            <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>SHOW TO DRIVER</Text>
            <Pressable
              onPress={() => setDriverCardOpen(false)}
              accessibilityRole="button"
              style={styles.closeBtn}
            >
              <Icon name="close-circle-outline" size={20} tint={color.ink} />
            </Pressable>
          </View>
          <View style={styles.driverBody}>
            {localDriverNote ? (
              <Text maxFontSizeMultiplier={1.2} style={styles.driverPrompt}>{localDriverNote}</Text>
            ) : null}
            <Text maxFontSizeMultiplier={1.2} style={styles.driverPlaceName}>{targetPlace.name}</Text>
            <Text maxFontSizeMultiplier={1.2} style={styles.driverAddress}>{targetPlace.address}</Text>
            <View style={styles.driverActionRow}>
              <Pressable
                onPress={() => void handleCopyDriverAddress()}
                accessibilityRole="button"
                style={[styles.driverPhonePill, { backgroundColor: palette.mist }]}
              >
                <TravelGlyph
                  name={addressCopied ? 'check' : 'pin'}
                  tint={palette.mistInk}
                  size={16}
                />
                <Strong style={{ color: palette.mistInk, fontSize: 15 }}>
                  {addressCopied ? 'Copied' : 'Copy address'}
                </Strong>
              </Pressable>
              {chosenSafe?.phone ? (
                <Pressable
                  onPress={() =>
                    void Linking.openURL(`tel:${chosenSafe.phone!.replace(/\s+/g, '')}`).catch(() => undefined)
                  }
                  accessibilityRole="button"
                  style={[styles.driverPhonePill, { backgroundColor: palette.softBg, borderWidth: 1, borderColor: color.line }]}
                >
                  <TravelGlyph name="phone" tint={color.ink} size={16} />
                  <Strong style={{ color: color.ink, fontSize: 15 }}>
                    Call reception
                  </Strong>
                </Pressable>
              ) : null}
            </View>
          </View>
          <Pressable
            onPress={() => setDriverCardOpen(false)}
            style={styles.driverDoneBtn}
          >
            <Strong style={{ fontSize: 15 }}>Done</Strong>
          </Pressable>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(20),
    gap: s(14),
  },
  titleBlock: { gap: s(4) },
  eyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.2,
    color: color.muted,
  },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(32),
    lineHeight: sf(36),
    letterSpacing: -0.9,
    color: color.ink,
  },
  addressLine: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(14),
    lineHeight: sf(20),
    color: color.muted,
  },
  mapCard: {
    borderRadius: s(20),
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#EFEAF6',
    position: 'relative',
  },
  etaBadge: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(7),
    paddingHorizontal: s(11),
    paddingVertical: s(6),
    borderRadius: 999,
    backgroundColor: 'rgba(255, 252, 250, 0.96)',
    borderWidth: 1,
    borderColor: color.line,
  },
  etaDot: { width: s(7), height: s(7), borderRadius: s(4) },
  etaBadgeText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12),
    color: color.ink,
  },
  modeRow: { flexDirection: 'row', gap: s(8) },
  modePill: {
    flex: 1,
    minHeight: s(42),
    borderRadius: s(13),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeLabel: { fontSize: sf(13) },
  audienceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(17),
    padding: s(13),
  },
  circleIcon: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    alignItems: 'center',
    justifyContent: 'center',
  },
  audienceCopy: { flex: 1, gap: 2 },
  quickRow: { flexDirection: 'row', gap: s(10) },
  quickBtn: {
    flex: 1,
    minHeight: s(50),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
    borderRadius: s(15),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
  },
  quickLabel: { fontSize: sf(14) },
  footer: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(14),
    backgroundColor: color.paper,
    borderTopWidth: 1,
    borderColor: color.line,
  },
  driverModal: {
    flex: 1,
    backgroundColor: '#FFFCFA',
    paddingHorizontal: s(26),
    paddingVertical: s(18),
    justifyContent: 'space-between',
  },
  driverTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closeBtn: {
    width: s(40),
    height: s(40),
    borderRadius: s(20),
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverBody: { gap: s(18) },
  driverPrompt: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(20),
    lineHeight: sf(28),
    color: color.muted,
  },
  driverPlaceName: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(40),
    lineHeight: sf(46),
    letterSpacing: -1.1,
    color: color.ink,
  },
  driverAddress: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(22),
    lineHeight: sf(30),
    color: color.ink,
  },
  driverActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(10),
  },
  driverPhonePill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    paddingHorizontal: s(14),
    paddingVertical: s(10),
    borderRadius: 999,
  },
  driverDoneBtn: {
    minHeight: s(50),
    borderRadius: s(15),
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
