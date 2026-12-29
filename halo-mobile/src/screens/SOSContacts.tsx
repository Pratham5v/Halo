import { requireOptionalNativeModule } from 'expo';
import { useEffect, useState } from 'react';
import { BackHandler, Platform, StyleSheet, View } from 'react-native';

import type { Circle, EmergencyContact } from '../api';
import { Avatar, Button, Copy, Field, Icon, Notice, Page, Quiet, Row, Section, Strong } from '../components/ui';
import { useAction, useSession } from '../session';
import { saveSOSPin } from '../sos-pin';

import { s, sf } from '../layout';
type Props = {
  contacts: EmergencyContact[]; circles: Circle[]; pin: string | null; onPin: (pin: string) => void;
  onChange: (contacts: EmergencyContact[]) => void; onBack: () => void;
};

const contactsSupported = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoContacts');

function normalizePickedNumber(raw?: string) {
  if (!raw) return '';
  const cleaned = raw.replace(/[()\s-]/g, '');
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) return cleaned;
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length > 10 && digits.startsWith('91') && digits.length === 12) return `+${digits}`;
  return cleaned;
}

export function SOSContacts({ contacts, circles, pin, onPin, onChange, onBack }: Props) {
  const { api, data, isDemo } = useSession();
  const action = useAction();
  const pickAction = useAction();
  const [editor, setEditor] = useState<EmergencyContact | 'new' | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [relationship, setRelationship] = useState('');
  const [linked, setLinked] = useState<number | null>(null);
  const [chooseMember, setChooseMember] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [pinForm, setPinForm] = useState(false);
  const [currentPin, setCurrentPin] = useState('');
  const [nextPin, setNextPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const members = [...new Map(circles.flatMap(circle => circle.members)
    .filter(member => member.user_id !== data?.me.id).map(member => [member.user_id, member])).values()];
  const contact = editor === 'new' ? undefined : editor ?? undefined;
  const normalize = phone.replace(/[()\s-]/g, '');
  const leaveEditor = () => { setEditor(null); setDeleteConfirm(false); action.clear(); pickAction.clear(); };
  useEffect(() => {
    if (Platform.OS !== 'android' || (!editor && !pinForm)) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (action.busy) return true;
      if (editor) {
        setEditor(null);
        setDeleteConfirm(false);
        action.clear();
        pickAction.clear();
      } else if (pinForm) {
        setPinForm(false);
        action.clear();
      }
      return true;
    });
    return () => sub.remove();
  }, [editor, pinForm, action, pickAction]);
  const openEditor = (value: EmergencyContact | 'new', preset?: { name: string; haloUserId: number; circleName?: string }) => {
    setEditor(value);
    setName(value === 'new' ? (preset?.name ?? '') : value.name);
    setPhone(value === 'new' ? '+91 ' : value.phone_number);
    setRelationship(value === 'new' ? (preset?.circleName ?? '') : value.relationship ?? '');
    setLinked(value === 'new' ? (preset?.haloUserId ?? null) : value.halo_user_id ?? null);
    setChooseMember(false);
    action.clear();
    pickAction.clear();
  };
  const addedUserIds = new Set(contacts.map(item => item.halo_user_id).filter((id): id is number => id != null));
  const circleGroups = circles
    .map(circle => ({
      id: circle.id,
      name: circle.name,
      members: circle.members.filter(member => member.user_id !== data?.me.id),
    }))
    .filter(group => group.members.length > 0);

  const pickFromPhone = () => {
    if (!contactsSupported) return;
    void pickAction.run(async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Contacts: typeof import('expo-contacts') = require('expo-contacts');
      const permission = await Contacts.requestPermissionsAsync();
      if (!permission.granted) {
        throw new Error('Allow contacts access to pick a phone contact.');
      }
      const picked = await Contacts.Contact.presentPicker();
      if (!picked) return;
      const details = await picked.getDetails([
        Contacts.ContactField.FULL_NAME,
        Contacts.ContactField.GIVEN_NAME,
        Contacts.ContactField.FAMILY_NAME,
        Contacts.ContactField.PHONES,
      ]);
      const pickedName = (details.fullName || [details.givenName, details.familyName].filter(Boolean).join(' ')).trim();
      const pickedPhone = normalizePickedNumber(details.phones?.[0]?.number);
      if (pickedName) setName(pickedName.slice(0, 80));
      if (pickedPhone) setPhone(pickedPhone);
      if (!pickedPhone) {
        throw new Error('The selected contact does not have a phone number.');
      }
    });
  };

  return <Page onBack={action.busy ? undefined : editor ? leaveEditor : pinForm ? () => { setPinForm(false); action.clear(); } : onBack} headerTitle={editor ? (contact ? 'Edit contact' : 'Add a contact') : pinForm ? 'SOS PIN' : 'Emergency contacts'}>
    <Notice text={action.error || pickAction.error} />
    {editor ? <>
      {contactsSupported ? (
        <Button
          label="Pick from phone contacts"
          variant="secondary"
          icon="person-add-outline"
          busy={pickAction.busy}
          disabled={action.busy}
          onPress={pickFromPhone}
        />
      ) : null}
      <Field label="Name" value={name} onChangeText={setName} maxLength={80} />
      <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={25} />
      <Field label="Relationship (optional)" value={relationship} onChangeText={setRelationship} maxLength={40} />
      <Section title="In-app SOS alerts" panel>
        <Row title="Link to Halo" detail={members.find(member => member.user_id === linked)?.name ?? (linked ? 'Link unavailable' : 'Optional')}
          expanded={chooseMember} onPress={() => setChooseMember(value => !value)} />
        {chooseMember ? <>
          <Row title="Phone only" selected={!linked} onPress={() => { setLinked(null); setChooseMember(false); }} />
          {members.map(member => <Row key={member.user_id} title={member.name} selected={linked === member.user_id}
            onPress={() => { setLinked(member.user_id); setChooseMember(false); }} />)}
        </> : <Quiet style={styles.note}>Choose someone from a shared Circle so they can receive alerts in Halo.</Quiet>}
      </Section>
      <Button label="Save contact" disabled={!api || !name.trim() || !/^\+[1-9][0-9]{1,14}$/.test(normalize)}
        busy={action.busy} onPress={() => void action.run(async () => {
          if (!api) return;
          const saved = await api.saveEmergencyContact(contact?.id, {
            name: name.trim(), phone_number: normalize, relationship: relationship.trim(), halo_user_id: linked,
          });
          const updated = contacts.filter(item => item.id !== saved.id).concat(saved);
          onChange(updated.sort((a, b) => a.name.localeCompare(b.name)));
          leaveEditor();
        })} />
      {contact ? deleteConfirm ? <View style={styles.group}>
        <Copy>Remove {contact.name} from your emergency contacts?</Copy>
        <Button label="Remove contact" variant="danger" disabled={action.busy} onPress={() => void action.run(async () => {
          if (!api) return;
          await api.deleteEmergencyContact(contact.id);
          onChange(contacts.filter(item => item.id !== contact.id));
          leaveEditor();
        })} />
        <Button label="Keep contact" variant="link" onPress={() => setDeleteConfirm(false)} />
      </View> : <Button label="Remove contact" variant="link" onPress={() => setDeleteConfirm(true)} /> : null}
    </> : pinForm ? <>
      <Copy>Use four digits to cancel an SOS or confirm you’re safe on this device.</Copy>
      {pin ? <Field label="Current PIN" value={currentPin} onChangeText={setCurrentPin} keyboardType="number-pad" maxLength={4} secureTextEntry /> : null}
      <Field label="New PIN" value={nextPin} onChangeText={setNextPin} keyboardType="number-pad" maxLength={4} secureTextEntry />
      <Field label="Confirm new PIN" value={confirmPin} onChangeText={setConfirmPin} keyboardType="number-pad" maxLength={4} secureTextEntry />
      <Button label="Save PIN" busy={action.busy} disabled={!/^\d{4}$/.test(nextPin) || nextPin !== confirmPin || !data}
        onPress={() => void action.run(async () => {
          if (!data) return;
          if (pin && currentPin !== pin) throw new Error('The current PIN is incorrect.');
          await saveSOSPin(data.me.id, nextPin);
          onPin(nextPin);
          setPinForm(false);
        })} />
    </> : <>
      <Copy>Manage who you’d contact in an emergency.</Copy>
      {contacts.length ? <Section title="Your contacts" panel>{contacts.map(item =>
        <Row key={item.id} title={item.name} detail={item.halo_user_id ? 'Linked to Halo' : item.phone_number}
          leading={<Avatar name={item.name} />} onPress={() => openEditor(item)} />,
      )}</Section> : <Quiet>No emergency contacts added yet.</Quiet>}
      <Button label="Add contact" icon="add" onPress={() => openEditor('new')} />
      {circleGroups.length ? (
        <Section title="Add from your Circles">
          <Quiet style={styles.note}>Pick someone from a Circle to pre-fill and link them for in-app SOS alerts.</Quiet>
          {circleGroups.map(group => (
            <View key={group.id} style={styles.circleGroup}>
              <Strong style={styles.circleGroupTitle}>{group.name}</Strong>
              <View style={styles.circleGroupCard}>
                {group.members.map(member => {
                  const alreadyAdded = addedUserIds.has(member.user_id);
                  return (
                    <Row
                      key={`${group.id}-${member.user_id}`}
                      title={member.name || 'Circle member'}
                      detail={alreadyAdded ? 'Already in emergency contacts' : 'Tap to add & link'}
                      leading={<Avatar name={member.name} />}
                      trailing={alreadyAdded ? <Icon name="checkmark-circle" tint="#167262" size={18} /> : undefined}
                      onPress={alreadyAdded ? undefined : () => openEditor('new', {
                        name: member.name || '',
                        haloUserId: member.user_id,
                        circleName: group.name,
                      })}
                    />
                  );
                })}
              </View>
            </View>
          ))}
        </Section>
      ) : null}
      <Row title={pin ? 'Change SOS PIN' : 'Set SOS PIN'} detail={isDemo && pin === '1234' ? 'Demo PIN is 1234' : 'Protect SOS cancellation'}
        leading={<Quiet>●●●●</Quiet>} onPress={() => { setPinForm(true); setCurrentPin(''); setNextPin(''); setConfirmPin(''); }} />
    </>}
  </Page>;
}

const styles = StyleSheet.create({
  note: { paddingBottom: s(10) },
  group: { gap: s(10) },
  circleGroup: { gap: s(6), marginTop: s(4) },
  circleGroupTitle: { fontSize: sf(13.5), paddingHorizontal: 2 },
  circleGroupCard: {
    backgroundColor: '#FFFCFA',
    borderRadius: s(14),
    borderWidth: 1,
    borderColor: '#E5DAEE',
    paddingHorizontal: s(13),
  },
});
