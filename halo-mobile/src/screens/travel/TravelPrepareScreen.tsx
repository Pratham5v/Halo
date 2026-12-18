import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { TravelAudienceSheet } from '../../components/TravelAudienceSheet';
import {
  MiniTripMap,
  TravelGlyph,
  TravelHeader,
  TravelPrimaryButton,
} from '../../components/TravelChrome';
import { AvatarStack, Icon, Quiet, Strong, color } from '../../components/ui';
import { jaipurTripSeed } from '../../travel-data';
import { useTravelAudience, useTravelMode } from '../../travel-mode';

const RETURN_OPTIONS = ['Mon, 21 Dec', 'Tue, 22 Dec', 'Sun, 20 Dec'] as const;

export function TravelPrepareScreen() {
  const router = useRouter();
  const { palette, offlineSaved, prepared, prepareTrip } = useTravelMode();
  const { audience } = useTravelAudience();
  const [saveOffline, setSaveOffline] = useState(offlineSaved);
  const [audienceOpen, setAudienceOpen] = useState(false);
  const [returnIdx, setReturnIdx] = useState(0);

  const handlePrepare = async () => {
    await prepareTrip(saveOffline);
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
        onBack={() => router.back()}
        onSos={() => router.push('/sos')}
      />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.titleBlock}>
          <Text style={styles.eyebrow}>TRAVEL PLAN</Text>
          <Text style={styles.headline}>A few days away.</Text>
          <Quiet style={styles.lede}>Set the trip up once. Keep the rest simple.</Quiet>
        </View>

        <View style={styles.tripCard}>
          <View style={styles.routeTop}>
            <Text style={styles.routeHeading}>
              {jaipurTripSeed.routeLabelFrom}{' '}
              <Text style={styles.routeConnector}>to</Text>{' '}
              {jaipurTripSeed.routeLabelTo}
            </Text>
            <View style={[styles.roundIcon, { backgroundColor: palette.mist }]}>
              <TravelGlyph name="route" tint={palette.mistInk} size={17} />
            </View>
          </View>

          <MiniTripMap
            palette={palette}
            fromLabel={jaipurTripSeed.routeLabelFrom}
            toLabel={jaipurTripSeed.routeLabelTo}
          />

          <View style={styles.routePoints}>
            <View>
              <Strong style={styles.pointTitle}>{jaipurTripSeed.routeLabelFrom}</Strong>
              <Quiet style={styles.pointSub}>{jaipurTripSeed.originSubtitle}</Quiet>
            </View>
            <View style={styles.pointRight}>
              <Strong style={styles.pointTitle}>{jaipurTripSeed.routeLabelTo}</Strong>
              <Quiet style={styles.pointSub}>{jaipurTripSeed.destinationSubtitle}</Quiet>
            </View>
          </View>
        </View>

        <View style={styles.whenRow}>
          <View style={styles.dateBox}>
            <Text style={styles.dateLabel}>LEAVING</Text>
            <Strong style={styles.dateValue}>{jaipurTripSeed.leavingLabel}</Strong>
          </View>
          <Pressable
            onPress={() => setReturnIdx(prev => (prev + 1) % RETURN_OPTIONS.length)}
            accessibilityRole="button"
            accessibilityLabel="Change return date"
            style={({ pressed }) => [styles.dateBox, pressed && { opacity: 0.78 }]}
          >
            <Text style={styles.dateLabel}>RETURNING</Text>
            <Strong style={styles.dateValue}>{RETURN_OPTIONS[returnIdx]}</Strong>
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
                  ? 'Departure, ETA and arrival updates'
                  : 'Choose a circle or contacts for updates'}
              </Quiet>
            </View>
            <View style={[styles.editPill, { backgroundColor: palette.mist }]}>
              <Text style={[styles.editText, { color: palette.mistInk }]}>EDIT</Text>
            </View>
          </Pressable>
          <View style={styles.privacyRow}>
            <TravelGlyph name="lock" tint={color.muted} size={15} />
            <Text style={styles.privacyText}>
              Live location is off. You choose if it’s shared during the trip.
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
            <Strong style={styles.offlineTitle}>Save Jaipur for offline</Strong>
            <Quiet style={styles.offlineSub}>
              {saveOffline ? 'Included · map, stay & help numbers' : 'Optional · map and key details'}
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
            <Text
              style={[
                styles.downloadText,
                { color: saveOffline ? '#16745D' : palette.accent },
              ]}
            >
              {saveOffline ? '84 MB ✓' : '84 MB ↓'}
            </Text>
          </View>
        </Pressable>
      </ScrollView>

      <View style={styles.footer}>
        <TravelPrimaryButton
          label={prepared ? 'Save trip plan' : 'Prepare my trip'}
          palette={palette}
          onPress={() => {
            void handlePrepare();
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
  page: { flex: 1, backgroundColor: color.paper },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingTop: 8,
    paddingBottom: 18,
    gap: 14,
  },
  titleBlock: { gap: 4 },
  eyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 11,
    letterSpacing: 1.2,
    color: color.muted,
    marginBottom: 4,
  },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: -1.1,
    color: color.ink,
  },
  lede: {
    fontSize: 14.5,
    lineHeight: 20,
    marginTop: 2,
  },
  tripCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 20,
    padding: 14,
    gap: 11,
  },
  routeTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  routeHeading: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 16,
    color: color.ink,
    letterSpacing: -0.3,
  },
  routeConnector: {
    fontFamily: 'DMSans_400Regular',
    color: color.muted,
  },
  roundIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routePoints: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  pointRight: { alignItems: 'flex-end' },
  pointTitle: { fontSize: 12.5 },
  pointSub: { fontSize: 11.5, lineHeight: 16 },
  whenRow: {
    flexDirection: 'row',
    gap: 10,
  },
  dateBox: {
    flex: 1,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 15,
    paddingHorizontal: 13,
    paddingVertical: 11,
    gap: 3,
  },
  dateLabel: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 10.5,
    color: color.muted,
    letterSpacing: 0.5,
  },
  dateValue: { fontSize: 13 },
  shareCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 18,
    padding: 13,
    gap: 10,
  },
  shareTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  shareCopy: { flex: 1, minWidth: 0 },
  shareTitle: { fontSize: 13.5 },
  shareSub: { fontSize: 13, lineHeight: 18 },
  editPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  editText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 11,
    letterSpacing: 0.4,
  },
  privacyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingTop: 9,
    borderTopWidth: 1,
    borderColor: color.line,
  },
  privacyText: {
    flex: 1,
    fontFamily: 'DMSans_400Regular',
    fontSize: 13,
    lineHeight: 18,
    color: color.muted,
  },
  offlineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    backgroundColor: '#FFFCFA',
  },
  offlineCopy: { flex: 1, minWidth: 0 },
  offlineTitle: { fontSize: 13 },
  offlineSub: { fontSize: 11.5, lineHeight: 16 },
  downloadPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  downloadText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 11.5,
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
