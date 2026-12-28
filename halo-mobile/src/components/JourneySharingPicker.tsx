import { Pressable, StyleSheet, View } from 'react-native';

import type { Circle, EmergencyContact } from '../api';
import { Avatar, color, Icon, Quiet, Row, Strong } from './ui';

import { s, sf } from '../layout';
export type ExtraPersonOption = {
  userId: number;
  name: string;
  source: string;
};

export function buildExtraPeople({
  allCircles,
  emergencyContacts,
  selectedCircle,
  ownerId,
}: {
  allCircles: Circle[];
  emergencyContacts: EmergencyContact[];
  selectedCircle?: Circle;
  ownerId: number;
}): ExtraPersonOption[] {
  const inSelected = new Set(
    selectedCircle?.members.map(member => member.user_id) ?? [],
  );
  const byId = new Map<number, ExtraPersonOption>();
  for (const contact of emergencyContacts) {
    const uid = contact.halo_user_id;
    if (!uid || uid === ownerId || inSelected.has(uid) || byId.has(uid)) continue;
    byId.set(uid, {
      userId: uid,
      name: contact.name.trim() || 'Contact',
      source: contact.relationship?.trim() || 'Emergency contact',
    });
  }
  for (const circle of allCircles) {
    if (circle.id === selectedCircle?.id) continue;
    for (const member of circle.members) {
      const uid = member.user_id;
      if (uid === ownerId || inSelected.has(uid) || byId.has(uid)) continue;
      byId.set(uid, {
        userId: uid,
        name: member.name.trim() || 'Circle member',
        source: circle.name,
      });
    }
  }
  return Array.from(byId.values());
}

export function formatSharingSummary({
  circle,
  ownerId,
  selectedMemberIds,
  extraPeople = [],
  extraRecipientIds = [],
  shareRoute,
  hasCircles,
}: {
  circle?: Circle;
  ownerId: number;
  selectedMemberIds: number[];
  extraPeople?: ExtraPersonOption[];
  extraRecipientIds?: number[];
  shareRoute?: boolean;
  hasCircles: boolean;
}) {
  if (!circle) {
    return hasCircles ? 'Choose who gets updates for this trip.' : 'Add someone in Circles before starting.';
  }
  const members = circle.members.filter(member => member.user_id !== ownerId);
  const chosen = selectedMemberIds.length
    ? members.filter(member => selectedMemberIds.includes(member.user_id))
    : [];
  const baseWho = chosen.length
    ? chosen.length <= 2
      ? chosen.map(member => member.name || 'Member').join(', ')
      : `${chosen.length} people`
    : 'Whole circle';
  const extras = extraPeople.filter(person => extraRecipientIds.includes(person.userId));
  const extraLabel = extras.length
    ? extras.length <= 2
      ? ` + ${extras.map(person => person.name).join(', ')}`
      : ` + ${extras.length} more`
    : '';
  const visibility = shareRoute ? 'Demo route shared' : 'Updates only · Location off';
  return `${baseWho}${extraLabel} · ${visibility}`;
}

