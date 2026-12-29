import { useEffect, useState } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import type { TravelSafePlaceRecord } from '../../api';
import { PlacePicker, type JourneyStop } from '../../components/PlacePicker';
import { TravelGlyph, TravelHeader, TravelPrimaryButton } from '../../components/TravelChrome';
import { Icon, Quiet, Strong, color } from '../../components/ui';
import { useSession } from '../../session';
import { useTravelMode } from '../../travel-mode';
import { readPlacePrivateNotes, savePlacePrivateNote } from '../../travel-reminders';

import { s, sf } from '../../layout';
const KIND_LABELS: Record<TravelSafePlaceRecord['kind'], string> = {
  stay: 'STAY',
  relative: 'RELATIVE',
  work: 'OFFICE',
  other: 'SAFE BASE',
};

export function TravelPlacesScreen() {
  const router = useRouter();
  const { data } = useSession();
  const userId = data?.me.id;
  const { palette, safePlaces, destinationPlace, updateSafePlaces } = useTravelMode();

  const [pickingKind, setPickingKind] = useState<TravelSafePlaceRecord['kind'] | null>(null);
  const [privateNotes, setPrivateNotes] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<TravelSafePlaceRecord | null>(null);
  const [draftLabel, setDraftLabel] = useState('');
  const [draftPhone, setDraftPhone] = useState('');
  const [draftLocalNote, setDraftLocalNote] = useState('');
  const [draftPrivateCode, setDraftPrivateCode] = useState('');

  useEffect(() => {
    let active = true;
    if (userId === undefined) return;
    void readPlacePrivateNotes(userId).then(notes => {
      if (active) setPrivateNotes(notes);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  const openEditor = (place: TravelSafePlaceRecord) => {
    setEditing(place);
    setDraftLabel(place.label);
    setDraftPhone(place.phone ?? '');
    setDraftLocalNote(place.local_note ?? '');
    setDraftPrivateCode(privateNotes[place.id] ?? '');
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    const updated: TravelSafePlaceRecord = {
      ...editing,
      label: draftLabel.trim() || editing.label,
      phone: draftPhone.trim(),
      local_note: draftLocalNote.trim(),
    };
    const nextList = safePlaces.map(item => (item.id === updated.id ? updated : item));
    void updateSafePlaces(nextList);
    if (userId !== undefined) {
      const nextNotes = await savePlacePrivateNote(userId, updated.id, draftPrivateCode);
      setPrivateNotes(nextNotes);
    }
    setEditing(null);
  };

  const handleChoose = (chosen: JourneyStop) => {
    if (!pickingKind) return;
    const next: TravelSafePlaceRecord = {
      id: `place-${Date.now()}`,
      label: chosen.label,
      kind: pickingKind,
      address: chosen.place?.address || chosen.label,
      latitude: chosen.place?.latitude ?? destinationPlace.latitude,
      longitude: chosen.place?.longitude ?? destinationPlace.longitude,
    };
    void updateSafePlaces([...safePlaces, next]);
    setPickingKind(null);
  };

  useEffect(() => {
    if (Platform.OS !== 'android' || !pickingKind) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setPickingKind(null);
      return true;
    });
    return () => sub.remove();
  }, [pickingKind]);

  if (pickingKind) {
    return (
      <PlacePicker
        origin={false}
        onChoose={handleChoose}
        onBack={() => setPickingKind(null)}
      />
    );
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag="MY PLACES"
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
          <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>PRIVATE TO THIS TRIP</Text>
          <Text maxFontSizeMultiplier={1.1} style={styles.headline}>My places.</Text>
          <Quiet style={styles.lede}>
            Your hotel, hostel or a relative’s place — saved offline and cleared when your trip ends.
          </Quiet>
        </View>

        <View style={styles.listPanel}>
          {safePlaces.map((place, index) => {
            const doorNote = privateNotes[place.id];
            return (
              <View
                key={place.id}
                style={[styles.row, index === safePlaces.length - 1 && styles.lastRow]}
              >
                <Pressable
                  onPress={() =>
                    router.push({ pathname: '/travel-stay', params: { placeId: place.id } })
                  }
                  accessibilityRole="button"
                  style={styles.rowMain}
                >
                  <View style={[styles.iconCircle, { backgroundColor: palette.mist }]}>
                    <TravelGlyph
                      name={place.kind === 'stay' ? 'home' : 'pin'}
                      tint={palette.mistInk}
                      size={17}
                    />
                  </View>
                  <View style={styles.copy}>
                    <Text maxFontSizeMultiplier={1.12} style={styles.kindTag}>{KIND_LABELS[place.kind]}</Text>
                    <Strong style={styles.placeTitle}>{place.label}</Strong>
                    {place.address ? (
                      <Text maxFontSizeMultiplier={1.2} style={styles.placeAddress} numberOfLines={1}>
                        {place.address}
                      </Text>
                    ) : null}
                    {(place.phone || doorNote) ? (
                      <Text maxFontSizeMultiplier={1.1} style={[styles.metaLine, { color: palette.mistInk }]} numberOfLines={1}>
                        {[doorNote ? `Private: ${doorNote}` : null, place.phone || null]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
                {place.phone ? (
                  <Pressable
                    onPress={() =>
                      void Linking.openURL(`tel:${place.phone!.replace(/\s+/g, '')}`).catch(() => undefined)
                    }
                    accessibilityLabel={`Call ${place.label}`}
                    style={styles.smallCircle}
                  >
                    <TravelGlyph name="phone" tint={color.ink} size={14} />
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => openEditor(place)}
                  accessibilityLabel={`Edit ${place.label}`}
                  style={styles.smallCircle}
                >
                  <Icon name="pencil-outline" tint={color.ink} size={14} />
                </Pressable>
                {safePlaces.length > 1 ? (
                  <Pressable
                    onPress={() => {
                      void updateSafePlaces(safePlaces.filter(item => item.id !== place.id));
                      if (userId !== undefined) {
                        void savePlacePrivateNote(userId, place.id, '').then(setPrivateNotes);
                      }
                    }}
                    accessibilityLabel={`Remove ${place.label}`}
                    style={styles.smallCircle}
                  >
                    <Icon name="close-circle-outline" tint={color.muted} size={15} />
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>

        <Text maxFontSizeMultiplier={1.12} style={styles.sectionLabel}>ADD A PRIVATE PLACE</Text>
        <View style={styles.addRow}>
          {([
            { kind: 'stay' as const, label: 'Hotel / hostel' },
            { kind: 'relative' as const, label: 'Relative' },
            { kind: 'work' as const, label: 'Office' },
          ]).map(item => (
            <Pressable
              key={item.kind}
              onPress={() => setPickingKind(item.kind)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.addChip, pressed && { opacity: 0.78 }]}
            >
              <Icon name="add" tint={palette.accent} size={15} />
              <Strong style={{ fontSize: 13 }}>{item.label}</Strong>
            </Pressable>
          ))}
        </View>

        <Pressable
          onPress={() => router.push({ pathname: '/travel-nearby', params: { category: 'all' } })}
          accessibilityRole="button"
          style={({ pressed }) => [styles.publicCard, pressed && { opacity: 0.78 }]}
        >
          <View style={[styles.iconCircle, { backgroundColor: palette.softBg }]}>
            <TravelGlyph name="map" tint={palette.mistInk} size={17} />
          </View>
          <View style={styles.copy}>
            <Text maxFontSizeMultiplier={1.12} style={styles.kindTag}>PUBLIC SPACES</Text>
            <Strong style={styles.placeTitle}>Hospitals, pharmacies &amp; cafés</Strong>
            <Quiet style={{ fontSize: 12.5 }}>Shown separately from your private places</Quiet>
          </View>
          <Icon name="chevron-forward" tint={color.ink} size={16} />
        </Pressable>
      </ScrollView>

      <Modal
        visible={Boolean(editing)}
        animationType="slide"
        onRequestClose={() => setEditing(null)}
      >
        <SafeAreaView edges={['top', 'bottom']} style={styles.modalPage}>
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior="padding"
          >
            <View style={styles.modalHead}>
              <Text maxFontSizeMultiplier={1.1} style={styles.headline}>Edit place.</Text>
              <Pressable
                onPress={() => setEditing(null)}
                accessibilityLabel="Close editor"
                style={styles.smallCircle}
              >
                <Icon name="close-circle-outline" tint={color.ink} size={18} />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.modalBody}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.field}>
                <Text maxFontSizeMultiplier={1.12} style={styles.fieldLabel}>NAME</Text>
                <TextInput
                  value={draftLabel}
                  onChangeText={setDraftLabel}
                  placeholder="Hotel or place name"
                  placeholderTextColor={color.muted}
                  style={styles.input}
                  maxLength={80}
                />
              </View>

              <View style={styles.field}>
                <Text maxFontSizeMultiplier={1.12} style={styles.fieldLabel}>RECEPTION / LOCAL PHONE</Text>
                <TextInput
                  value={draftPhone}
                  onChangeText={setDraftPhone}
                  placeholder="+351 ..."
                  placeholderTextColor={color.muted}
                  keyboardType="phone-pad"
                  style={styles.input}
                  maxLength={32}
                />
              </View>

              <View style={styles.field}>
                <Text maxFontSizeMultiplier={1.12} style={styles.fieldLabel}>NOTE FOR DRIVER (LOCAL SCRIPT)</Text>
                <TextInput
                  value={draftLocalNote}
                  onChangeText={setDraftLocalNote}
                  placeholder="Optional phrase or landmark to show drivers"
                  placeholderTextColor={color.muted}
                  style={styles.input}
                  maxLength={200}
                />
              </View>

              <View style={styles.field}>
                <Text maxFontSizeMultiplier={1.12} style={styles.fieldLabel}>ROOM / DOOR CODE · THIS PHONE ONLY</Text>
                <TextInput
                  value={draftPrivateCode}
                  onChangeText={setDraftPrivateCode}
                  placeholder="e.g. Room 304 · Gate #4821"
                  placeholderTextColor={color.muted}
                  style={styles.input}
                  maxLength={80}
                />
                <Quiet style={{ fontSize: 12 }}>
                  Stored only in encrypted device storage and wiped when this trip ends.
                </Quiet>
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TravelPrimaryButton
                label="Save details"
                palette={palette}
                onPress={() => void handleSaveEdit()}
              />
            </View>
          </KeyboardAvoidingView>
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
    gap: s(6),
    paddingVertical: s(13),
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  lastRow: { borderBottomWidth: 0 },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(11),
    minWidth: 0,
  },
  iconCircle: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: { flex: 1, minWidth: 0, gap: 1 },
  kindTag: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10),
    letterSpacing: 0.7,
    color: color.muted,
  },
  placeTitle: { fontSize: sf(15) },
  placeAddress: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12.5),
    color: color.muted,
  },
  metaLine: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
    marginTop: 2,
  },
  smallCircle: {
    width: s(32),
    height: s(32),
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionLabel: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.1,
    color: color.muted,
  },
  addRow: { flexDirection: 'row', flexWrap: 'wrap', gap: s(9) },
  addChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    paddingHorizontal: s(13),
    paddingVertical: s(10),
    borderRadius: 999,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
  },
  publicCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(11),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(18),
    padding: s(14),
  },
  modalPage: {
    flex: 1,
    backgroundColor: color.paper,
  },
  modalHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(22),
    paddingTop: s(14),
    paddingBottom: s(8),
  },
  modalBody: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(24),
    gap: s(16),
  },
  field: { gap: s(6) },
  fieldLabel: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 0.9,
    color: color.muted,
  },
  input: {
    minHeight: s(48),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(14),
    paddingHorizontal: s(14),
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(15),
    color: color.ink,
  },
  modalFooter: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(14),
    borderTopWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
  },
});
