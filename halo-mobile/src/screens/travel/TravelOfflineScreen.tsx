import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import {
  OfflineKitHero,
  TravelGlyph,
  TravelHeader,
  TravelPrimaryButton,
} from '../../components/TravelChrome';
import { Icon, Quiet, Strong, color } from '../../components/ui';
import { jaipurTripSeed } from '../../travel-data';
import { useTravelMode } from '../../travel-mode';

const OFFLINE_NUMBERS = [
  { label: 'National Emergency', number: '112' },
  { label: 'Ambulance', number: '108' },
  { label: 'Highway Helpline (NH-48)', number: '1033' },
] as const;

export function TravelOfflineScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ setup?: string }>();
  const isSetupFlow = params.setup === '1';

  const { palette, offlineSaved, toggleOfflineSaved, setTravelActive } = useTravelMode();
  const [expandedItemId, setExpandedItemId] = useState<string | null>('stay-details');
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null);

  const handleContinueSetup = async () => {
    if (!offlineSaved) {
      await toggleOfflineSaved();
    }
    await setTravelActive(true);
    router.navigate('/');
  };

  const handleRefreshPack = async () => {
    if (!offlineSaved) {
      await toggleOfflineSaved();
    }
    const now = new Date();
    const formatted = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    setRefreshedAt(`Updated ${formatted} · ${jaipurTripSeed.offlineSizeLabel}`);
  };

  const iconFor = (id: string) =>
    id === 'area-map' ? 'map' : id === 'stay-details' ? 'home' : 'phone';

  const savedLabel = offlineSaved
    ? refreshedAt ?? jaipurTripSeed.offlineSavedAt
    : `Available to download · ${jaipurTripSeed.offlineSizeLabel}`;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag={jaipurTripSeed.modeTag}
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
          <Text style={styles.eyebrow}>TRIP ESSENTIALS</Text>
          <Text style={styles.headline}>
            {offlineSaved ? 'Ready offline.' : 'Save for offline.'}
          </Text>
          <Quiet style={styles.lede}>
            {offlineSaved
              ? 'Your saved essentials stay on this phone for this trip.'
              : 'Download Jaipur maps, stay address, and local help numbers.'}
          </Quiet>
        </View>

        <OfflineKitHero
          palette={palette}
          packTitle="Jaipur trip pack"
          savedDetail={savedLabel}
        />

        <View style={styles.listHead}>
          <Strong style={styles.listHeadTitle}>
            {offlineSaved ? 'What’s saved' : 'Included in pack'}
          </Strong>
          <Quiet style={styles.listHeadRight}>Tap any item to inspect</Quiet>
        </View>

        <View style={styles.kitList}>
          {jaipurTripSeed.offlineItems.map(item => {
            const isOpen = expandedItemId === item.id;
            return (
              <View key={item.id} style={styles.kitCard}>
                <Pressable
                  onPress={() => setExpandedItemId(prev => (prev === item.id ? null : item.id))}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isOpen }}
                  style={({ pressed }) => [styles.kitRow, pressed && { opacity: 0.78 }]}
                >
                  <View style={[styles.kitIcon, { backgroundColor: palette.mist }]}>
                    <TravelGlyph name={iconFor(item.id)} tint={palette.mistInk} size={17} />
                  </View>
                  <View style={styles.kitCopy}>
                    <Strong style={styles.kitTitle}>{item.title}</Strong>
                    <Quiet style={styles.kitSub}>{item.detail}</Quiet>
                  </View>
                  <View
                    style={[
                      styles.savedPill,
                      !offlineSaved && { backgroundColor: palette.mist },
                    ]}
                  >
                    <Text
                      style={[
                        styles.savedText,
                        !offlineSaved && { color: palette.mistInk },
                      ]}
                    >
                      {offlineSaved ? item.status : 'Ready'}
                    </Text>
                  </View>
                </Pressable>

                {isOpen ? (
                  <View style={styles.kitDrawer}>
                    {item.id === 'area-map' ? (
                      <Quiet style={styles.drawerCopy}>
                        Corridor: Gurugram → NH-48 → Jaipur · Stops: {jaipurTripSeed.stops.map(s => s.title).join(', ')}
                      </Quiet>
                    ) : item.id === 'stay-details' ? (
                      <View style={styles.stayDetailRow}>
                        <View style={styles.stayCopy}>
                          <Strong style={styles.stayTitle}>{jaipurTripSeed.stayName}</Strong>
                          <Quiet style={styles.drawerCopy}>{jaipurTripSeed.stayAddress}</Quiet>
                        </View>
                        <Pressable
                          onPress={() =>
                            void Linking.openURL(
                              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(jaipurTripSeed.stayAddress)}`,
                            )
                          }
                          accessibilityRole="button"
                          style={({ pressed }) => [
                            styles.miniAction,
                            { backgroundColor: palette.mist },
                            pressed && { opacity: 0.75 },
                          ]}
                        >
                          <TravelGlyph name="navigation" tint={palette.accent} size={14} />
                          <Text style={[styles.miniActionText, { color: palette.accent }]}>
                            Maps
                          </Text>
                        </Pressable>
                      </View>
                    ) : (
                      <View style={styles.numbersList}>
                        {OFFLINE_NUMBERS.map(entry => (
                          <Pressable
                            key={entry.number}
                            onPress={() => void Linking.openURL(`tel:${entry.number}`)}
                            accessibilityRole="button"
                            style={({ pressed }) => [styles.numberRow, pressed && { opacity: 0.72 }]}
                          >
                            <Text style={styles.numberLabel}>{entry.label}</Text>
                            <View style={styles.numberPill}>
                              <TravelGlyph name="phone" tint={palette.accent} size={13} />
                              <Text style={[styles.numberValue, { color: palette.accent }]}>
                                {entry.number}
                              </Text>
                            </View>
                          </Pressable>
                        ))}
                      </View>
                    )}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>

        <View style={styles.noteStrip}>
          <Text style={styles.noteText}>
            Live location updates and messages need a connection. Calls depend on cellular service.
          </Text>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        {isSetupFlow ? (
          <TravelPrimaryButton
            label="Continue to Travel Daybook"
            icon="arrow-right"
            palette={palette}
            onPress={() => {
              void handleContinueSetup();
            }}
          />
        ) : !offlineSaved ? (
          <TravelPrimaryButton
            label={`Download Jaipur pack (${jaipurTripSeed.offlineSizeLabel})`}
            icon="signal"
            palette={palette}
            onPress={() => {
              void handleRefreshPack();
            }}
          />
        ) : (
          <View style={styles.manageFooterRow}>
            <Pressable
              onPress={() => {
                void handleRefreshPack();
              }}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.secondaryBtn,
                { borderColor: palette.accent },
                pressed && { opacity: 0.75 },
              ]}
            >
              <Icon name="checkmark-circle-outline" tint={palette.accent} size={17} />
              <Strong style={{ fontSize: 14, color: palette.accent }}>Update pack</Strong>
            </Pressable>

            <Pressable
              onPress={() => {
                setRefreshedAt(null);
                void toggleOfflineSaved();
              }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.removeBtn, pressed && { opacity: 0.75 }]}
            >
              <Strong style={{ fontSize: 14, color: color.muted }}>Remove copy</Strong>
            </Pressable>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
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
  },
  listHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  listHeadTitle: { fontSize: 13 },
  listHeadRight: { fontSize: 11.5 },
  kitList: { gap: 10 },
  kitCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 17,
    overflow: 'hidden',
  },
  kitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
  },
  kitIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kitCopy: { flex: 1, minWidth: 0, gap: 2 },
  kitTitle: { fontSize: 15 },
  kitSub: { fontSize: 13, lineHeight: 18 },
  savedPill: {
    backgroundColor: '#E4F2ED',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  savedText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 11.5,
    color: '#16745D',
  },
  kitDrawer: {
    paddingHorizontal: 14,
    paddingBottom: 13,
    paddingTop: 10,
    borderTopWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FAF6F4',
  },
  drawerCopy: { fontSize: 12.5, lineHeight: 18 },
  stayDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stayCopy: { flex: 1, minWidth: 0, gap: 2 },
  stayTitle: { fontSize: 13.5 },
  miniAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  miniActionText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 12,
  },
  numbersList: { gap: 7 },
  numberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  numberLabel: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 13,
    color: color.ink,
  },
  numberPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
  },
  numberValue: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 12.5,
  },
  noteStrip: {
    backgroundColor: '#F6F0EA',
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  noteText: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 12,
    lineHeight: 17,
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
  manageFooterRow: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    backgroundColor: '#FFFCFA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  removeBtn: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
