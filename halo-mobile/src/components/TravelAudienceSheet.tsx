import { requireOptionalNativeModule } from 'expo';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useTravelAudience, useTravelMode } from '../travel-mode';
import { Avatar, AvatarStack, Button, Icon, Notice, Quiet, Strong, color } from './ui';

import { s, sf } from '../layout';
const contactsSupported = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoContacts');

function normalizePhone(raw?: string) {
  if (!raw) return '';
  const cleaned = raw.replace(/[()\s-]/g, '');
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) return cleaned;
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length > 10 && digits.startsWith('91') && digits.length === 12) return `+${digits}`;
  return cleaned;
}

export function TravelAudienceSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { palette } = useTravelMode();
  const {
    audience,
    toggleAudienceCircle,
    toggleAudienceContact,
    addCustomAudienceContact,
    removeCustomAudienceContact,
  } = useTravelAudience();

  const [addingContact, setAddingContact] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setAddingContact(false);
    setNameInput('');
    setPhoneInput('');
    setError(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handlePickFromPhone = async () => {
    if (!contactsSupported) return;
    setBusy(true);
    setError(null);
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Contacts: typeof import('expo-contacts') = require('expo-contacts');
      const permission = await Contacts.requestPermissionsAsync();
      if (!permission.granted) {
        setError('Allow contacts access to pick a phone contact.');
        return;
      }
      const picked = await Contacts.Contact.presentPicker();
      if (!picked) return;
      const details = await picked.getDetails([
        Contacts.ContactField.FULL_NAME,
        Contacts.ContactField.GIVEN_NAME,
        Contacts.ContactField.FAMILY_NAME,
        Contacts.ContactField.PHONES,
      ]);
      const pickedName = (
        details.fullName || [details.givenName, details.familyName].filter(Boolean).join(' ')
      ).trim();
      const pickedPhone = normalizePhone(details.phones?.[0]?.number);
      if (!pickedName) {
        setError('The selected contact has no name.');
        return;
      }
      await addCustomAudienceContact(pickedName.slice(0, 80), pickedPhone || undefined);
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t pick a contact right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddManual = async () => {
    const clean = nameInput.trim();
    if (!clean) {
      setError('Enter a contact name.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const normalized = phoneInput.trim() ? normalizePhone(phoneInput) : undefined;
      await addCustomAudienceContact(clean.slice(0, 80), normalized);
      resetForm();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <Pressable style={styles.dismissArea} accessibilityLabel="Close" onPress={handleClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />

          <View style={styles.headerRow}>
            <View style={styles.headerCopy}>
              <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>TRIP UPDATES</Text>
              <Text maxFontSizeMultiplier={1.1} style={styles.title}>Who’s in the loop?</Text>
              <Quiet style={styles.sub}>
                Pick circles of care, individual contacts, or both.
              </Quiet>
            </View>
            <Pressable
              onPress={handleClose}
              accessibilityRole="button"
              accessibilityLabel="Close sheet"
              style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.7 }]}
            >
              <Icon name="close-circle-outline" size={22} tint={color.muted} />
            </Pressable>
          </View>

          <Notice text={error} />

          <ScrollView
            style={styles.listScroll}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text maxFontSizeMultiplier={1.12} style={styles.sectionLabel}>CIRCLES OF CARE</Text>
            {audience.availableCircles.length ? (
              <View style={styles.panel}>
                {audience.availableCircles.map((circle, index) => {
                  const selected = audience.selectedCircleIds.includes(circle.id);
                  return (
                    <Pressable
                      key={circle.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      onPress={() => {
                        void toggleAudienceCircle(circle.id);
                      }}
                      style={({ pressed }) => [
                        styles.row,
                        index === audience.availableCircles.length - 1 && styles.lastRow,
                        pressed && { opacity: 0.72 },
                      ]}
                    >
                      {circle.memberNames.length ? (
                        <AvatarStack names={circle.memberNames} size={32} />
                      ) : (
                        <View style={[styles.circleFallback, { backgroundColor: palette.mist }]}>
                          <Icon name="people-outline" tint={palette.mistInk} size={16} />
                        </View>
                      )}
                      <View style={styles.rowCopy}>
                        <Strong style={styles.rowTitle}>{circle.name}</Strong>
                        <Quiet style={styles.rowSub}>
                          {circle.memberNames.length
                            ? circle.memberNames.join(', ')
                            : 'Circle members'}
                        </Quiet>
                      </View>
                      <View
                        style={[
                          styles.checkBox,
                          selected
                            ? { backgroundColor: palette.accent, borderColor: palette.accent }
                            : styles.checkBoxOff,
                        ]}
                      >
                        {selected ? <Icon name="checkmark" size={14} tint={color.white} /> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <View style={styles.emptyBox}>
                <Quiet>No personal circles yet. Add contacts individually below.</Quiet>
              </View>
            )}

            <View style={styles.contactsHeader}>
              <Text maxFontSizeMultiplier={1.12} style={styles.sectionLabel}>INDIVIDUAL CONTACTS</Text>
              <Pressable
                onPress={() => {
                  setError(null);
                  setAddingContact(prev => !prev);
                }}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.addInlineBtn,
                  { backgroundColor: palette.mist },
                  pressed && { opacity: 0.75 },
                ]}
              >
                <Icon
                  name={addingContact ? 'close-circle-outline' : 'person-add-outline'}
                  size={14}
                  tint={palette.mistInk}
                />
                <Text maxFontSizeMultiplier={1.2} style={[styles.addInlineText, { color: palette.mistInk }]}>
                  {addingContact ? 'Cancel' : 'Add contact'}
                </Text>
              </Pressable>
            </View>

            {addingContact ? (
              <View style={styles.addCard}>
                {contactsSupported ? (
                  <Button
                    label="Pick from phone contacts"
                    variant="secondary"
                    icon="person-add-outline"
                    busy={busy}
                    onPress={() => {
                      void handlePickFromPhone();
                    }}
                    style={styles.phonePickBtn}
                  />
                ) : null}

                <View style={styles.inputGroup}>
                  <Strong style={styles.inputLabel}>Name</Strong>
                  <TextInput
                    value={nameInput}
                    onChangeText={setNameInput}
                    placeholder="e.g. Mom"
                    placeholderTextColor={color.muted}
                    style={styles.input}
                  />
                </View>

                <View style={styles.inputGroup}>
                  <Strong style={styles.inputLabel}>Phone number (optional)</Strong>
                  <TextInput
                    value={phoneInput}
                    onChangeText={setPhoneInput}
                    placeholder="+91 98..."
                    placeholderTextColor={color.muted}
                    keyboardType="phone-pad"
                    style={styles.input}
                  />
                </View>

                <Pressable
                  onPress={() => {
                    void handleAddManual();
                  }}
                  disabled={busy}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.saveContactBtn,
                    { backgroundColor: palette.accent },
                    (pressed || busy) && { opacity: 0.78 },
                  ]}
                >
                  <Icon name="checkmark" size={16} tint={color.white} />
                  <Strong style={styles.saveContactText}>Add and select</Strong>
                </Pressable>
              </View>
            ) : null}

            {audience.availableContacts.length ? (
              <View style={styles.panel}>
                {audience.availableContacts.map((contact, index) => {
                  const selected = audience.selectedContactIds.includes(contact.id);
                  return (
                    <Pressable
                      key={contact.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      onPress={() => {
                        void toggleAudienceContact(contact.id);
                      }}
                      style={({ pressed }) => [
                        styles.row,
                        index === audience.availableContacts.length - 1 && styles.lastRow,
                        pressed && { opacity: 0.72 },
                      ]}
                    >
                      <Avatar name={contact.name} size={34} />
                      <View style={styles.rowCopy}>
                        <Strong style={styles.rowTitle}>{contact.name}</Strong>
                        <Quiet style={styles.rowSub}>{contact.sourceLabel}</Quiet>
                      </View>
                      {contact.removable ? (
                        <Pressable
                          onPress={() => {
                            void removeCustomAudienceContact(contact.id);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove ${contact.name}`}
                          style={styles.removeBtn}
                        >
                          <Icon name="close-circle-outline" size={18} tint={color.muted} />
                        </Pressable>
                      ) : null}
                      <View
                        style={[
                          styles.checkBox,
                          selected
                            ? { backgroundColor: palette.accent, borderColor: palette.accent }
                            : styles.checkBoxOff,
                        ]}
                      >
                        {selected ? <Icon name="checkmark" size={14} tint={color.white} /> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <View style={styles.emptyBox}>
                <Quiet>No individual contacts added yet. Tap Add contact above.</Quiet>
              </View>
            )}
          </ScrollView>

          <View style={styles.footer}>
            <Quiet style={styles.scopeNote}>
              Trip updates only — doesn’t change your SOS emergency contacts.
            </Quiet>
            <Pressable
              onPress={handleClose}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.doneBtn,
                { backgroundColor: palette.accent },
                pressed && { opacity: 0.8 },
              ]}
            >
              <Strong style={styles.doneText}>
                {audience.peopleCount > 0 ? `Done · ${audience.title}` : 'Done'}
              </Strong>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(28, 21, 58, 0.42)',
  },
  dismissArea: { flex: 1 },
  sheet: {
    maxHeight: '84%',
    backgroundColor: color.paper,
    borderTopLeftRadius: s(26),
    borderTopRightRadius: s(26),
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(18),
    gap: s(12),
  },
  handle: {
    width: s(36),
    height: s(4),
    borderRadius: 2,
    backgroundColor: '#DED4E0',
    alignSelf: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: s(10),
  },
  headerCopy: { flex: 1, gap: s(3) },
  eyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    letterSpacing: 1.1,
    color: color.muted,
  },
  title: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(25),
    lineHeight: sf(29),
    letterSpacing: -0.7,
    color: color.ink,
  },
  sub: { fontSize: sf(13), lineHeight: sf(18) },
  closeBtn: {
    width: s(36),
    height: s(36),
    alignItems: 'center',
    justifyContent: 'center',
  },
  listScroll: { flexGrow: 0 },
  listContent: { gap: s(10), paddingBottom: s(8) },
  sectionLabel: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    letterSpacing: 0.9,
    color: color.muted,
    marginTop: 2,
  },
  contactsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: s(6),
  },
  addInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    paddingHorizontal: s(11),
    paddingVertical: s(6),
    borderRadius: 999,
  },
  addInlineText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
  },
  panel: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(17),
    paddingHorizontal: s(13),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(11),
    minHeight: s(58),
    paddingVertical: s(10),
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  lastRow: { borderBottomWidth: 0 },
  circleFallback: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: { flex: 1, minWidth: 0, gap: 1 },
  rowTitle: { fontSize: sf(14) },
  rowSub: { fontSize: sf(12), lineHeight: sf(16) },
  removeBtn: {
    width: s(32),
    height: s(32),
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBox: {
    width: s(24),
    height: s(24),
    borderRadius: s(12),
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  checkBoxOff: {
    borderColor: '#C8B9CF',
    backgroundColor: '#FFFCFA',
  },
  emptyBox: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(15),
    padding: s(13),
  },
  addCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(17),
    padding: s(13),
    gap: s(10),
  },
  phonePickBtn: { minHeight: s(44) },
  inputGroup: { gap: s(4) },
  inputLabel: { fontSize: sf(12.5) },
  input: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(15),
    color: color.ink,
    minHeight: s(44),
    borderRadius: s(11),
    borderWidth: 1,
    borderColor: '#CBBACF',
    backgroundColor: color.paper,
    paddingHorizontal: s(12),
  },
  saveContactBtn: {
    height: s(44),
    borderRadius: s(12),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(7),
    marginTop: 2,
  },
  saveContactText: { color: color.white, fontSize: sf(14) },
  footer: {
    paddingTop: s(8),
    borderTopWidth: 1,
    borderColor: color.line,
    gap: s(8),
  },
  scopeNote: {
    fontSize: sf(12),
    lineHeight: sf(16),
    textAlign: 'center',
  },
  doneBtn: {
    height: s(50),
    borderRadius: s(14),
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: s(16),
  },
  doneText: {
    color: color.white,
    fontSize: sf(15),
  },
});
