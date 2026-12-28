import { useEffect, useState } from 'react';
import { requireOptionalNativeModule } from 'expo';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { Me } from '../api';
import { portraits } from '../avatars';
import { useAction, useSession } from '../session';
import { USER_COUNTRY_OPTIONS, readUserCountry, saveUserCountry, type UserCountryCode } from '../user-country';
import { saveAvatarChoice, saveMedicalId, type MedicalId } from '../user-preferences';
import { Avatar, Button, color, Copy, Field, Icon, Notice, Page, Quiet, Row, Section, Strong, Title } from './ui';

import { s, sf } from '../layout';
const BLOOD_TYPES = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];
const PORTRAIT_KEYS = Object.keys(portraits);

export function ProfileSettings({
  me,
  isCognito,
  avatarChoice,
  medicalId,
  onAvatarSaved,
  onMedicalSaved,
  onBack,
}: {
  me: Me;
  isCognito: boolean;
  avatarChoice: string | null;
  medicalId: MedicalId;
  onAvatarSaved: (choice: string) => void;
  onMedicalSaved: (next: MedicalId) => void;
  onBack: () => void;
}) {
  const { api, refresh } = useSession();
  const action = useAction();
  const [section, setSection] = useState<'overview' | 'details' | 'medical'>('overview');

  const [firstName, setFirstName] = useState(me.first_name ?? '');
  const [lastName, setLastName] = useState(me.last_name ?? '');
  const [phone, setPhone] = useState(me.phone_number ?? '');
  const [email, setEmail] = useState(me.email ?? '');
  const [country, setCountry] = useState<UserCountryCode>('IN');

  useEffect(() => {
    let active = true;
    void readUserCountry(me.id).then(code => { if (active) setCountry(code); });
    return () => { active = false; };
  }, [me.id]);

  const [bloodType, setBloodType] = useState(medicalId.bloodType);
  const [allergies, setAllergies] = useState(medicalId.allergies);
  const [conditions, setConditions] = useState(medicalId.conditions);
  const [medication, setMedication] = useState(medicalId.medication);
  const [emergencyNote, setEmergencyNote] = useState(medicalId.emergencyNote);

  const pickPhoto = () => {
    void action.run(async () => {
      if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExponentImagePicker')) {
        throw new Error('Install an updated build to pick a photo from your library, or choose a Halo portrait below.');
      }
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ImagePicker: typeof import('expo-image-picker') = require('expo-image-picker');
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          throw new Error('Allow photo library access to choose a profile picture.');
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
      });
      if (result.canceled || !result.assets?.[0]?.uri) return;
      const uri = result.assets[0].uri;
      await saveAvatarChoice(me.id, uri);
      onAvatarSaved(uri);
    });
  };

  const selectAvatar = (choice: string) => {
    void action.run(async () => {
      await saveAvatarChoice(me.id, choice);
      onAvatarSaved(choice);
    });
  };

  const saveDetails = () => {
    if (!api) return;
    void action.run(async () => {
      await api.updateMe({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        phone_number: phone.trim(),
        ...(isCognito ? {} : { email: email.trim().toLowerCase() }),
      });
      await refresh();
      setSection('overview');
    });
  };

  const saveMedical = () => {
    void action.run(async () => {
      const next: MedicalId = {
        bloodType: bloodType.trim(),
        allergies: allergies.trim(),
        conditions: conditions.trim(),
        medication: medication.trim(),
        emergencyNote: emergencyNote.trim(),
      };
      await saveMedicalId(me.id, next);
      onMedicalSaved(next);
      setSection('overview');
    });
  };

  if (section === 'details') {
    return (
      <Page onBack={action.busy ? undefined : () => { setSection('overview'); action.clear(); }}>
        <Title compact>Personal details</Title>
        <Copy>Update how your Circles and emergency contacts reach you.</Copy>
        <Notice text={action.error} />
        <Field label="First name" value={firstName} onChangeText={setFirstName} maxLength={40} placeholder="e.g. Maya" />
        <Field label="Last name (optional)" value={lastName} onChangeText={setLastName} maxLength={40} placeholder="e.g. Rao" />
        <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+91…" />
        <Field
          label="Email address"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!isCognito}
          placeholder="you@example.com"
        />
        {isCognito ? <Quiet>Email is managed by your sign-in account.</Quiet> : null}
        <Button label="Save details" icon="checkmark" busy={action.busy} disabled={!firstName.trim()} onPress={saveDetails} />
      </Page>
    );
  }

  if (section === 'medical') {
    return (
      <Page onBack={action.busy ? undefined : () => { setSection('overview'); action.clear(); }}>
        <Title compact>Medical ID</Title>
        <Copy>Kept private on this device and shown only if you share your Medical ID during an SOS.</Copy>
        <Notice text={action.error} />
        <View style={{ gap: 8 }}>
          <Strong>Blood type</Strong>
          <View style={styles.bloodGrid}>
            {BLOOD_TYPES.map(type => {
              const selected = bloodType === type;
              return (
                <Pressable
                  key={type}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setBloodType(selected ? '' : type)}
                  style={[styles.bloodPill, selected && styles.bloodPillOn]}
                >
                  <Strong style={selected ? styles.bloodOnText : styles.bloodText}>{type}</Strong>
                </Pressable>
              );
            })}
          </View>
        </View>
        <Field label="Allergies" value={allergies} onChangeText={setAllergies} maxLength={160} placeholder="e.g. Penicillin, peanuts" />
        <Field label="Medical conditions" value={conditions} onChangeText={setConditions} maxLength={160} placeholder="e.g. Asthma" />
        <Field label="Medication" value={medication} onChangeText={setMedication} maxLength={160} placeholder="e.g. Salbutamol inhaler" />
        <Field
          label="Emergency / landmark note"
          value={emergencyNote}
          onChangeText={setEmergencyNote}
          maxLength={200}
          placeholder="e.g. Preferred hospital or gate landmark"
        />
        <Button label="Save Medical ID" icon="checkmark" busy={action.busy} onPress={saveMedical} />
      </Page>
    );
  }

  const fullName = [me.first_name, me.last_name].filter(Boolean).join(' ').trim();
  const displayEmail = me.email && !me.email.endsWith('@demo.halo.local') ? me.email : '';

  return (
    <Page onBack={onBack}>
      <Title compact>Profile & ID</Title>
      <Copy>View or update your details and Medical ID.</Copy>
      <Notice text={action.error} />

      <Section title="Photo & avatar">
        <View style={styles.avatarCard}>
          <View style={styles.avatarCurrent}>
            <Avatar name={me.first_name} size={60} portrait={avatarChoice ?? undefined} />
            <View style={{ flex: 1, gap: 2 }}>
              <Strong style={{ fontSize: 17 }}>{fullName || 'Your account'}</Strong>
              <Quiet>Choose your own photo, a Halo portrait, or your initial</Quiet>
            </View>
          </View>
          <Button label="Choose photo" variant="secondary" icon="person-add-outline" busy={action.busy} onPress={pickPhoto} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.avatarStrip}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Use initial"
              onPress={() => selectAvatar('initial')}
              style={[styles.avatarChoice, avatarChoice === 'initial' && styles.avatarChoiceOn]}
            >
              <Avatar name={me.first_name} size={42} portrait="initial" />
            </Pressable>
            {PORTRAIT_KEYS.map(key => {
              const selected = avatarChoice === key || (!avatarChoice && (me.first_name ?? '').trim().toLowerCase() === key);
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityLabel={`Select ${key} avatar`}
                  onPress={() => selectAvatar(key)}
                  style={[styles.avatarChoice, selected && styles.avatarChoiceOn]}
                >
                  <Avatar name={key} size={42} portrait={key} />
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </Section>

      <Section title="Personal details" panel>
        <Row
          title="Name"
          detail={fullName || 'Not added'}
          leading={<Icon name="person-circle-outline" tint={color.violet} />}
          onPress={() => setSection('details')}
        />
        <Row
          title="Phone number"
          detail={me.phone_number || 'Not added'}
          leading={<Icon name="call-outline" tint={color.violet} />}
          onPress={() => setSection('details')}
        />
        <Row
          title="Email"
          detail={displayEmail || 'Not added'}
          leading={<Icon name="mail-outline" tint={color.violet} />}
          onPress={() => setSection('details')}
        />
      </Section>

      <Section title="Home country" panel>
        <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 10 }}>
          {USER_COUNTRY_OPTIONS.map(opt => {
            const active = country === opt.code;
            return (
              <Pressable
                key={opt.code}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                onPress={() => {
                  setCountry(opt.code);
                  void saveUserCountry(me.id, opt.code).catch(() => undefined);
                }}
                style={{
                  flex: 1,
                  paddingVertical: 10,
                  paddingHorizontal: 8,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: active ? color.violet : color.line,
                  backgroundColor: active ? '#EEE6FA' : color.paper,
                  alignItems: 'center',
                  gap: 2,
                }}
              >
                <Strong style={{ fontSize: 13, color: active ? color.violet : color.ink }}>{opt.name}</Strong>
                <Quiet style={{ fontSize: 11 }}>{opt.city}</Quiet>
              </Pressable>
            );
          })}
        </View>
      </Section>

      <Section title="Medical ID" panel>
        <Row
          title="Blood type"
          detail={medicalId.bloodType || 'Not added'}
          leading={<Icon name="add" tint={color.violet} />}
          onPress={() => setSection('medical')}
        />
        <Row
          title="Allergies"
          detail={medicalId.allergies || 'None listed'}
          leading={<Icon name="warning-outline" tint={color.violet} />}
          onPress={() => setSection('medical')}
        />
        <Row
          title="Medical conditions"
          detail={medicalId.conditions || 'None listed'}
          leading={<Icon name="time-outline" tint={color.violet} />}
          onPress={() => setSection('medical')}
        />
        <Row
          title="Medication"
          detail={medicalId.medication || 'None listed'}
          leading={<Icon name="briefcase-outline" tint={color.violet} />}
          onPress={() => setSection('medical')}
        />
        <Row
          title="Emergency / landmark note"
          detail={medicalId.emergencyNote || 'Not added'}
          leading={<Icon name="pin-outline" tint={color.violet} />}
          onPress={() => setSection('medical')}
        />
      </Section>
    </Page>
  );
}

const styles = StyleSheet.create({
  avatarCard: { backgroundColor: color.lilac, borderRadius: s(18), padding: s(14), gap: s(12) },
  avatarCurrent: { flexDirection: 'row', alignItems: 'center', gap: s(12) },
  avatarStrip: { gap: s(10), paddingVertical: 2 },
  avatarChoice: { padding: s(3), borderRadius: s(26), borderWidth: 2, borderColor: 'transparent' },
  avatarChoiceOn: { borderColor: color.violet, backgroundColor: color.white },
  bloodGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: s(8) },
  bloodPill: {
    minWidth: s(58),
    minHeight: s(42),
    paddingHorizontal: s(14),
    borderRadius: s(21),
    borderWidth: 1,
    borderColor: '#BCA9CC',
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bloodPillOn: { backgroundColor: color.violet, borderColor: color.violet },
  bloodText: { color: color.ink, fontSize: sf(14) },
  bloodOnText: { color: color.white, fontSize: sf(14) },
});
