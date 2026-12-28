import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import type { NearbyTravelPlace } from '../../api';
import { TravelGlyph, TravelHeader } from '../../components/TravelChrome';
import { Icon, Quiet, Strong, color } from '../../components/ui';
import { findForegroundPlace } from '../../foreground-place';
import { useSession } from '../../session';
import { useTravelMode } from '../../travel-mode';

import { s, sf } from '../../layout';
export function TravelLocalHelpScreen() {
  const router = useRouter();
  const { api } = useSession();
  const { palette, countryPack, destinationPlace, offlinePack, isOffline } = useTravelMode();

  const [spotLabel, setSpotLabel] = useState(`${destinationPlace.name} · Finding exact spot…`);
  const [spotCoords, setSpotCoords] = useState<{ latitude: number; longitude: number }>({
    latitude: destinationPlace.latitude,
    longitude: destinationPlace.longitude,
  });
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [medicalPlaces, setMedicalPlaces] = useState<NearbyTravelPlace[]>(() =>
    (offlinePack?.cachedPlaces ?? []).filter(p => p.category === 'medical').slice(0, 3),
  );

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadLocationAndMedical() {
      let lat = destinationPlace.latitude;
      let lng = destinationPlace.longitude;
      try {
        const place = await findForegroundPlace();
        if (!active) return;
        lat = place.latitude;
        lng = place.longitude;
        setSpotCoords({ latitude: lat, longitude: lng });
        setSpotLabel(place.address?.trim() || place.name?.trim() || destinationPlace.name);
      } catch {
        if (active) setSpotLabel(destinationPlace.address || destinationPlace.name);
      }
      if (!api || !active) return;
      try {
        const list = await api.nearbyTravelPlaces({
          latitude: lat,
          longitude: lng,
          category: 'medical',
          radius_meters: 8000,
        });
        if (active && list.length > 0) {
          setMedicalPlaces(list.slice(0, 3));
        }
      } catch {
        // Keep cached offline medical places cleanly.
      }
    }
    void loadLocationAndMedical();
    return () => {
      active = false;
    };
  }, [api, destinationPlace.address, destinationPlace.latitude, destinationPlace.longitude, destinationPlace.name]);

  const callNumber = (num: string) => {
    void Linking.openURL(`tel:${num.replace(/\s+/g, '')}`).catch(() => undefined);
  };

  const openMaps = (lat: number, lng: number) => {
    void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`).catch(() => undefined);
  };

  const handleCopy = async () => {
    try {
      const value = `${spotLabel} (${spotCoords.latitude.toFixed(5)}, ${spotCoords.longitude.toFixed(5)})`;
      if (Platform.OS === 'web') {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(value);
        }
      } else if (requireOptionalNativeModule('ExpoClipboard')) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const Clipboard: typeof import('expo-clipboard') = require('expo-clipboard');
        await Clipboard.setStringAsync(value);
      }
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore if clipboard unavailable.
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag={`${countryPack.name.toUpperCase()} · ${countryPack.emergencyNumber}`}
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
          <Text maxFontSizeMultiplier={1.1} style={styles.headline}>Help in {countryPack.name}.</Text>
          {isOffline ? (
            <Quiet style={{ fontSize: 13 }}>
              Offline · Showing saved numbers and cached places.
            </Quiet>
          ) : null}
        </View>

        <View style={styles.emergencyCard}>
          <Text maxFontSizeMultiplier={1.2} style={styles.emergencyNumber}>{countryPack.emergencyNumber}</Text>
          <Quiet style={styles.emergencySummary}>{countryPack.emergencySummary}</Quiet>
          <Pressable
            onPress={() => callNumber(countryPack.emergencyNumber)}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.callBtn,
              { backgroundColor: palette.accent },
              pressed && { opacity: 0.82 },
            ]}
          >
            <TravelGlyph name="phone" tint={color.white} size={17} />
            <Strong style={{ color: color.white, fontSize: 15 }}>
              Call {countryPack.emergencyNumber}
            </Strong>
          </Pressable>
        </View>

        <View style={[styles.spotCard, { backgroundColor: palette.mist }]}>
          <View style={styles.spotIconCircle}>
            <TravelGlyph name="pin" tint={palette.mistInk} size={17} />
          </View>
          <View style={styles.spotCopy}>
            <Text maxFontSizeMultiplier={1.12} style={styles.spotEyebrow}>Your location, to read out</Text>
            <Text maxFontSizeMultiplier={1.2} style={styles.spotValue} numberOfLines={2}>
              {spotLabel}
            </Text>
          </View>
          <Pressable
            onPress={() => void handleCopy()}
            accessibilityRole="button"
            style={styles.copyBtn}
          >
            <Text maxFontSizeMultiplier={1.2} style={[styles.copyText, { color: palette.accent }]}>
              {copied ? 'Copied' : 'Copy'}
            </Text>
          </Pressable>
        </View>

        <Text maxFontSizeMultiplier={1.12} style={styles.sectionLabel}>NEARBY</Text>

        <View style={styles.listPanel}>
          {countryPack.embassy ? (
            <View style={[styles.row, medicalPlaces.length === 0 && styles.lastRow]}>
              <View style={[styles.rowIcon, { backgroundColor: palette.mist }]}>
                <TravelGlyph name="home" tint={palette.mistInk} size={17} />
              </View>
              <View style={styles.rowCopy}>
                <Strong style={styles.rowTitle}>{countryPack.embassy.shortName}</Strong>
                <Quiet style={styles.rowSub}>{countryPack.embassy.hours}</Quiet>
              </View>
              <Pressable
                onPress={() => callNumber(countryPack.embassy!.phone)}
                accessibilityLabel="Call embassy"
                style={styles.actionCircle}
              >
                <TravelGlyph name="phone" tint={color.ink} size={15} />
              </Pressable>
              <Pressable
                onPress={() => openMaps(countryPack.embassy!.latitude, countryPack.embassy!.longitude)}
                accessibilityLabel="Directions to embassy"
                style={styles.actionCircle}
              >
                <TravelGlyph name="navigation" tint={color.ink} size={15} />
              </Pressable>
            </View>
          ) : null}

          {medicalPlaces.length > 0 ? (
            medicalPlaces.map((place, index) => (
              <View
                key={place.id}
                style={[styles.row, index === medicalPlaces.length - 1 && styles.lastRow]}
              >
                <View style={[styles.rowIcon, { backgroundColor: palette.mist }]}>
                  <TravelGlyph name="medical" tint={palette.mistInk} size={16} />
                </View>
                <View style={styles.rowCopy}>
                  <Strong style={styles.rowTitle}>{place.name}</Strong>
                  <Quiet style={styles.rowSub}>{place.subtitle}</Quiet>
                </View>
                {place.phone ? (
                  <Pressable
                    onPress={() => callNumber(place.phone)}
                    accessibilityLabel={`Call ${place.name}`}
                    style={styles.actionCircle}
                  >
                    <TravelGlyph name="phone" tint={color.ink} size={15} />
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => openMaps(place.latitude, place.longitude)}
                  accessibilityLabel={`Directions to ${place.name}`}
                  style={styles.actionCircle}
                >
                  <TravelGlyph name="navigation" tint={color.ink} size={15} />
                </Pressable>
              </View>
            ))
          ) : (
            <Pressable
              onPress={() => router.push({ pathname: '/travel-nearby', params: { category: 'medical' } })}
              style={[styles.row, styles.lastRow]}
            >
              <View style={[styles.rowIcon, { backgroundColor: palette.mist }]}>
                <TravelGlyph name="medical" tint={palette.mistInk} size={16} />
              </View>
              <View style={styles.rowCopy}>
                <Strong style={styles.rowTitle}>Hospital &amp; pharmacy nearby</Strong>
                <Quiet style={styles.rowSub}>Search live medical help around you</Quiet>
              </View>
              <Icon name="chevron-forward" tint={color.ink} size={16} />
            </Pressable>
          )}
        </View>

        {countryPack.highwayHelpline ? (
          <View style={styles.extraNote}>
            <Quiet style={{ fontSize: 12.5 }}>
              Ambulance {countryPack.ambulanceNumber} · Police {countryPack.policeNumber} · Highway {countryPack.highwayHelpline}
            </Quiet>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(24),
    gap: s(15),
  },
  titleBlock: { gap: s(4) },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(34),
    lineHeight: sf(38),
    letterSpacing: -1,
    color: color.ink,
  },
  emergencyCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(22),
    padding: s(18),
    gap: s(8),
  },
  emergencyNumber: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(48),
    lineHeight: sf(52),
    letterSpacing: -1.4,
    color: color.ink,
  },
  emergencySummary: { fontSize: sf(14), lineHeight: sf(20) },
  callBtn: {
    marginTop: s(6),
    minHeight: s(52),
    borderRadius: s(15),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
  },
  spotCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(11),
    borderRadius: s(17),
    paddingHorizontal: s(14),
    paddingVertical: s(13),
  },
  spotIconCircle: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    backgroundColor: 'rgba(255,255,255,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  spotCopy: { flex: 1, minWidth: 0, gap: 2 },
  spotEyebrow: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12),
    color: color.muted,
  },
  spotValue: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(14),
    lineHeight: sf(19),
    color: color.ink,
  },
  copyBtn: {
    minHeight: s(38),
    paddingHorizontal: s(10),
    justifyContent: 'center',
  },
  copyText: { fontFamily: 'DMSans_700Bold', fontSize: sf(13.5) },
  sectionLabel: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.1,
    color: color.muted,
    marginTop: 2,
  },
  listPanel: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(18),
    paddingHorizontal: s(14),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    paddingVertical: s(13),
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  lastRow: { borderBottomWidth: 0 },
  rowIcon: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: { flex: 1, minWidth: 0, gap: 1 },
  rowTitle: { fontSize: sf(14.5) },
  rowSub: { fontSize: sf(12.5) },
  actionCircle: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  extraNote: { paddingHorizontal: s(4) },
});
