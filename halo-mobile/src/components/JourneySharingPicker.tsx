import { Pressable, StyleSheet, View } from 'react-native';

import type { Circle } from '../api';
import { Avatar, color, Icon, Quiet, Row, Strong } from './ui';

export function formatSharingSummary({
  circle,
  ownerId,
  selectedMemberIds,
  shareRoute,
  hasCircles,
}: {
  circle?: Circle;
  ownerId: number;
  selectedMemberIds: number[];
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
  const who = chosen.length
    ? chosen.length <= 2
      ? chosen.map(member => member.name || 'Member').join(', ')
      : `${chosen.length} people`
    : 'Whole circle';
  const visibility = shareRoute ? 'Demo route shared' : 'Updates only · Location off';
  return `${who} · ${visibility}`;
}

export function JourneySharingPicker({
  circles,
  selectedCircle,
  ownerId,
  selectedMemberIds,
  onSelectCircle,
  onToggleMember,
  onSelectWholeCircle,
  canDemoRoute = false,
  shareRoute = false,
  onChangeShareRoute,
}: {
  circles: Circle[];
  selectedCircle?: Circle;
  ownerId: number;
  selectedMemberIds: number[];
  onSelectCircle: (circleId: string) => void;
  onToggleMember: (userId: number) => void;
  onSelectWholeCircle: () => void;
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
          {circles.map(item => (
            <Row
              key={item.id}
              title={item.name}
              detail={`${Math.max(0, item.members.filter(m => m.user_id !== ownerId).length)} ${item.members.filter(m => m.user_id !== ownerId).length === 1 ? 'person' : 'people'}`}
              selected={item.id === selectedCircle?.id}
              trailing={<Icon name={item.id === selectedCircle?.id ? 'radio-button-on' : 'radio-button-off'} tint={color.violet} />}
              onPress={() => onSelectCircle(item.id)}
            />
          ))}
        </View>
      ) : null}

      {selectedCircle && members.length > 0 ? (
        <View style={styles.block}>
          <Strong>Who in {selectedCircle.name}</Strong>
          <Quiet>Share with everyone in this circle, or pick specific people.</Quiet>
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
    borderRadius: 16,
    padding: 12,
    gap: 12,
  },
  block: { gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, paddingTop: 2 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFFFF',
  },
  chipSelected: {
    borderColor: '#C9B7F1',
    backgroundColor: color.lilac,
  },
  chipText: { fontSize: 13, color: color.ink },
  chipTextSelected: { fontSize: 13, color: color.violet },
});
