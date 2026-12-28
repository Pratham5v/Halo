import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import {
  TravelGlyph,
  TravelHeader,
  TravelPrimaryButton,
} from '../../components/TravelChrome';
import { AvatarStack, Quiet, Strong, color } from '../../components/ui';
import { getCallWindowStatus } from '../../country-packs';
import { useTravelAudience, useTravelMode } from '../../travel-mode';

import { s, sf } from '../../layout';
export function TravelCityArrivalScreen() {
  const router = useRouter();
  const {
    palette,
    tripScope,
    countryPack,
    homeTimezone,
    destinationTimezone,
    callWindowStartHour,
    callWindowEndHour,
    destinationPlace,
    stayPlace,
    markArrivedInCity,
  } = useTravelMode();
  const { audience } = useTravelAudience();

  const [busy, setBusy] = useState(false);

  const clocks = getCallWindowStatus(
    homeTimezone,
    destinationTimezone,
    new Date(),
    callWindowStartHour,
    callWindowEndHour,
  );

  const handleArriveAndNotify = async () => {
    setBusy(true);
    try {
      await markArrivedInCity(true);
      router.navigate('/');
    } finally {
      setBusy(false);
    }
  };

  const handleQuietContinue = async () => {
    await markArrivedInCity(false);
    router.navigate('/');
  };

  const handleGoToStay = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await markArrivedInCity(false);
      router.replace('/travel-stay');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag={tripScope === 'abroad' ? countryPack.name.toUpperCase() : 'ARRIVED'}
        palette={palette}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        onSos={() => router.push('/sos')}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.badge, { backgroundColor: palette.mist }]}>
          <TravelGlyph name="check" tint={palette.mistInk} size={13} />
          <Text maxFontSizeMultiplier={1.12} style={[styles.badgeText, { color: palette.mistInk }]}>
            {tripScope === 'abroad' ? `Welcome to ${countryPack.name}` : 'Reached destination'}
          </Text>
        </View>

        <View style={styles.titleBlock}>
          <Text maxFontSizeMultiplier={1.1} style={styles.headline}>Welcome to {destinationPlace.name}.</Text>
          <Quiet style={styles.lede}>
            Your local essentials are ready. Let trusted people know you’ve landed safely whenever you’d like.
          </Quiet>
        </View>

        <View style={styles.factsPanel}>
          <View style={styles.factRow}>
            <View style={[styles.factIcon, { backgroundColor: palette.mist }]}>
              <TravelGlyph name="rest" tint={palette.mistInk} size={17} />
            </View>
            <View style={styles.factCopy}>
              <Text maxFontSizeMultiplier={1.12} style={styles.factLabel}>Local time</Text>
              <Strong style={styles.factValue}>{clocks.localTime}</Strong>
              {tripScope === 'abroad' ? (
                <Quiet style={{ fontSize: 12.5 }}>
                  Home {clocks.homeTime} · {clocks.statusLabel}
                </Quiet>
              ) : null}
            </View>
          </View>

          <View style={styles.factRow}>
            <View style={[styles.factIcon, { backgroundColor: palette.mist }]}>
              <TravelGlyph name="phone" tint={palette.mistInk} size={17} />
            </View>
            <View style={styles.factCopy}>
              <Text maxFontSizeMultiplier={1.12} style={styles.factLabel}>Emergency number</Text>
              <Strong style={styles.factValue}>{countryPack.emergencyNumber}</Strong>
              <Quiet style={{ fontSize: 12.5 }}>{countryPack.emergencySummary}</Quiet>
            </View>
          </View>

          <View style={[styles.factRow, styles.lastRow]}>
            <View style={[styles.factIcon, { backgroundColor: palette.mist }]}>
              <TravelGlyph name="home" tint={palette.mistInk} size={17} />
            </View>
            <View style={styles.factCopy}>
              <Text maxFontSizeMultiplier={1.12} style={styles.factLabel}>Saved stay</Text>
              <Strong style={styles.factValue}>{stayPlace.name}</Strong>
              <Text maxFontSizeMultiplier={1.2} style={styles.factSub} numberOfLines={1}>
                {stayPlace.address}
              </Text>
            </View>
          </View>
        </View>

        {audience.peopleCount > 0 ? (
          <View style={styles.circleCard}>
            <AvatarStack names={audience.names} size={32} />
            <Quiet style={{ flex: 1, fontSize: 13 }}>
              <Strong style={{ fontSize: 13 }}>{audience.shortTitle}</Strong> get a short calm note when you send “I’ve arrived”.
            </Quiet>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        <TravelPrimaryButton
          label={busy ? 'Continuing…' : 'Go to my stay'}
          palette={palette}
          onPress={() => void handleGoToStay()}
        />
        {audience.peopleCount > 0 ? (
          <Pressable accessibilityRole="button" disabled={busy}
            onPress={() => void handleArriveAndNotify()} style={styles.skipBtn}>
            <Text maxFontSizeMultiplier={1.2} style={[styles.skipText, { color: palette.accent }]}>
              Send arrival update to {audience.shortTitle}
            </Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={() => void handleQuietContinue()}
            accessibilityRole="button"
            style={styles.skipBtn}
          >
            <Text maxFontSizeMultiplier={1.2} style={styles.skipText}>Open Daybook</Text>
          </Pressable>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: s(22),
    paddingTop: s(14),
    paddingBottom: s(20),
    gap: s(16),
  },
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(11),
    paddingVertical: s(6),
    borderRadius: 999,
  },
  badgeText: { fontFamily: 'DMSans_700Bold', fontSize: sf(12) },
  titleBlock: { gap: s(6) },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(36),
    lineHeight: sf(40),
    letterSpacing: -1,
    color: color.ink,
  },
  lede: { fontSize: sf(15), lineHeight: sf(22) },
  factsPanel: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(20),
    paddingHorizontal: s(16),
  },
  factRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    paddingVertical: s(15),
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  lastRow: { borderBottomWidth: 0 },
  factIcon: {
    width: s(40),
    height: s(40),
    borderRadius: s(20),
    alignItems: 'center',
    justifyContent: 'center',
  },
  factCopy: { flex: 1, minWidth: 0, gap: 2 },
  factLabel: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12),
    color: color.muted,
  },
  factValue: { fontSize: sf(16) },
  factSub: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12.5),
    color: color.muted,
  },
  circleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(17),
    padding: s(13),
  },
  footer: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(14),
    borderTopWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
    gap: s(10),
  },
  skipBtn: {
    minHeight: s(36),
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(13.5),
    color: color.muted,
  },
});
