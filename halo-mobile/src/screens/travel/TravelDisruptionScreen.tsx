import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { useSampleData, type NearbyTravelPlace } from '../../api';
import {
  DisruptionRouteMap,
  TravelGlyph,
  TravelHeader,
} from '../../components/TravelChrome';
import { AvatarStack, Icon, Quiet, Strong, color } from '../../components/ui';
import type { Coordinate } from '../../directions';
import { findCurrentCoordinate } from '../../foreground-place';
import { useSession } from '../../session';
import { jaipurTripSeed } from '../../travel-data';
import { useTravelAudience, useTravelMode } from '../../travel-mode';

import { s, sf } from '../../layout';
export function TravelDisruptionScreen() {
  const router = useRouter();
  const { api } = useSession();
  const {
    palette,
    activeTrip,
    originPlace,
    destinationPlace,
    routePoints,
    savedStops,
    toggleSavedStop,
    etaNotified,
    setEtaNotified,
    postTripUpdate,
    syncBusy,
  } = useTravelMode();
  const { audience } = useTravelAudience();

  const [userLocation, setUserLocation] = useState<Coordinate | null>(null);
  const [fuelPlace, setFuelPlace] = useState<NearbyTravelPlace | null>(null);
  const [deliveryLabel, setDeliveryLabel] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadNearestFuel() {
      let lat = (originPlace.latitude + destinationPlace.latitude) / 2;
      let lon = (originPlace.longitude + destinationPlace.longitude) / 2;
      try {
        const gps = await findCurrentCoordinate();
        if (!active) return;
        lat = gps.latitude;
        lon = gps.longitude;
        setUserLocation([lon, lat]);
      } catch {
        // Fallback cleanly to corridor midpoint.
      }
      if (!api) return;
      try {
        const found = await api.nearbyTravelPlaces({
          latitude: lat,
          longitude: lon,
          category: 'fuel',
          radius_meters: 10000,
        });
        if (active && found.length > 0) {
          setFuelPlace(found[0]);
        }
      } catch {
        // Keep seeded fallback cleanly when offline.
      }
    }
    void loadNearestFuel();
    return () => {
      active = false;
    };
  }, [api, destinationPlace.latitude, destinationPlace.longitude, originPlace.latitude, originPlace.longitude]);

  const disruption = useSampleData ? jaipurTripSeed.disruption : null;
  const stopId = fuelPlace?.id ?? 'fuel-nearest';
  const isSaved = savedStops.includes(stopId);

  const displayName = fuelPlace?.name || disruption?.stopName || 'Nearest fuel station';
  const displayDistance = fuelPlace?.distance_label || disruption?.distanceBadge || 'Along route';
  const displayDetour = fuelPlace
    ? `About ${fuelPlace.detour_label} off your route`
    : disruption?.detourNote || 'Check connection to load live nearby stations';
  const displayAddress = fuelPlace?.address || disruption?.address || destinationPlace.address || destinationPlace.name;

  const openDirections = () => {
    if (fuelPlace) {
      void Linking.openURL(
        `https://www.google.com/maps/search/?api=1&query=${fuelPlace.latitude},${fuelPlace.longitude}`,
      );
      return;
    }
    void Linking.openURL(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(displayAddress)}`,
    );
  };

  const handleSendEtaUpdate = async () => {
    if (etaNotified || syncBusy) return;
    setEtaNotified(true);
    const tripLabel = activeTrip?.title || `${originPlace.name} to ${destinationPlace.name}`;
    const res = await postTripUpdate(
      'eta_update',
      undefined,
      `Stopping for fuel (${displayName}) on ${tripLabel}. Expecting a short detour.`,
    );
    if (res.deliveredCount > 0) {
      setDeliveryLabel(`Delivered to ${res.deliveredCount} · Posted in Inbox`);
    } else {
      setDeliveryLabel(`ETA update recorded for ${audience.title}`);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag={`TRAVEL · ${(activeTrip?.destination_label || destinationPlace.name).toUpperCase()}`}
        palette={palette}
        onSos={() => router.push('/sos')}
      />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerBlock}>
          <View style={styles.titleRow}>
            <Pressable
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
              accessibilityRole="button"
              accessibilityLabel="Back to Travel Daybook"
              style={({ pressed }) => [styles.roundBack, pressed && { opacity: 0.7 }]}
            >
              <Icon name="chevron-back" size={18} tint={color.ink} />
            </Pressable>
            <Text maxFontSizeMultiplier={1.1} style={styles.headline}>{disruption?.title || 'Low on fuel?'}</Text>
          </View>
          <Quiet style={styles.lede}>{disruption?.subtitle || 'Here’s the closest fuel stop along your route.'}</Quiet>
        </View>

        <View
          style={[
            styles.needBanner,
            { backgroundColor: palette.bannerBg, borderColor: palette.bannerBorder },
          ]}
        >
          <View style={[styles.fuelBadge, { backgroundColor: palette.accent }]}>
            <TravelGlyph name="fuel" tint={color.white} size={17} />
          </View>
          <View style={styles.bannerCopy}>
            <Strong style={styles.bannerTitle}>
              {userLocation ? 'Near your current route' : `On your way to ${destinationPlace.name}`}
            </Strong>
            <Quiet style={styles.bannerDetail}>{disruption?.bannerDetail || 'Keep calm and pull into the nearest station safely.'}</Quiet>
          </View>
        </View>

        <DisruptionRouteMap
          palette={palette}
          originLabel={`${originPlace.name.toUpperCase()} → ${destinationPlace.name.toUpperCase()}`}
          aheadLabel={displayDistance}
          routeBadge={disruption?.routeBadge || destinationPlace.name}
          userLocation={userLocation ?? [originPlace.longitude, originPlace.latitude]}
          stopCoord={fuelPlace ? [fuelPlace.longitude, fuelPlace.latitude] : null}
          destinationCoord={[destinationPlace.longitude, destinationPlace.latitude]}
          routePoints={routePoints}
        />

        <View style={styles.resultHead}>
          <Strong style={styles.resultHeadTitle}>Closest fuel stop</Strong>
          <Quiet style={styles.resultHeadRight}>{fuelPlace ? 'Live nearby' : (disruption?.metaLeft || 'No live match yet')}</Quiet>
        </View>

        <View style={[styles.resultCard, { borderColor: palette.accent }]}>
          <View style={styles.resultTop}>
            <Strong style={styles.resultTitle}>{displayName}</Strong>
            <View style={[styles.aheadPill, { backgroundColor: palette.mist }]}>
              <Text maxFontSizeMultiplier={1.2} style={[styles.aheadText, { color: palette.mistInk }]}>
                {displayDistance}
              </Text>
            </View>
          </View>

          <Quiet style={styles.metaText}>{displayAddress}</Quiet>

          <Strong style={{ fontSize: 12.5, color: palette.accent }}>
            {displayDetour}
          </Strong>

          <View style={styles.actionsRow}>
            <Pressable
              onPress={openDirections}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.directionsBtn,
                { backgroundColor: palette.accent },
                pressed && { opacity: 0.8 },
              ]}
            >
              <TravelGlyph name="navigation" tint={color.white} size={15} />
              <Strong style={styles.directionsText}>Directions</Strong>
            </Pressable>

            <Pressable
              onPress={() => toggleSavedStop(stopId)}
              accessibilityRole="button"
              accessibilityLabel={isSaved ? 'Remove fuel stop bookmark' : 'Bookmark fuel stop'}
              style={({ pressed }) => [
                styles.saveBtn,
                isSaved && { backgroundColor: palette.mist, borderColor: palette.accent },
                pressed && { opacity: 0.7 },
              ]}
            >
              <TravelGlyph
                name="bookmark"
                tint={isSaved ? palette.accent : color.ink}
                size={16}
                filled={isSaved}
              />
            </Pressable>
          </View>
        </View>

        <View style={styles.notifyCard}>
          {audience.names.length ? (
            <AvatarStack names={audience.names} size={30} />
          ) : (
            <View style={[styles.fuelBadge, { backgroundColor: palette.mist }]}>
              <Icon name="people-outline" tint={palette.mistInk} size={17} />
            </View>
          )}
          <View style={styles.notifyCopy}>
            <Strong style={styles.notifyTitle}>Keep your people in the loop?</Strong>
            <Quiet style={styles.notifySub}>
              {etaNotified && deliveryLabel
                ? deliveryLabel
                : `Send a quick ETA update to ${audience.title}.`}
            </Quiet>
          </View>
          <Pressable
            onPress={() => {
              if (!syncBusy) void handleSendEtaUpdate();
            }}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.updatePill,
              etaNotified
                ? { backgroundColor: '#E4F2ED' }
                : { backgroundColor: palette.mist },
              pressed && { opacity: 0.75 },
            ]}
          >
            <Text maxFontSizeMultiplier={1.1}
              style={[
                styles.updateText,
                { color: etaNotified ? '#16745D' : palette.accent },
              ]}>
              {etaNotified ? 'SENT ✓' : 'UPDATE'}
            </Text>
          </Pressable>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Pressable
          onPress={() => router.push({ pathname: '/travel-nearby', params: { category: 'all' } })}
          accessibilityRole="button"
          style={({ pressed }) => [styles.quietBtn, pressed && { opacity: 0.75 }]}
        >
          <TravelGlyph name="menu" tint={color.ink} size={16} />
          <Strong style={styles.quietBtnText}>See other nearby help</Strong>
        </Pressable>

        <Pressable
          onPress={() => router.push('/sos')}
          accessibilityRole="button"
          style={styles.allHelpLink}
        >
          <Text maxFontSizeMultiplier={1.2} style={styles.allHelpText}>
            For immediate danger, <Text maxFontSizeMultiplier={1.2} style={styles.allHelpBold}>open SOS</Text>
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    paddingHorizontal: s(22),
    paddingTop: s(8),
    paddingBottom: s(18),
    gap: s(15),
  },
  headerBlock: { gap: s(4) },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
  },
  roundBack: {
    width: s(44),
    height: s(44),
    borderRadius: s(22),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(32),
    lineHeight: sf(36),
    letterSpacing: -1,
    color: color.ink,
    flex: 1,
  },
  lede: {
    fontSize: sf(14.5),
    lineHeight: sf(20),
  },
  needBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(11),
    borderRadius: s(15),
    borderWidth: 1,
    paddingHorizontal: s(13),
    paddingVertical: s(11),
  },
  fuelBadge: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerCopy: { flex: 1, minWidth: 0 },
  bannerTitle: { fontSize: sf(13.5) },
  bannerDetail: { fontSize: sf(13), lineHeight: sf(18) },
  resultHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  resultHeadTitle: { fontSize: sf(13.5) },
  resultHeadRight: { fontSize: sf(11.5) },
  resultCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1.5,
    borderRadius: s(19),
    padding: s(15),
    gap: s(9),
  },
  resultTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(8),
  },
  resultTitle: { fontSize: sf(17), letterSpacing: -0.2, flex: 1 },
  aheadPill: {
    paddingHorizontal: s(10),
    paddingVertical: s(5),
    borderRadius: 999,
  },
  aheadText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
  },
  metaText: {
    fontSize: sf(12.5),
    lineHeight: sf(17),
  },
  actionsRow: {
    flexDirection: 'row',
    gap: s(8),
    marginTop: 2,
  },
  directionsBtn: {
    flex: 1,
    height: s(44),
    borderRadius: s(13),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(7),
  },
  directionsText: {
    color: color.white,
    fontSize: sf(13.5),
  },
  saveBtn: {
    width: s(44),
    height: s(44),
    borderRadius: s(13),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(16),
    paddingHorizontal: s(13),
    paddingVertical: s(11),
  },
  notifyCopy: { flex: 1, minWidth: 0 },
  notifyTitle: { fontSize: sf(14) },
  notifySub: { fontSize: sf(13), lineHeight: sf(18) },
  updatePill: {
    minHeight: s(44),
    justifyContent: 'center',
    paddingHorizontal: s(11),
    paddingVertical: s(7),
    borderRadius: 999,
  },
  updateText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
  },
  footer: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(14),
    backgroundColor: color.paper,
    borderTopWidth: 1,
    borderColor: color.line,
    gap: s(8),
  },
  quietBtn: {
    height: s(46),
    borderRadius: s(13),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
  },
  quietBtnText: { fontSize: sf(13.5) },
  allHelpLink: { alignSelf: 'center', minHeight: s(44), justifyContent: 'center', paddingVertical: s(4) },
  allHelpText: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12),
    color: color.muted,
  },
  allHelpBold: {
    fontFamily: 'DMSans_700Bold',
    color: '#972B33',
  },
});
