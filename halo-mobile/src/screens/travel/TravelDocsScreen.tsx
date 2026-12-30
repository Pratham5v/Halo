import { useEffect, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { TravelGlyph, TravelHeader } from '../../components/TravelChrome';
import { Icon, Notice, Quiet, Strong, color } from '../../components/ui';
import { useSession } from '../../session';
import { useTravelMode } from '../../travel-mode';
import {
  pickAndSavePersonalDoc,
  readPersonalDocs,
  removePersonalDoc,
} from '../../personal-docs';
import {
  TRIP_DOC_SLOTS,
  pickAndSaveTripDoc,
  readTripDocs,
  removeTripDoc,
  type SavedTripDoc,
  type TripDocSlotId,
} from '../../trip-docs';

import { s, sf } from '../../layout';
export function TravelDocsScreen() {
  const router = useRouter();
  const { data } = useSession();
  const userId = data?.me.id;
  const { palette } = useTravelMode();

  const [docs, setDocs] = useState<SavedTripDoc[]>([]);
  const [viewingId, setViewingId] = useState<TripDocSlotId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busySlot, setBusySlot] = useState<TripDocSlotId | null>(null);

  const loadCombinedDocs = async (uid: number): Promise<SavedTripDoc[]> => {
    const [tripList, personalList] = await Promise.all([
      readTripDocs(uid),
      readPersonalDocs(uid),
    ]);
    const personalPassport = personalList.find(doc => doc.id === 'passport');
    if (!personalPassport) return tripList;
    return [
      {
        id: 'passport',
        uri: personalPassport.uri,
        addedAt: personalPassport.addedAt,
        localCopy: personalPassport.localCopy,
      },
      ...tripList.filter(doc => doc.id !== 'passport'),
    ];
  };

  useEffect(() => {
    let active = true;
    if (userId === undefined) return;
    void Promise.all([readTripDocs(userId), readPersonalDocs(userId)]).then(
      ([tripList, personalList]) => {
        if (!active) return;
        const personalPassport = personalList.find(doc => doc.id === 'passport');
        const combined: SavedTripDoc[] = personalPassport
          ? [
              {
                id: 'passport',
                uri: personalPassport.uri,
                addedAt: personalPassport.addedAt,
                localCopy: personalPassport.localCopy,
              },
              ...tripList.filter(doc => doc.id !== 'passport'),
            ]
          : tripList;
        setDocs(combined);
      },
    );
    return () => {
      active = false;
    };
  }, [userId]);

  const handleAddOrReplace = async (slotId: TripDocSlotId) => {
    if (userId === undefined || busySlot) return;
    setError(null);
    setBusySlot(slotId);
    try {
      const result =
        slotId === 'passport'
          ? await pickAndSavePersonalDoc(userId, { id: 'passport', title: 'Passport' })
          : await pickAndSaveTripDoc(userId, slotId);
      if (result.error) setError(result.error);
      if (result.docs) setDocs(await loadCombinedDocs(userId));
    } finally {
      setBusySlot(null);
    }
  };

  const handleRemove = async (slotId: TripDocSlotId) => {
    if (userId === undefined) return;
    if (slotId === 'passport') {
      await removePersonalDoc(userId, 'passport');
      await removeTripDoc(userId, 'passport');
    } else {
      await removeTripDoc(userId, slotId);
    }
    setDocs(await loadCombinedDocs(userId));
    if (viewingId === slotId) setViewingId(null);
  };

  const viewingSlot = TRIP_DOC_SLOTS.find(s => s.id === viewingId) ?? null;
  const viewingDoc = viewingId ? docs.find(d => d.id === viewingId) ?? null : null;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag="DEVICE ONLY"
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
          <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>
            {docs.length} OF {TRIP_DOC_SLOTS.length} SAVED
          </Text>
          <Text maxFontSizeMultiplier={1.1} style={styles.headline}>Trip docs.</Text>
          <Quiet style={styles.lede}>On this phone only · passport stays saved after your trip.</Quiet>
        </View>

        <Notice text={error} />

        <View style={styles.list}>
          {TRIP_DOC_SLOTS.map(slot => {
            const saved = docs.find(d => d.id === slot.id);
            const busy = busySlot === slot.id;
            return (
              <Pressable
                key={slot.id}
                onPress={() => {
                  if (saved) setViewingId(slot.id);
                  else void handleAddOrReplace(slot.id);
                }}
                accessibilityRole="button"
                accessibilityLabel={saved ? `View ${slot.title}` : `Add ${slot.title}`}
                style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }]}
              >
                {saved ? (
                  <Image source={{ uri: saved.uri }} style={styles.thumb} resizeMode="cover" />
                ) : (
                  <View style={[styles.iconSlot, { backgroundColor: palette.mist }]}>
                    <TravelGlyph
                      name={slot.id === 'hotel' ? 'home' : 'lock'}
                      tint={palette.mistInk}
                      size={18}
                    />
                  </View>
                )}

                <View style={styles.copy}>
                  <Strong style={styles.cardTitle}>{slot.title}</Strong>
                  <Quiet style={{ fontSize: 12.5 }}>
                    {saved
                      ? `Added ${saved.addedAt || 'today'} · On this phone`
                      : slot.subtitle}
                  </Quiet>
                </View>

                <View
                  style={[
                    styles.actionPill,
                    saved
                      ? { backgroundColor: '#E4F2ED' }
                      : { backgroundColor: palette.mist },
                  ]}
                >
                  <Text maxFontSizeMultiplier={1.2}
                    style={[
                      styles.actionText,
                      { color: saved ? '#16745D' : palette.mistInk },
                    ]}>
                    {busy ? 'Saving…' : saved ? 'View' : 'Add'}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.privacyCard}>
          <TravelGlyph name="lock" tint={color.muted} size={16} />
          <Quiet style={{ flex: 1, fontSize: 12.5 }}>
            Never uploaded to Halo servers or shared with your circle. Passport stays in Safety & SOS.
          </Quiet>
        </View>
      </ScrollView>

      <Modal
        visible={Boolean(viewingDoc && viewingSlot)}
        animationType="fade"
        onRequestClose={() => setViewingId(null)}
      >
        <SafeAreaView edges={['top', 'bottom']} style={styles.viewerPage}>
          <View style={styles.viewerTop}>
            <View style={{ flex: 1 }}>
              <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>ON THIS PHONE ONLY</Text>
              <Text maxFontSizeMultiplier={1.1} style={styles.viewerTitle}>{viewingSlot?.title}</Text>
            </View>
            <Pressable
              onPress={() => setViewingId(null)}
              accessibilityLabel="Close viewer"
              style={styles.closeBtn}
            >
              <Icon name="close-circle-outline" tint={color.ink} size={22} />
            </Pressable>
          </View>

          <View style={styles.viewerBody}>
            {viewingDoc ? (
              <Image
                source={{ uri: viewingDoc.uri }}
                style={styles.fullImage}
                resizeMode="contain"
              />
            ) : null}
          </View>

          <View style={styles.viewerFooter}>
            <Pressable
              onPress={() => {
                if (viewingId) void handleAddOrReplace(viewingId);
              }}
              accessibilityRole="button"
              style={[styles.footerBtn, { backgroundColor: palette.mist }]}
            >
              <Strong style={{ color: palette.mistInk, fontSize: 14.5 }}>Replace</Strong>
            </Pressable>
            <Pressable
              onPress={() => {
                if (viewingId) void handleRemove(viewingId);
              }}
              accessibilityRole="button"
              style={[styles.footerBtn, styles.removeBtn]}
            >
              <Strong style={{ color: '#972B33', fontSize: 14.5 }}>Remove</Strong>
            </Pressable>
          </View>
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
    paddingBottom: s(24),
    gap: s(15),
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
    fontSize: sf(34),
    lineHeight: sf(38),
    letterSpacing: -1,
    color: color.ink,
  },
  lede: { fontSize: sf(14.5), lineHeight: sf(20) },
  list: { gap: s(10) },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(18),
    paddingHorizontal: s(14),
    paddingVertical: s(13),
  },
  thumb: {
    width: s(60),
    height: s(44),
    borderRadius: s(10),
    backgroundColor: '#EFEAF6',
  },
  iconSlot: {
    width: s(44),
    height: s(44),
    borderRadius: s(14),
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  cardTitle: { fontSize: sf(15) },
  actionPill: {
    paddingHorizontal: s(12),
    paddingVertical: s(6),
    borderRadius: 999,
  },
  actionText: { fontFamily: 'DMSans_700Bold', fontSize: sf(12.5) },
  privacyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(15),
    paddingHorizontal: s(14),
    paddingVertical: s(12),
  },
  viewerPage: {
    flex: 1,
    backgroundColor: '#FFFCFA',
    paddingHorizontal: s(20),
    paddingVertical: s(14),
  },
  viewerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    paddingBottom: s(12),
  },
  viewerTitle: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(28),
    lineHeight: sf(32),
    color: color.ink,
  },
  closeBtn: {
    width: s(40),
    height: s(40),
    borderRadius: s(20),
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerBody: {
    flex: 1,
    borderRadius: s(18),
    overflow: 'hidden',
    backgroundColor: '#F6F1FA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullImage: {
    width: '100%',
    height: '100%',
  },
  viewerFooter: {
    flexDirection: 'row',
    gap: s(10),
    paddingTop: s(14),
  },
  footerBtn: {
    flex: 1,
    minHeight: s(48),
    borderRadius: s(14),
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeBtn: {
    backgroundColor: '#FAE9E5',
  },
});
