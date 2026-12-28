import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { EmergencyContact } from '../api';
import type { MedicalId } from '../user-preferences';
import { Avatar, Button, Copy, Icon, Quiet, Strong, color } from './ui';

const INK = '#1A1736';
const BRICK = '#AE301D';
const ROSE = '#FAE9E5';

export function hasMedicalIdContent(medicalId: MedicalId): boolean {
  return Boolean(
    medicalId.bloodType.trim() ||
      medicalId.allergies.trim() ||
      medicalId.conditions.trim() ||
      medicalId.medication.trim() ||
      medicalId.emergencyNote.trim(),
  );
}

export function medicalIdSummaryLine(medicalId: MedicalId): string {
  const parts = [
    medicalId.bloodType.trim() ? `Blood ${medicalId.bloodType.trim()}` : '',
    medicalId.allergies.trim() ? `Allergy: ${medicalId.allergies.trim()}` : '',
    medicalId.conditions.trim(),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Add details in Profile & ID';
}

export function MedicalIDCard({
  fullName,
  phoneNumber,
  portrait,
  medicalId,
  contacts,
  onClose,
  onEditProfile,
}: {
  fullName: string;
  phoneNumber?: string;
  portrait?: string;
  medicalId: MedicalId;
  contacts: EmergencyContact[];
  onClose: () => void;
  onEditProfile?: () => void;
}) {
  const filled = hasMedicalIdContent(medicalId);

  const callNumber = (number: string) => {
    void Linking.openURL(`tel:${number}`).catch(() => undefined);
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <View style={styles.header}>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close Medical ID"
          style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.7 }]}
        >
          <Icon name="chevron-back" size={20} tint={INK} />
        </Pressable>
        <View style={styles.badge}>
          <View style={styles.badgeDot} />
          <Text maxFontSizeMultiplier={1.12} style={styles.badgeText}>MEDICAL ID</Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.identityCard}>
          <Avatar name={fullName} size={58} portrait={portrait} />
          <View style={styles.identityCopy}>
            <Text maxFontSizeMultiplier={1.2} style={styles.name}>{fullName || 'Halo user'}</Text>
            {phoneNumber ? <Quiet style={styles.phone}>{phoneNumber}</Quiet> : null}
          </View>
        </View>

        {filled ? (
          <>
            {medicalId.bloodType.trim() ? (
              <View style={styles.bloodHero}>
                <Text maxFontSizeMultiplier={1.12} style={styles.fieldEyebrow}>BLOOD GROUP</Text>
                <Text maxFontSizeMultiplier={1.1} style={styles.bloodValue}>{medicalId.bloodType.trim()}</Text>
              </View>
            ) : null}

            {medicalId.allergies.trim() ? (
              <View style={[styles.infoCard, styles.allergyCard]}>
                <View style={styles.labelRow}>
                  <View style={styles.allergyDot} />
                  <Text maxFontSizeMultiplier={1.12} style={[styles.fieldEyebrow, { color: BRICK }]}>ALLERGIES</Text>
                </View>
                <Text maxFontSizeMultiplier={1.2} style={styles.infoValue}>{medicalId.allergies.trim()}</Text>
              </View>
            ) : null}

            {medicalId.conditions.trim() ? (
              <View style={styles.infoCard}>
                <Text maxFontSizeMultiplier={1.12} style={styles.fieldEyebrow}>MEDICAL CONDITIONS</Text>
                <Text maxFontSizeMultiplier={1.2} style={styles.infoValue}>{medicalId.conditions.trim()}</Text>
              </View>
            ) : null}

            {medicalId.medication.trim() ? (
              <View style={styles.infoCard}>
                <Text maxFontSizeMultiplier={1.12} style={styles.fieldEyebrow}>MEDICATION</Text>
                <Text maxFontSizeMultiplier={1.2} style={styles.infoValue}>{medicalId.medication.trim()}</Text>
              </View>
            ) : null}

            {medicalId.emergencyNote.trim() ? (
              <View style={styles.infoCard}>
                <Text maxFontSizeMultiplier={1.12} style={styles.fieldEyebrow}>EMERGENCY NOTE</Text>
                <Text maxFontSizeMultiplier={1.2} style={styles.noteValue}>{medicalId.emergencyNote.trim()}</Text>
              </View>
            ) : null}
          </>
        ) : (
          <View style={styles.emptyCard}>
            <Icon name="person-circle-outline" size={34} tint={color.muted} />
            <Strong style={{ fontSize: 17 }}>No Medical ID added yet</Strong>
            <Copy style={{ textAlign: 'center', fontSize: 14, color: color.muted }}>
              Add your blood group, allergies, conditions, and medications in You → Profile &amp; ID.
            </Copy>
            {onEditProfile ? (
              <Button label="Open Profile & ID" variant="secondary" onPress={onEditProfile} />
            ) : null}
          </View>
        )}

        {contacts.length > 0 ? (
          <View style={styles.contactsSection}>
            <Text maxFontSizeMultiplier={1.12} style={styles.sectionLabel}>EMERGENCY CONTACTS</Text>
            <View style={styles.contactsPanel}>
              {contacts.map((contact, idx) => (
                <View
                  key={contact.id}
                  style={[
                    styles.contactRow,
                    idx === contacts.length - 1 && styles.lastRow,
                  ]}
                >
                  <Avatar name={contact.name} size={38} />
                  <View style={styles.contactCopy}>
                    <Strong style={{ fontSize: 15 }}>{contact.name}</Strong>
                    <Quiet style={{ fontSize: 12.5 }}>
                      {contact.relationship || contact.phone_number}
                    </Quiet>
                  </View>
                  <Pressable
                    onPress={() => callNumber(contact.phone_number)}
                    accessibilityRole="button"
                    accessibilityLabel={`Call ${contact.name}`}
                    style={({ pressed }) => [styles.callPill, pressed && { opacity: 0.72 }]}
                  >
                    <Icon name="call-outline" size={16} tint={BRICK} />
                    <Text maxFontSizeMultiplier={1.2} style={styles.callText}>Call</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <Quiet style={styles.footerHint}>
          Stored locally on this phone so it stays readable even without signal.
        </Quiet>
      </ScrollView>

      {Platform.OS !== 'web' ? (
        <View style={styles.footer}>
          <Button label="Call 112" variant="danger" icon="call-outline" onPress={() => callNumber('112')} />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFF9F6' },
  header: {
    paddingHorizontal: 22,
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: ROSE,
  },
  badgeDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: BRICK },
  badgeText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 11,
    letterSpacing: 0.9,
    color: BRICK,
  },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: 22,
    paddingTop: 6,
    paddingBottom: 24,
    gap: 12,
  },
  identityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 20,
    padding: 16,
  },
  identityCopy: { flex: 1, gap: 2 },
  name: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.7,
    color: INK,
  },
  phone: { fontSize: 14 },
  bloodHero: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 2,
  },
  fieldEyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 11,
    letterSpacing: 1,
    color: color.muted,
  },
  bloodValue: {
    fontFamily: 'PlayfairDisplay_800ExtraBold',
    fontSize: 48,
    lineHeight: 54,
    color: BRICK,
    letterSpacing: -1,
  },
  infoCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 5,
  },
  allergyCard: {
    backgroundColor: ROSE,
    borderColor: '#E9C5BF',
  },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  allergyDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: BRICK },
  infoValue: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 20,
    lineHeight: 26,
    color: INK,
  },
  noteValue: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 16,
    lineHeight: 22,
    color: INK,
  },
  emptyCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  contactsSection: { gap: 8, marginTop: 4 },
  sectionLabel: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 11,
    letterSpacing: 1,
    color: color.muted,
  },
  contactsPanel: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 18,
    paddingHorizontal: 14,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  lastRow: { borderBottomWidth: 0 },
  contactCopy: { flex: 1, minWidth: 0 },
  callPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: ROSE,
  },
  callText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 13.5,
    color: BRICK,
  },
  footerHint: {
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 17,
    marginTop: 4,
  },
  footer: {
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 14,
    backgroundColor: '#FFF9F6',
    borderTopWidth: 1,
    borderColor: color.line,
  },
});
