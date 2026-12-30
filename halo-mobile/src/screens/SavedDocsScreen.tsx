import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  createCustomDocId,
  detectDocRegion,
  getDefaultPersonalDocSlots,
  pickAndSavePersonalDoc,
  readPersonalDocs,
  removePersonalDoc,
  type SavedPersonalDoc,
} from '../personal-docs';
import { s, sf } from '../layout';
import { useSeasonalTheme } from '../seasonal-theme';
import { useSession } from '../session';
import { Button, color, Field, Icon, Notice, Page, Quiet, Strong, type IconName } from '../components/ui';

function slotIcon(kind: 'passport' | 'id' | 'license' | 'insurance' | 'custom'): IconName {
  if (kind === 'passport') return 'book-outline';
  if (kind === 'license') return 'route-outline';
  if (kind === 'insurance') return 'lock-closed-outline';
  return 'document-text-outline';
}

export function SavedDocsScreen() {
  const { data } = useSession();
  const seasonal = useSeasonalTheme();
  const userId = data?.me.id;
  const region = detectDocRegion(data?.me.phone_number);
  const defaultSlots = getDefaultPersonalDocSlots(region);

  const [docs, setDocs] = useState<SavedPersonalDoc[]>([]);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [addingCustom, setAddingCustom] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (userId === undefined) return;
    void readPersonalDocs(userId).then(items => {
      if (active) setDocs(items);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  const customDocs = docs.filter(
    doc => doc.isCustom || !defaultSlots.some(slot => slot.id === doc.id),
  );
  const savedDefaultCount = defaultSlots.filter(slot => docs.some(doc => doc.id === slot.id)).length;
  const viewingDoc = viewingId ? docs.find(doc => doc.id === viewingId) ?? null : null;
  const viewingTitle =
    viewingDoc?.title ??
    defaultSlots.find(slot => slot.id === viewingId)?.title ??
    'Document';

  const back = () => (router.canGoBack() ? router.back() : router.replace('/account'));

  const handleSave = async (slot: { id: string; title: string; isCustom?: boolean }) => {
    if (userId === undefined || busyId) return false;
    setError(null);
    setBusyId(slot.id);
    try {
      const result = await pickAndSavePersonalDoc(userId, slot);
      if (result.error) {
        if (slot.isCustom) setCustomError(result.error);
        else setError(result.error);
        return false;
      }
      if (result.docs) {
        setDocs(result.docs);
        return true;
      }
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (docId: string) => {
    if (userId === undefined) return;
    const next = await removePersonalDoc(userId, docId);
    setDocs(next);
    if (viewingId === docId) setViewingId(null);
  };

  const handleAddCustom = async () => {
    const trimmed = customTitle.trim();
    if (!trimmed) {
      setCustomError('Enter a name for this document.');
      return;
    }
    setCustomError(null);
    const id = createCustomDocId();
    const ok = await handleSave({ id, title: trimmed, isCustom: true });
    if (ok) {
      setCustomTitle('');
      setAddingCustom(false);
    }
  };

  return (
    <Page headerTitle="Saved docs" onBack={back} contentStyle={styles.content}>
      <View style={[styles.trustCard, { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder }]}>
        <View style={styles.trustIcon}>
          <Icon name="lock-closed-outline" size={18} tint={seasonal.accent} />
        </View>
        <View style={styles.trustCopy}>
          <Strong style={{ fontSize: sf(14), color: seasonal.accentText }}>Stored only on this phone</Strong>
          <Quiet style={{ fontSize: sf(12.5), lineHeight: sf(18), color: color.ink }}>
            Not stored on Halo servers or shared with your circles. Kept locally on this device for quick offline access.
          </Quiet>
        </View>
      </View>

      <Notice text={error} />

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Strong style={styles.sectionTitle}>Common documents</Strong>
          <Quiet style={styles.countLabel}>{savedDefaultCount} of {defaultSlots.length} saved</Quiet>
        </View>
        <View style={styles.list}>
          {defaultSlots.map(slot => {
            const saved = docs.find(doc => doc.id === slot.id);
            const busy = busyId === slot.id;
            return (
              <Pressable
                key={slot.id}
                accessibilityRole="button"
                accessibilityLabel={saved ? `View ${slot.title}` : `Add ${slot.title}`}
                onPress={() => {
                  if (saved) setViewingId(slot.id);
                  else void handleSave({ id: slot.id, title: slot.title });
                }}
                style={({ pressed }) => [styles.card, pressed && styles.pressed]}
              >
                {saved ? (
                  <Image source={{ uri: saved.uri }} style={styles.thumb} resizeMode="cover" />
                ) : (
                  <View style={[styles.iconSlot, { backgroundColor: seasonal.accentSoft }]}>
                    <Icon name={slotIcon(slot.kind)} size={19} tint={seasonal.accent} />
                  </View>
                )}
                <View style={styles.copy}>
                  <Strong numberOfLines={1} style={styles.cardTitle}>{slot.title}</Strong>
                  <Quiet numberOfLines={1} style={styles.cardSub}>
                    {saved ? `Added ${saved.addedAt || 'today'} · On this phone` : slot.subtitle}
                  </Quiet>
                </View>
                <View style={[styles.pill, saved ? styles.pillSaved : { backgroundColor: seasonal.accentSoft }]}>
                  <Strong style={{ ...styles.pillText, color: saved ? '#16745D' : seasonal.accentText }}>
                    {busy ? 'Saving…' : saved ? 'View' : 'Add'}
                  </Strong>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      {customDocs.length > 0 ? (
        <View style={styles.section}>
          <Strong style={styles.sectionTitle}>Your other docs</Strong>
          <View style={styles.list}>
            {customDocs.map(doc => {
              const busy = busyId === doc.id;
              return (
                <Pressable
                  key={doc.id}
                  accessibilityRole="button"
                  accessibilityLabel={`View ${doc.title}`}
                  onPress={() => setViewingId(doc.id)}
                  style={({ pressed }) => [styles.card, pressed && styles.pressed]}
                >
                  <Image source={{ uri: doc.uri }} style={styles.thumb} resizeMode="cover" />
                  <View style={styles.copy}>
                    <Strong numberOfLines={1} style={styles.cardTitle}>{doc.title}</Strong>
                    <Quiet numberOfLines={1} style={styles.cardSub}>
                      Added {doc.addedAt || 'today'} · On this phone
                    </Quiet>
                  </View>
                  <View style={[styles.pill, styles.pillSaved]}>
                    <Strong style={{ ...styles.pillText, color: '#16745D' }}>
                      {busy ? 'Saving…' : 'View'}
                    </Strong>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      <Button
        variant="secondary"
        icon="add"
        label="Add another document"
        onPress={() => {
          setCustomTitle('');
          setCustomError(null);
          setAddingCustom(true);
        }}
      />

      <Quiet style={styles.footnote}>
        Removing Halo or clearing app data deletes these copies. Keep your original documents safe too.
      </Quiet>

      {/* Add custom document modal */}
      <Modal
        transparent
        visible={addingCustom}
        animationType="fade"
        onRequestClose={() => {
          if (!busyId) setAddingCustom(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <Pressable
            style={styles.modalDismiss}
            accessibilityRole="button"
            accessibilityLabel="Close add document"
            onPress={() => {
              if (!busyId) setAddingCustom(false);
            }}
          />
          <View style={styles.sheet}>
            <View style={styles.handle} />
            <Text accessibilityRole="header" style={styles.sheetTitle}>Add a document</Text>
            <Field
              label="Document name"
              placeholder="Work badge, Vehicle RC, Insurance…"
              value={customTitle}
              onChangeText={value => {
                setCustomTitle(value);
                if (customError) setCustomError(null);
              }}
              maxLength={40}
              autoCapitalize="sentences"
            />
            <Notice text={customError} />
            <Quiet style={styles.sheetNote}>
              Saved locally on this phone only — never uploaded.
            </Quiet>
            <Button
              label="Choose photo & save"
              busy={Boolean(busyId)}
              disabled={!customTitle.trim() || Boolean(busyId)}
              onPress={() => void handleAddCustom()}
            />
            <Button
              variant="link"
              label="Cancel"
              disabled={Boolean(busyId)}
              onPress={() => setAddingCustom(false)}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Full-screen viewer modal */}
      <Modal
        visible={Boolean(viewingDoc)}
        animationType="fade"
        onRequestClose={() => setViewingId(null)}
      >
        <SafeAreaView edges={['top', 'bottom']} style={styles.viewerPage}>
          <View style={styles.viewerTop}>
            <View style={{ flex: 1 }}>
              <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>ON THIS PHONE ONLY</Text>
              <Text maxFontSizeMultiplier={1.1} style={styles.viewerTitle} numberOfLines={1}>
                {viewingTitle}
              </Text>
            </View>
            <Pressable
              onPress={() => setViewingId(null)}
              accessibilityRole="button"
              accessibilityLabel="Close viewer"
              style={styles.closeBtn}
            >
              <Icon name="close-circle-outline" tint={color.ink} size={22} />
            </Pressable>
          </View>

          <View style={styles.viewerBody}>
            {viewingDoc ? (
              <Image source={{ uri: viewingDoc.uri }} style={styles.fullImage} resizeMode="contain" />
            ) : null}
          </View>

          <View style={styles.viewerFooter}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (!viewingDoc) return;
                void handleSave({
                  id: viewingDoc.id,
                  title: viewingDoc.title,
                  isCustom: viewingDoc.isCustom,
                });
              }}
              style={[styles.footerBtn, { backgroundColor: seasonal.accentSoft }]}
            >
              <Strong style={{ color: seasonal.accentText, fontSize: sf(14.5) }}>
                {busyId && viewingDoc?.id === busyId ? 'Saving…' : 'Replace'}
              </Strong>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (viewingDoc) void handleRemove(viewingDoc.id);
              }}
              style={[styles.footerBtn, styles.removeBtn]}
            >
              <Strong style={{ color: '#972B33', fontSize: sf(14.5) }}>Remove</Strong>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>
    </Page>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: s(28), gap: s(15) },
  trustCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: s(11),
    borderWidth: 1,
    borderRadius: s(16),
    paddingHorizontal: s(14),
    paddingVertical: s(12),
  },
  trustIcon: {
    width: s(32),
    height: s(32),
    borderRadius: s(16),
    backgroundColor: color.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  trustCopy: { flex: 1, minWidth: 0, gap: 2 },
  section: { gap: s(8) },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(8) },
  sectionTitle: { fontSize: sf(15), color: color.ink },
  countLabel: { fontSize: sf(12.5) },
  list: { gap: s(9) },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(16),
    paddingHorizontal: s(13),
    paddingVertical: s(12),
  },
  thumb: {
    width: s(58),
    height: s(42),
    borderRadius: s(10),
    backgroundColor: '#EFEAF6',
  },
  iconSlot: {
    width: s(42),
    height: s(42),
    borderRadius: s(13),
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  cardTitle: { fontSize: sf(15), color: color.ink },
  cardSub: { fontSize: sf(12.5) },
  pill: { paddingHorizontal: s(12), paddingVertical: s(6), borderRadius: 999 },
  pillSaved: { backgroundColor: '#E4F2ED' },
  pillText: { fontSize: sf(12.5), lineHeight: sf(16) },
  footnote: { fontSize: sf(12.5), lineHeight: sf(18), textAlign: 'center', paddingHorizontal: s(8) },
  pressed: { opacity: 0.78 },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(26, 23, 54, 0.38)',
  },
  modalDismiss: { flex: 1 },
  sheet: {
    backgroundColor: color.paper,
    borderTopLeftRadius: s(26),
    borderTopRightRadius: s(26),
    borderTopWidth: 1,
    borderColor: color.line,
    paddingHorizontal: s(20),
    paddingTop: s(10),
    paddingBottom: s(26),
    gap: s(12),
  },
  handle: {
    alignSelf: 'center',
    width: s(38),
    height: s(4),
    borderRadius: s(2),
    backgroundColor: '#D6CADC',
  },
  sheetTitle: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(25),
    lineHeight: sf(30),
    color: color.ink,
  },
  sheetNote: { fontSize: sf(12.5) },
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
  eyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.2,
    color: color.muted,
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
  fullImage: { width: '100%', height: '100%' },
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
  removeBtn: { backgroundColor: '#FAE9E5' },
});