export function JourneySharingPicker({
  circles,
  selectedCircle,
  ownerId,
  selectedMemberIds,
  extraPeople = [],
  extraRecipientIds = [],
  onSelectCircle,
  onToggleMember,
  onSelectWholeCircle,
  onToggleExtra,
  canDemoRoute = false,
  shareRoute = false,
  onChangeShareRoute,
}: {
  circles: Circle[];
  selectedCircle?: Circle;
  ownerId: number;
  selectedMemberIds: number[];
  extraPeople?: ExtraPersonOption[];
  extraRecipientIds?: number[];
  onSelectCircle: (circleId: string) => void;
  onToggleMember: (userId: number) => void;
  onSelectWholeCircle: () => void;
  onToggleExtra?: (userId: number) => void;
  canDemoRoute?: boolean;
  shareRoute?: boolean;
  onChangeShareRoute?: (value: boolean) => void;
}) {
  const members = selectedCircle?.members.filter(member => member.user_id !== ownerId) ?? [];
  const wholeCircle = selectedMemberIds.length === 0;

  return (
    <View style={styles.editor}>
      {circles.length > 0 ? (
        <View style={styles.block}>
          <Strong>Choose a circle</Strong>
          {circles.map(item => {
            const count = Math.max(0, item.members.filter(m => m.user_id !== ownerId).length);
            return (
              <Row
                key={item.id}
                title={item.name}
                detail={`${count} ${count === 1 ? 'person' : 'people'}`}
                selected={item.id === selectedCircle?.id}
                trailing={<Icon name={item.id === selectedCircle?.id ? 'radio-button-on' : 'radio-button-off'} tint={color.violet} />}
                onPress={() => onSelectCircle(item.id)}
              />
            );
          })}
        </View>
      ) : null}

      {selectedCircle && members.length > 0 ? (
        <View style={styles.block}>
          <Strong>Who in {selectedCircle.name}</Strong>
          <Quiet>Share with everyone in this circle, or narrow down to specific people.</Quiet>
          <View style={styles.chips}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: wholeCircle }}
              onPress={onSelectWholeCircle}
              style={[styles.chip, wholeCircle && styles.chipSelected]}
            >
              <Icon name="people-outline" size={14} tint={wholeCircle ? color.violet : color.muted} />
              <Strong style={wholeCircle ? styles.chipTextSelected : styles.chipText}>Whole circle</Strong>
            </Pressable>
            {members.map(member => {
              const active = selectedMemberIds.includes(member.user_id);
              const name = member.name || 'Circle member';
              return (
                <Pressable
                  key={member.user_id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => onToggleMember(member.user_id)}
                  style={[styles.chip, active && styles.chipSelected]}
                >
                  <Avatar name={name} size={20} />
                  <Strong style={active ? styles.chipTextSelected : styles.chipText}>
                    {name}
                  </Strong>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {selectedCircle && extraPeople.length > 0 && onToggleExtra ? (
        <View style={styles.block}>
          <Strong>Also include someone else</Strong>
          <Quiet>Add people from your other circles or linked emergency contacts.</Quiet>
          <View style={styles.chips}>
            {extraPeople.map(person => {
              const active = extraRecipientIds.includes(person.userId);
              return (
                <Pressable
                  key={person.userId}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => onToggleExtra(person.userId)}
                  style={[styles.chip, active && styles.chipSelected]}
                >
                  <Avatar name={person.name} size={20} />
                  <Strong style={active ? styles.chipTextSelected : styles.chipText}>
                    {person.name}
                  </Strong>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {canDemoRoute && onChangeShareRoute ? (
        <View style={styles.block}>
          <Strong>What they can see</Strong>
          <Row
            title="Trip updates only"
            detail="Departure, ETA, and arrival"
            selected={!shareRoute}
            onPress={() => onChangeShareRoute(false)}
            trailing={<Icon name={shareRoute ? 'radio-button-off' : 'radio-button-on'} tint={color.violet} />}
          />
          <Row
            title="Trip updates and demo route"
            detail="An illustrated route while your trip is active"
            selected={shareRoute}
            onPress={() => onChangeShareRoute(true)}
            trailing={<Icon name={shareRoute ? 'radio-button-on' : 'radio-button-off'} tint={color.violet} />}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  editor: {
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    borderRadius: s(16),
    padding: s(12),
    gap: s(12),
  },
  block: { gap: s(6) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: s(7), paddingTop: 2 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    minHeight: s(36),
    paddingHorizontal: s(11),
    paddingVertical: s(6),
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFFFF',
  },
  chipSelected: {
    borderColor: '#C9B7F1',
    backgroundColor: color.lilac,
  },
  chipText: { fontSize: sf(13), color: color.ink },
  chipTextSelected: { fontSize: sf(13), color: color.violet },
});
