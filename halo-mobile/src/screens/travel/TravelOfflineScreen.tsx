import { useCallback, useEffect, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { MedicalIDCard, medicalIdSummaryLine } from '../../components/MedicalIDCard';
import {
  OfflineKitHero,
  TravelGlyph,
  TravelHeader,
  TravelPrimaryButton,
} from '../../components/TravelChrome';
import { Icon, Quiet, Strong, color } from '../../components/ui';
import { useSession } from '../../session';
import { useTravelMode } from '../../travel-mode';
import { readPersonalDocs } from '../../personal-docs';
import { TRIP_DOC_SLOTS, readTripDocs } from '../../trip-docs';
import { DEFAULT_MEDICAL_ID, readAvatarChoice, readMedicalId, type MedicalId } from '../../user-preferences';

import { s, sf } from '../../layout';
const INDIA_OFFLINE_NUMBERS = [
  { label: 'National Emergency', number: '112' },
  { label: 'Ambulance', number: '108' },
  { label: 'Highway Helpline', number: '1033' },
] as const;

export function TravelOfflineScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ setup?: string }>();
  const isSetupFlow = params.setup === '1';
  const { api, data, account } = useSession();
  const userId = data?.me.id;

  const {
    palette,
    countryPack,
    pocketChecklist,
    offlineSaved,
    offlinePack,
    originPlace,
    destinationPlace,
    stayPlace,
    stops,
    saveOfflineBundle,
    removeOfflineBundle,
    setTravelActive,
  } = useTravelMode();

  const offlineNumbers = countryPack.embassy
    ? [
        { label: `${countryPack.name} Emergency`, number: countryPack.emergencyNumber },
        { label: countryPack.embassy.shortName, number: countryPack.embassy.phone },
        ...(countryPack.embassy.emergencyPhone
          ? [{ label: 'Embassy emergency line', number: countryPack.embassy.emergencyPhone }]
          : []),
      ]
    : INDIA_OFFLINE_NUMBERS;

  const pocketDone = pocketChecklist.filter(item => item.checked).length;

  const [expandedItemId, setExpandedItemId] = useState<string | null>('stay-details');
  const [busy, setBusy] = useState(false);
  const [medicalId, setMedicalId] = useState<MedicalId>(DEFAULT_MEDICAL_ID);
  const [avatarChoice, setAvatarChoice] = useState<string | null>(null);
  const [medicalOpen, setMedicalOpen] = useState(false);
  const [docsCount, setDocsCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (userId === undefined) return;
      void Promise.all([readTripDocs(userId), readPersonalDocs(userId)]).then(
        ([tripList, personalList]) => {
          if (!active) return;
          const ids = new Set(tripList.map(doc => doc.id));
          if (personalList.some(doc => doc.id === 'passport')) ids.add('passport');
          setDocsCount(ids.size);
        },
      );
      return () => {
        active = false;
      };
    }, [userId]),
  );

  useEffect(() => {
    let active = true;
    if (userId === undefined) return;
    void Promise.all([
      readMedicalId(userId, account === 'Maya').catch(() => DEFAULT_MEDICAL_ID),
      readAvatarChoice(userId).catch(() => null),
    ]).then(([med, choice]) => {
      if (!active) return;
      setMedicalId(med);
      setAvatarChoice(choice);
    });
    return () => { active = false; };
  }, [account, userId]);

  const handleSaveOrRefresh = async () => {
    setBusy(true);
    try {
      let cachedPlaces = offlinePack?.cachedPlaces;
      if (api) {
        try {
          cachedPlaces = await api.nearbyTravelPlaces({
            latitude: destinationPlace.latitude,
            longitude: destinationPlace.longitude,
            category: 'all',
            radius_meters: 9000,
          });
        } catch {
          // Proceed cleanly with route + stops even if nearby fetch fails.
        }
      }
      await saveOfflineBundle(cachedPlaces);
    } finally {
      setBusy(false);
    }
  };

  const handleContinueSetup = async () => {
    if (!offlineSaved) {
      await handleSaveOrRefresh();
    }
    await setTravelActive(true);
    router.navigate('/');
  };

  const iconFor = (id: string) =>
    id === 'area-map' ? 'map' : id === 'stay-details' ? 'home' : 'phone';

  const savedLabel = offlineSaved
    ? `${offlinePack?.savedAt || 'Saved'} · Route & ${stops.length} stops`
    : 'Save route, stops & help contacts for offline use';

  const items = [
    {
      id: 'area-map',
      title: 'Area map & stops',
      detail: `${originPlace.name} → ${destinationPlace.name} (${stops.length} stops)`,
      status: offlineSaved ? 'Saved' : 'Ready',
    },
    {
      id: 'stay-details',
      title: 'Stay details',
      detail: stayPlace.name,
      status: offlineSaved ? 'Saved' : 'Ready',
    },
    {
      id: 'help-contacts',
      title: 'Help contacts',
      detail: `${offlineNumbers.length} numbers + nearby places`,
      status: offlineSaved ? 'Saved' : 'Ready',
    },
  ];

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag={`TRAVEL · ${destinationPlace.name.toUpperCase()}`}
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
          <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>TRIP ESSENTIALS</Text>
          <Text maxFontSizeMultiplier={1.1} style={styles.headline}>
            {offlineSaved ? 'Ready offline.' : 'Save for offline.'}
          </Text>
          <Quiet style={styles.lede}>
            {offlineSaved
              ? 'Your saved trip route, stops, and contacts stay stored on this device.'
              : `Download ${destinationPlace.name} route, stay address, and local help numbers.`}
          </Quiet>
        </View>

        <OfflineKitHero
          palette={palette}
          packTitle={`${destinationPlace.name} trip pack`}
          savedDetail={savedLabel}
        />

        <View style={styles.listHead}>
          <Strong style={styles.listHeadTitle}>
            {offlineSaved ? 'What’s saved' : 'Included in pack'}
          </Strong>
          <Quiet style={styles.listHeadRight}>Tap any item to inspect</Quiet>
        </View>

        <View style={styles.kitList}>
          {items.map(item => {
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
                    <Text maxFontSizeMultiplier={1.2}
                      style={[
                        styles.savedText,
                        !offlineSaved && { color: palette.mistInk },
                      ]}>
                      {item.status}
                    </Text>
                  </View>
                </Pressable>

                {isOpen ? (
                  <View style={styles.kitDrawer}>
                    {item.id === 'area-map' ? (
                      <Quiet style={styles.drawerCopy}>
                        Corridor: {originPlace.name} → {destinationPlace.name} · Stops: {stops.map(s => s.title).join(', ')}
                      </Quiet>
                    ) : item.id === 'stay-details' ? (
                      <View style={styles.stayDetailRow}>
                        <View style={styles.stayCopy}>
                          <Strong style={styles.stayTitle}>{stayPlace.name}</Strong>
                          <Quiet style={styles.drawerCopy}>{stayPlace.address || stayPlace.name}</Quiet>
                        </View>
                        <Pressable
                          onPress={() => {
                            const query =
                              stayPlace.latitude && stayPlace.longitude
                                ? `${stayPlace.latitude},${stayPlace.longitude}`
                                : stayPlace.address || stayPlace.name;
                            void Linking.openURL(
                              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`,
                            );
                          }}
                          accessibilityRole="button"
                          style={({ pressed }) => [
                            styles.miniAction,
                            { backgroundColor: palette.mist },
                            pressed && { opacity: 0.75 },
                          ]}
                        >
                          <TravelGlyph name="navigation" tint={palette.accent} size={14} />
                          <Text maxFontSizeMultiplier={1.2} style={[styles.miniActionText, { color: palette.accent }]}>
                            Maps
                          </Text>
                        </Pressable>
                      </View>
                    ) : (
                      <View style={styles.numbersList}>
                        {offlineNumbers.map(entry => (
                          <Pressable
                            key={entry.number}
                            onPress={() => void Linking.openURL(`tel:${entry.number.replace(/\s+/g, '')}`)}
                            accessibilityRole="button"
                            style={({ pressed }) => [styles.numberRow, pressed && { opacity: 0.72 }]}
                          >
                            <Text maxFontSizeMultiplier={1.12} style={styles.numberLabel}>{entry.label}</Text>
                            <View style={styles.numberPill}>
                              <TravelGlyph name="phone" tint={palette.accent} size={13} />
                              <Text maxFontSizeMultiplier={1.2} style={[styles.numberValue, { color: palette.accent }]}>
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
          <View style={styles.kitCard}>
            <Pressable
              onPress={() => setMedicalOpen(true)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.kitRow, pressed && { opacity: 0.78 }]}
            >
              <View style={[styles.kitIcon, { backgroundColor: '#FAE9E5' }]}>
                <Icon name="person-circle-outline" tint="#AE301D" size={19} />
              </View>
              <View style={styles.kitCopy}>
                <Strong style={styles.kitTitle}>Medical ID</Strong>
                <Quiet style={styles.kitSub}>{medicalIdSummaryLine(medicalId)}</Quiet>
              </View>
              <View style={[styles.savedPill, { backgroundColor: '#FAE9E5' }]}>
                <Text maxFontSizeMultiplier={1.2} style={[styles.savedText, { color: '#AE301D' }]}>View</Text>
              </View>
            </Pressable>
          </View>

          <View style={styles.kitCard}>
            <Pressable
              onPress={() => router.push('/travel-pocket-check')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.kitRow, pressed && { opacity: 0.78 }]}
            >
              <View style={[styles.kitIcon, { backgroundColor: palette.mist }]}>
                <TravelGlyph name="check" tint={palette.mistInk} size={17} />
              </View>
              <View style={styles.kitCopy}>
                <Strong style={styles.kitTitle}>Pocket check</Strong>
                <Quiet style={styles.kitSub}>
                  {pocketDone} of {pocketChecklist.length} essentials checked
                </Quiet>
              </View>
              <View style={[styles.savedPill, { backgroundColor: palette.mist }]}>
                <Text maxFontSizeMultiplier={1.2} style={[styles.savedText, { color: palette.mistInk }]}>Open</Text>
              </View>
            </Pressable>
          </View>

          <View style={styles.kitCard}>
            <Pressable
              onPress={() => router.push('/travel-docs')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.kitRow, pressed && { opacity: 0.78 }]}
            >
              <View style={[styles.kitIcon, { backgroundColor: palette.mist }]}>
                <TravelGlyph name="lock" tint={palette.mistInk} size={17} />
              </View>
              <View style={styles.kitCopy}>
                <Strong style={styles.kitTitle}>Trip docs</Strong>
                <Quiet style={styles.kitSub}>
                  {docsCount > 0
                    ? `${docsCount} of ${TRIP_DOC_SLOTS.length} saved · On this phone only`
                    : 'Passport, visa & voucher · Never uploaded'}
                </Quiet>
              </View>
              <View style={[styles.savedPill, { backgroundColor: docsCount > 0 ? '#E4F2ED' : palette.mist }]}>
                <Text maxFontSizeMultiplier={1.12} style={[styles.savedText, { color: docsCount > 0 ? '#16745D' : palette.mistInk }]}>
                  {docsCount > 0 ? 'View' : 'Add'}
                </Text>
              </View>
            </Pressable>
          </View>
        </View>

        <View style={styles.noteStrip}>
          <Text maxFontSizeMultiplier={1.2} style={styles.noteText}>
            Live location updates and messages need a connection. Calls depend on cellular service.
          </Text>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        {isSetupFlow ? (
          <TravelPrimaryButton
            label={busy ? 'Saving pack…' : 'Continue to Travel Daybook'}
            icon="arrow-right"
            palette={palette}
            onPress={() => {
              if (!busy) void handleContinueSetup();
            }}
          />
        ) : !offlineSaved ? (
          <TravelPrimaryButton
            label={busy ? 'Saving…' : `Save ${destinationPlace.name} offline`}
            icon="signal"
            palette={palette}
            onPress={() => {
              if (!busy) void handleSaveOrRefresh();
            }}
          />
        ) : (
          <View style={styles.manageFooterRow}>
            <Pressable
              onPress={() => {
                if (!busy) void handleSaveOrRefresh();
              }}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.secondaryBtn,
                { borderColor: palette.accent },
                pressed && { opacity: 0.75 },
              ]}
            >
              <Icon name="checkmark-circle-outline" tint={palette.accent} size={17} />
              <Strong style={{ fontSize: 14, color: palette.accent }}>
                {busy ? 'Updating…' : 'Update pack'}
              </Strong>
            </Pressable>

            <Pressable
              onPress={() => {
                void removeOfflineBundle();
              }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.removeBtn, pressed && { opacity: 0.75 }]}
            >
              <Strong style={{ fontSize: 14, color: color.muted }}>Remove copy</Strong>
            </Pressable>
          </View>
        )}
      </View>
      <Modal visible={medicalOpen} animationType="slide" onRequestClose={() => setMedicalOpen(false)}>
        <MedicalIDCard
          fullName={[data?.me.first_name, data?.me.last_name].filter(Boolean).join(' ') || 'Halo user'}
          phoneNumber={data?.me.phone_number || undefined}
          portrait={avatarChoice ?? undefined}
          medicalId={medicalId}
          contacts={data?.emergencyContacts ?? []}
          onClose={() => setMedicalOpen(false)}
          onEditProfile={() => {
            setMedicalOpen(false);
            router.navigate('/account');
          }}
        />
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: s(22),
    paddingTop: s(8),
    paddingBottom: s(18),
    gap: s(14),
  },
  titleBlock: { gap: s(4) },
  eyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.2,
    color: color.muted,
    marginBottom: s(4),
  },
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
  },
  listHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  listHeadTitle: { fontSize: sf(13) },
  listHeadRight: { fontSize: sf(11.5) },
  kitList: { gap: s(10) },
  kitCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(17),
    overflow: 'hidden',
  },
  kitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(14),
    padding: s(14),
  },
  kitIcon: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    alignItems: 'center',
    justifyContent: 'center',
  },
  kitCopy: { flex: 1, minWidth: 0, gap: 2 },
  kitTitle: { fontSize: sf(15) },
  kitSub: { fontSize: sf(13), lineHeight: sf(18) },
  savedPill: {
    backgroundColor: '#E4F2ED',
    paddingHorizontal: s(10),
    paddingVertical: s(5),
    borderRadius: 999,
  },
  savedText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
    color: '#16745D',
  },
  kitDrawer: {
    paddingHorizontal: s(14),
    paddingBottom: s(13),
    paddingTop: s(10),
    borderTopWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FAF6F4',
  },
  drawerCopy: { fontSize: sf(12.5), lineHeight: sf(18) },
  stayDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
  },
  stayCopy: { flex: 1, minWidth: 0, gap: 2 },
  stayTitle: { fontSize: sf(13.5) },
  miniAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    paddingHorizontal: s(11),
    paddingVertical: s(7),
    borderRadius: 999,
  },
  miniActionText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12),
  },
  numbersList: { gap: s(7) },
  numberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: s(4),
  },
  numberLabel: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(13),
    color: color.ink,
  },
  numberPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    paddingHorizontal: s(9),
    paddingVertical: s(4),
    borderRadius: 999,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
  },
  numberValue: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12.5),
  },
  noteStrip: {
    backgroundColor: '#F6F0EA',
    borderRadius: s(14),
    paddingHorizontal: s(13),
    paddingVertical: s(11),
  },
  noteText: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12),
    lineHeight: sf(17),
    color: color.muted,
  },
  footer: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(14),
    backgroundColor: color.paper,
    borderTopWidth: 1,
    borderColor: color.line,
  },
  manageFooterRow: {
    flexDirection: 'row',
    gap: s(10),
  },
  secondaryBtn: {
    flex: 1,
    minHeight: s(48),
    borderRadius: s(14),
    borderWidth: 1.5,
    backgroundColor: '#FFFCFA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(7),
  },
  removeBtn: {
    minHeight: s(48),
    paddingHorizontal: s(16),
    borderRadius: s(14),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
