import { requireOptionalNativeModule } from 'expo';
import { useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Pressable, StyleSheet, View } from 'react-native';

import { circleDisplayName, isDirectCircle, type Circle, type EmergencyContact } from '../api';
import { Avatar, Button, color, Copy, Field, Icon, Notice, Page, Quiet, Row, Section, Strong } from '../components/ui';
import { hapticSuccess, hapticTap } from '../haptics';
import { s, sf } from '../layout';
import { useAction, useSession } from '../session';

type Props = {
  contacts: EmergencyContact[];
  circles: Circle[];
  onChange: (contacts: EmergencyContact[]) => void;
  onBack: () => void;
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

export function SOSContacts({ contacts, circles, onChange, onBack }: Props) {
  const { api, data } = useSession();
  const action = useAction();
  const pickAction = useAction();
  const [editor, setEditor] = useState<EmergencyContact | 'new' | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [relationship, setRelationship] = useState('');
  const [linked, setLinked] = useState<number | null>(null);
  const [chooseMember, setChooseMember] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [quickAddingId, setQuickAddingId] = useState<number | null>(null);

  const members = [...new Map(
    circles.flatMap(circle => circle.members)
      .filter(member => member.user_id !== data?.me.id)
      .map(member => [member.user_id, member]),
  ).values()];

  const contact = editor === 'new' ? undefined : editor ?? undefined;
  const cleanedPhone = phone.replace(/[()\s-]/g, '');
  // Treat bare "+91" default prefix as empty so Halo-linked contacts save cleanly without a phone number.
  const effectivePhone = cleanedPhone === '+91' ? '' : cleanedPhone;
  const phoneValid = /^\+[1-9][0-9]{1,14}$/.test(effectivePhone);
  const canSave = Boolean(api && name.trim() && (effectivePhone ? phoneValid : linked !== null));

  const leaveEditor = () => {
    setEditor(null);
    setDeleteConfirm(false);
    action.clear();
    pickAction.clear();
  };

  useEffect(() => {
    if (Platform.OS !== 'android' || !editor) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (action.busy) return true;
      setEditor(null);
      setDeleteConfirm(false);
      action.clear();
      pickAction.clear();
      return true;
    });
    return () => sub.remove();
  }, [editor, action, pickAction]);

  const openEditor = (
    value: EmergencyContact | 'new',
    preset?: { name?: string; phone?: string; haloUserId?: number | null; circleName?: string },
  ) => {
    setEditor(value);
    setName(value === 'new' ? (preset?.name ?? '') : value.name);
    setPhone(
      value === 'new'
        ? (preset?.phone ?? '+91 ')
        : (value.phone_number || ''),
    );
    setRelationship(value === 'new' ? (preset?.circleName ?? '') : (value.relationship ?? ''));
    setLinked(value === 'new' ? (preset?.haloUserId ?? null) : (value.halo_user_id ?? null));
    setChooseMember(false);
    setDeleteConfirm(false);
    action.clear();
    pickAction.clear();
  };

  const addedUserIds = new Set(
    contacts.map(item => item.halo_user_id).filter((id): id is number => id != null),
  );

  const directMembers = Array.from(
    new Map(
      circles
        .filter(isDirectCircle)
        .flatMap(circle => circle.members.filter(member => member.user_id !== data?.me.id))
        .map(member => [member.user_id, member] as const),
    ).values(),
  );

  const circleGroups = [
    ...(directMembers.length > 0
      ? [{ id: '__direct__', name: 'Direct connections', members: directMembers }]
      : []),
    ...circles
      .filter(circle => !isDirectCircle(circle))
      .map(circle => ({
        id: circle.id,
        name: circleDisplayName(circle, data?.me.id),
        members: circle.members.filter(member => member.user_id !== data?.me.id),
      }))
      .filter(group => group.members.length > 0),
  ];

  const quickAddMember = (member: { user_id: number; name: string }, circleName: string) => {
    if (!api || quickAddingId !== null || addedUserIds.has(member.user_id)) return;
    hapticTap();
    setQuickAddingId(member.user_id);
    action.clear();
    void action.run(async () => {
      try {
        const saved = await api.saveEmergencyContact(undefined, {
          name: (member.name || 'Circle member').slice(0, 80),
          phone_number: '',
          relationship: circleName.slice(0, 40),
          halo_user_id: member.user_id,
        });
        hapticSuccess();
        const updated = contacts.filter(item => item.id !== saved.id).concat(saved);
        onChange(updated.sort((a, b) => a.name.localeCompare(b.name)));
      } finally {
        setQuickAddingId(null);
      }
    });
  };

  const pickFromPhone = () => {
    if (!contactsSupported) return;
    hapticTap();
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
      if (!pickedPhone) {
        throw new Error('The selected contact does not have a phone number.');
      }
      openEditor('new', { name: pickedName.slice(0, 80), phone: pickedPhone });
    });
  };

  const contactDetail = (item: EmergencyContact) => {
    if (item.halo_user_id && item.phone_number) return `In-app · ${item.phone_number}`;
    if (item.halo_user_id) return 'In-app SOS alerts';
    return item.phone_number || 'Phone only';
  };

  return (
    <Page
      onBack={action.busy || quickAddingId !== null ? undefined : editor ? leaveEditor : onBack}
      headerTitle={editor ? (contact ? 'Edit contact' : 'Add contact') : 'SOS contacts'}
    >
      <Notice text={action.error || pickAction.error} />

      {editor ? (
        <>
          <Field label="Name" value={name} onChangeText={setName} maxLength={80} placeholder="e.g. Riya Sharma" />
          <View style={styles.fieldGroup}>
            <Field
              label={linked !== null ? 'Phone number (optional)' : 'Phone number'}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              maxLength={25}
              placeholder="+91 98765 43210"
            />
            {linked !== null && !effectivePhone ? (
              <Quiet style={styles.helperText}>
                Add a number anytime for direct calls or SMS fallback.
              </Quiet>
            ) : null}
          </View>
          <Field label="Relationship (optional)" value={relationship} onChangeText={setRelationship} maxLength={40} placeholder="e.g. Sister, Roommate" />

          <Section title="In-app SOS alerts" panel>
            <Row
              title="Link to Halo"
              detail={members.find(member => member.user_id === linked)?.name ?? (linked ? 'Linked' : 'Optional')}
              expanded={chooseMember}
              onPress={() => setChooseMember(value => !value)}
            />
            {chooseMember ? (
              <>
                <Row
                  title="Phone only"
                  selected={!linked}
                  onPress={() => { setLinked(null); setChooseMember(false); }}
                />
                {members.map(member => (
                  <Row
                    key={member.user_id}
                    title={member.name}
                    selected={linked === member.user_id}
                    onPress={() => { setLinked(member.user_id); setChooseMember(false); }}
                  />
                ))}
              </>
            ) : (
              <Quiet style={styles.note}>
                Linked Circle members receive live in-app SOS alerts.
              </Quiet>
            )}
          </Section>

          <Button
            label="Save contact"
            icon="checkmark"
            disabled={!canSave}
            busy={action.busy}
            onPress={() => void action.run(async () => {
              if (!api) return;
              const saved = await api.saveEmergencyContact(contact?.id, {
                name: name.trim(),
                phone_number: effectivePhone,
                relationship: relationship.trim(),
                halo_user_id: linked,
              });
              hapticSuccess();
              const updated = contacts.filter(item => item.id !== saved.id).concat(saved);
              onChange(updated.sort((a, b) => a.name.localeCompare(b.name)));
              leaveEditor();
            })}
          />

          {contact ? (
            deleteConfirm ? (
              <View style={styles.group}>
                <Copy>Remove {contact.name} from your SOS contacts?</Copy>
                <Button
                  label="Remove contact"
                  variant="danger"
                  disabled={action.busy}
                  onPress={() => void action.run(async () => {
                    if (!api) return;
                    await api.deleteEmergencyContact(contact.id);
                    onChange(contacts.filter(item => item.id !== contact.id));
                    leaveEditor();
                  })}
                />
                <Button label="Keep contact" variant="link" onPress={() => setDeleteConfirm(false)} />
              </View>
            ) : (
              <Button label="Remove contact" variant="link" onPress={() => setDeleteConfirm(true)} />
            )
          ) : null}
        </>
      ) : (
        <>
          {contacts.length ? (
            <Section title="Your contacts" panel>
              {contacts.map(item => (
                <Row
                  key={item.id}
                  title={item.name}
                  detail={contactDetail(item)}
                  leading={<Avatar name={item.name} />}
                  onPress={() => openEditor(item)}
                />
              ))}
            </Section>
          ) : (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIcon}>
                <Icon name="people-outline" size={22} tint={color.ink} />
              </View>
              <Strong style={styles.emptyTitle}>No SOS contacts yet</Strong>
              <Quiet style={styles.emptySub}>
                Tap + next to someone from a Circle, or add a phone number below.
              </Quiet>
            </View>
          )}

          {/* Crisp add actions (phone picker lives here instead of inside every form) */}
          <View style={styles.addRow}>
            {contactsSupported ? (
              <Pressable
                accessibilityRole="button"
                disabled={pickAction.busy || action.busy}
                onPress={pickFromPhone}
                style={({ pressed }) => [styles.addTile, pressed && styles.dim]}
              >
                <View style={styles.addIcon}>
                  {pickAction.busy ? (
                    <ActivityIndicator size="small" color={color.ink} />
                  ) : (
                    <Icon name="person-add-outline" size={17} tint={color.ink} />
                  )}
                </View>
                <Strong style={styles.addTileText}>From phone</Strong>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={action.busy}
              onPress={() => openEditor('new')}
              style={({ pressed }) => [styles.addTile, pressed && styles.dim]}
            >
              <View style={styles.addIcon}>
                <Icon name="add" size={18} tint={color.ink} />
              </View>
              <Strong style={styles.addTileText}>Add manually</Strong>
            </Pressable>
          </View>

          {circleGroups.length ? (
            <Section title="Add from your Circles">
              <Quiet style={styles.note}>
                One tap adds them for in-app SOS alerts. Phone number is optional.
              </Quiet>
              {circleGroups.map(group => (
                <View key={group.id} style={styles.circleGroup}>
                  <Strong style={styles.circleGroupTitle}>{group.name}</Strong>
                  <View style={styles.circleGroupCard}>
                    {group.members.map((member, idx) => {
                      const alreadyAdded = addedUserIds.has(member.user_id);
                      const isAdding = quickAddingId === member.user_id;
                      return (
                        <View
                          key={`${group.id}-${member.user_id}`}
                          style={[styles.memberRow, idx > 0 && styles.memberDivider]}
                        >
                          <Avatar name={member.name} size={38} />
                          <View style={styles.memberCopy}>
                            <Strong numberOfLines={1} style={styles.memberName}>
                              {member.name || 'Circle member'}
                            </Strong>
                            <Quiet numberOfLines={1} style={styles.memberSub}>
                              {alreadyAdded ? 'Added for SOS alerts' : 'In-app SOS alerts'}
                            </Quiet>
                          </View>
                          {alreadyAdded ? (
                            <View style={styles.addedBadge}>
                              <Icon name="checkmark" size={15} tint="#146353" />
                            </View>
                          ) : (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Add ${member.name || 'Circle member'} to SOS contacts`}
                              disabled={quickAddingId !== null}
                              onPress={() => quickAddMember(member, group.name)}
                              style={({ pressed }) => [styles.plusBtn, pressed && styles.dim]}
                            >
                              {isAdding ? (
                                <ActivityIndicator size="small" color={color.violet} />
                              ) : (
                                <Icon name="add" size={18} tint={color.violet} />
                              )}
                            </Pressable>
                          )}
                        </View>
                      );
                    })}
                  </View>
                </View>
              ))}
            </Section>
          ) : null}
        </>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  fieldGroup: { gap: s(4) },
  helperText: { fontSize: sf(12), lineHeight: sf(16), color: color.muted, paddingHorizontal: 2 },
  note: { paddingBottom: s(8) },
  group: { gap: s(10) },
  emptyCard: {
    backgroundColor: '#FFFCFA',
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: color.line,
    paddingVertical: s(24),
    paddingHorizontal: s(20),
    alignItems: 'center',
    gap: s(6),
  },
  emptyIcon: {
    width: s(44),
    height: s(44),
    borderRadius: s(22),
    backgroundColor: '#F4EEF5',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: s(2),
  },
  emptyTitle: { fontSize: sf(16), color: color.ink },
  emptySub: { fontSize: sf(13), lineHeight: sf(18), textAlign: 'center', color: color.muted },
  addRow: { flexDirection: 'row', gap: s(9) },
  addTile: {
    flex: 1,
    minHeight: s(50),
    borderRadius: s(14),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
    paddingHorizontal: s(12),
  },
  addIcon: {
    width: s(28),
    height: s(28),
    borderRadius: s(14),
    backgroundColor: '#F4EEF5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addTileText: { fontSize: sf(14), color: color.ink },
  circleGroup: { gap: s(6), marginTop: s(6) },
  circleGroupTitle: { fontSize: sf(12.5), letterSpacing: 0.4, color: color.muted, paddingHorizontal: 4 },
  circleGroupCard: {
    backgroundColor: '#FFFCFA',
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: s(13),
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(11),
    paddingVertical: s(11),
  },
  memberDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
  },
  memberCopy: { flex: 1, minWidth: 0, gap: 1 },
  memberName: { fontSize: sf(15), lineHeight: sf(20), color: color.ink },
  memberSub: { fontSize: sf(12.5), lineHeight: sf(16), color: color.muted },
  plusBtn: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    backgroundColor: '#F1EBFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addedBadge: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    backgroundColor: '#E3F4EE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dim: { opacity: 0.7 },
});
