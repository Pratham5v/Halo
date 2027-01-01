import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { circleDisplayName, getDirectPeer, isDirectCircle, type Circle, type EmergencyContact } from '../api';
import { hapticTap, hapticTick, hapticWarn } from '../haptics';
import { s, sf } from '../layout';
import { useSeasonalTheme } from '../seasonal-theme';
import { Avatar, Button, color, Icon, Quiet, Strong } from './ui';

const ink = '#21193D';

export type ExtraPersonOption = {
  userId: number;
  name: string;
  source: string;
};

export function getCircleMemberIds(circle: Circle | undefined, ownerId: number): number[] {
  if (!circle) return [];
  const seen = new Set<number>();
  const ids: number[] = [];
  for (const member of circle.members) {
    if (member.user_id === ownerId || seen.has(member.user_id)) continue;
    seen.add(member.user_id);
    ids.push(member.user_id);
  }
  return ids;
}

export function resolveSelectedMemberIds(
  selectedMemberIds: number[],
  allMemberIds: number[],
): number[] {
  const uniqueAll = Array.from(new Set(allMemberIds));
  if (uniqueAll.length === 0 || selectedMemberIds.length === 0) return [];
  const allowed = new Set(uniqueAll);
  const valid = Array.from(new Set(selectedMemberIds)).filter(id => allowed.has(id));
  if (valid.length === 0 || valid.length === uniqueAll.length) return [];
  return valid;
}

export function resolveExtraRecipientIds(
  extraRecipientIds: number[],
  extraPeople?: ExtraPersonOption[],
): number[] {
  const unique = Array.from(new Set(extraRecipientIds));
  if (!extraPeople) return unique;
  const allowed = new Set(extraPeople.map(person => person.userId));
  return unique.filter(id => allowed.has(id));
}

export function toggleMemberSelection(
  prev: number[],
  userId: number,
  allMemberIds: number[],
): number[] {
  const uniqueAll = Array.from(new Set(allMemberIds));
  if (uniqueAll.length === 0) return [];
  const normalized = resolveSelectedMemberIds(prev, uniqueAll);
  if (!uniqueAll.includes(userId)) return normalized;
  const current = normalized.length === 0 ? uniqueAll : normalized;
  if (current.includes(userId)) {
    // Keep at least one member from the active circle; never wrap back to whole circle.
    if (current.length <= 1) return current.length === uniqueAll.length ? [] : current;
    const next = current.filter(id => id !== userId);
    return next.length === uniqueAll.length ? [] : next;
  }
  const next = [...current, userId];
  return next.length === uniqueAll.length ? [] : next;
}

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
      source: contact.relationship?.trim() || 'SOS contact',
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

function getUniqueCircleMembers(circle: Circle | undefined, ownerId: number) {
  if (!circle) return [];
  const seen = new Set<number>();
  return circle.members.filter(member => {
    if (member.user_id === ownerId || seen.has(member.user_id)) return false;
    seen.add(member.user_id);
    return true;
  });
}

export function getRecipientCount({
  circle,
  ownerId,
  selectedMemberIds,
  extraPeople,
  extraRecipientIds = [],
}: {
  circle?: Circle;
  ownerId: number;
  selectedMemberIds: number[];
  extraPeople?: ExtraPersonOption[];
  extraRecipientIds?: number[];
}): number {
  const memberIds = getCircleMemberIds(circle, ownerId);
  const effectiveSelected = resolveSelectedMemberIds(selectedMemberIds, memberIds);
  const baseCount = effectiveSelected.length > 0 ? effectiveSelected.length : memberIds.length;
  const effectiveExtras = resolveExtraRecipientIds(extraRecipientIds, extraPeople);
  return baseCount + effectiveExtras.length;
}

export function formatSharingSummary({
  circle,
  ownerId,
  selectedMemberIds,
  extraPeople = [],
  extraRecipientIds = [],
  hasCircles,
}: {
  circle?: Circle;
  ownerId: number;
  selectedMemberIds: number[];
  extraPeople?: ExtraPersonOption[];
  extraRecipientIds?: number[];
  hasCircles: boolean;
}) {
  if (!circle) {
    return hasCircles ? 'Choose a circle' : 'Add someone in Circles';
  }
  const members = getUniqueCircleMembers(circle, ownerId);
  const effectiveSelected = resolveSelectedMemberIds(
    selectedMemberIds,
    members.map(member => member.user_id),
  );
  const chosen = effectiveSelected.length
    ? members.filter(member => effectiveSelected.includes(member.user_id))
    : [];
  const baseWho = chosen.length
    ? chosen.length <= 2
      ? chosen.map(member => member.name || 'Member').join(', ')
      : `${chosen.length} of ${members.length}`
    : members.length === 1
      ? (members[0].name || '1 person')
      : 'Whole circle';
  const effectiveExtras = resolveExtraRecipientIds(extraRecipientIds, extraPeople);
  const extras = extraPeople.filter(person => effectiveExtras.includes(person.userId));
  const extraLabel = extras.length
    ? extras.length === 1
      ? ` + ${extras[0].name}`
      : ` + ${extras.length}`
    : '';
  return `${baseWho}${extraLabel} · Updates only`;
}

export function JourneySharingSheet({
  visible,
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
  onClose,
}: {
  visible: boolean;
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
  onClose: () => void;
}) {
  const seasonal = useSeasonalTheme();
  const { bottom } = useSafeAreaInsets();
  const [extrasExpanded, setExtrasExpanded] = useState(false);

  // Use one unified accent tone across pills, icons, count badge, and primary CTA.
  const accent = seasonal.accent;
  const accentSoft = seasonal.accentSoft;
  const accentBorder = seasonal.useFrostMap ? seasonal.accentBorder : '#C4B0F6';
  const accentText = seasonal.useFrostMap ? seasonal.accentText : '#3B19C8';
  const countMutedActive = seasonal.useFrostMap ? seasonal.accentText : '#5E42C7';

  const members = getUniqueCircleMembers(selectedCircle, ownerId);
  const memberIds = members.map(member => member.user_id);
  const effectiveSelected = resolveSelectedMemberIds(selectedMemberIds, memberIds);
  const wholeCircle = effectiveSelected.length === 0;
  const onlyOneLeft = !wholeCircle && effectiveSelected.length === 1;
  const effectiveExtras = resolveExtraRecipientIds(extraRecipientIds, extraPeople);
  const showMembers = Boolean(selectedCircle && !isDirectCircle(selectedCircle) && members.length > 1);
  const showExtras = Boolean(selectedCircle && extraPeople.length > 0 && onToggleExtra);
  const extrasOpen = extrasExpanded || effectiveExtras.length > 0;
  const recipientCount = getRecipientCount({
    circle: selectedCircle,
    ownerId,
    selectedMemberIds: effectiveSelected,
    extraPeople,
    extraRecipientIds: effectiveExtras,
  });
  const peopleLabel = `${recipientCount} ${recipientCount === 1 ? 'person' : 'people'}`;

  const handleClose = () => {
    hapticTap();
    onClose();
  };

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={handleClose}
    >
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close sharing options"
          style={styles.dismissArea}
          onPress={handleClose}
        />
        <View style={[styles.sheet, { paddingBottom: Math.max(s(20), bottom + s(12)) }]}>
          <View style={styles.handle} />

          <Text accessibilityRole="header" style={styles.title}>Who gets updates?</Text>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {(() => {
              const directList = circles.filter(isDirectCircle);
              const groupList = circles.filter(item => !isDirectCircle(item));
              return (
                <>
                  {directList.length > 0 ? (
                    <View style={styles.section}>
                      <Quiet style={styles.sectionLabel}>PEOPLE · 1-TO-1</Quiet>
                      <View style={styles.circleWrap}>
                        {directList.map(item => {
                          const active = item.id === selectedCircle?.id;
                          const peer = getDirectPeer(item, ownerId);
                          const display = circleDisplayName(item, ownerId);
                          return (
                            <Pressable
                              key={item.id}
                              accessibilityRole="radio"
                              accessibilityState={{ checked: active }}
                              onPress={() => {
                                if (!active) {
                                  hapticTick();
                                  onSelectCircle(item.id);
                                }
                              }}
                              style={({ pressed }) => [
                                styles.circlePill,
                                active && {
                                  backgroundColor: accentSoft,
                                  borderColor: accentBorder,
                                },
                                pressed && styles.pressed,
                              ]}
                            >
                              <Avatar name={display} portrait={peer?.avatar || undefined} size={20} />
                              <Strong
                                numberOfLines={1}
                                style={{
                                  ...styles.circlePillName,
                                  color: active ? accentText : ink,
                                }}
                              >
                                {display}
                              </Strong>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}

                  {groupList.length > 0 ? (
                    <View style={styles.section}>
                      <Quiet style={styles.sectionLabel}>CIRCLES</Quiet>
                      <View style={styles.circleWrap}>
                        {groupList.map(item => {
                          const active = item.id === selectedCircle?.id;
                          const count = getCircleMemberIds(item, ownerId).length;
                          return (
                            <Pressable
                              key={item.id}
                              accessibilityRole="radio"
                              accessibilityState={{ checked: active }}
                              onPress={() => {
                                if (!active) {
                                  hapticTick();
                                  onSelectCircle(item.id);
                                }
                              }}
                              style={({ pressed }) => [
                                styles.circlePill,
                                active && {
                                  backgroundColor: accentSoft,
                                  borderColor: accentBorder,
                                },
                                pressed && styles.pressed,
                              ]}
                            >
                              <Icon
                                name={active ? 'checkmark-circle' : 'radio-button-off'}
                                size={16}
                                tint={active ? accent : color.muted}
                              />
                              <Strong
                                numberOfLines={1}
                                style={{
                                  ...styles.circlePillName,
                                  color: active ? accentText : ink,
                                }}
                              >
                                {item.name}
                              </Strong>
                              <Quiet
                                style={{
                                  ...styles.circleCountInline,
                                  color: active ? countMutedActive : color.muted,
                                }}
                              >
                                · {count}
                              </Quiet>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}
                </>
              );
            })()}

            {showMembers && selectedCircle ? (
              <View style={styles.section}>
                <View style={styles.sectionHeaderRow}>
                  <Quiet style={styles.sectionLabel}>IN {selectedCircle.name.toUpperCase()}</Quiet>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ disabled: wholeCircle, selected: wholeCircle }}
                    disabled={wholeCircle}
                    hitSlop={8}
                    onPress={() => {
                      hapticTick();
                      onSelectWholeCircle();
                    }}
                    style={({ pressed }) => [styles.selectAllLink, pressed && !wholeCircle && styles.pressed]}
                  >
                    <Strong style={{ ...styles.selectAllText, color: wholeCircle ? color.muted : accent }}>
                      Select all
                    </Strong>
                  </Pressable>
                </View>
                <View style={styles.chips}>
                  {members.map(member => {
                    const included = wholeCircle || effectiveSelected.includes(member.user_id);
                    const isLastSelected = onlyOneLeft && included;
                    const name = member.name || 'Member';
                    return (
                      <Pressable
                        key={member.user_id}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: included }}
                        accessibilityHint={isLastSelected ? 'At least one person must stay selected.' : undefined}
                        onPress={() => {
                          if (isLastSelected) {
                            hapticWarn();
                            return;
                          }
                          hapticTick();
                          onToggleMember(member.user_id);
                        }}
                        style={({ pressed }) => [
                          styles.personChip,
                          included && {
                            backgroundColor: accentSoft,
                            borderColor: accentBorder,
                          },
                          pressed && styles.pressed,
                        ]}
                      >
                        <View style={[styles.avatarRing, included && styles.avatarRingActive]}>
                          <Avatar name={name} size={24} />
                        </View>
                        <Strong
                          numberOfLines={1}
                          style={{
                            ...styles.personName,
                            color: included ? accentText : ink,
                          }}
                        >
                          {name}
                        </Strong>
                        {included ? <Icon name="checkmark" size={14} tint={accent} /> : null}
                      </Pressable>
                    );
                  })}
                </View>
                {onlyOneLeft ? (
                  <Quiet style={styles.minNote}>Keep at least 1 person from {selectedCircle.name}.</Quiet>
                ) : null}
              </View>
            ) : null}

            {showExtras ? (
              <View style={styles.extrasSection}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: extrasOpen }}
                  onPress={() => {
                    hapticTap();
                    setExtrasExpanded(current => !current);
                  }}
                  style={({ pressed }) => [styles.extrasHeader, pressed && styles.pressed]}
                >
                  <View style={[styles.extrasIcon, { backgroundColor: accentSoft }]}>
                    <Icon name="person-add-outline" size={16} tint={accent} />
                  </View>
                  <Strong style={styles.extrasTitle}>Add someone else</Strong>
                  {effectiveExtras.length > 0 ? (
                    <View style={[styles.extrasBadge, { backgroundColor: accent }]}>
                      <Strong style={styles.extrasBadgeText}>+{effectiveExtras.length}</Strong>
                    </View>
                  ) : null}
                  <Icon name={extrasOpen ? 'chevron-up' : 'chevron-down'} size={17} tint={color.muted} />
                </Pressable>
                {extrasOpen ? (
                  <View style={styles.extrasBody}>
                    <View style={styles.chips}>
                      {extraPeople.map(person => {
                        const active = effectiveExtras.includes(person.userId);
                        return (
                          <Pressable
                            key={person.userId}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: active }}
                            onPress={() => {
                              hapticTick();
                              onToggleExtra?.(person.userId);
                            }}
                            style={({ pressed }) => [
                              styles.personChip,
                              active && {
                                backgroundColor: accentSoft,
                                borderColor: accentBorder,
                              },
                              pressed && styles.pressed,
                            ]}
                          >
                            <View style={[styles.avatarRing, active && styles.avatarRingActive]}>
                              <Avatar name={person.name} size={24} />
                            </View>
                            <View style={styles.extraPersonText}>
                              <Strong
                                numberOfLines={1}
                                style={{
                                  ...styles.personName,
                                  color: active ? accentText : ink,
                                }}
                              >
                                {person.name}
                              </Strong>
                              <Quiet numberOfLines={1} style={styles.personSource}>
                                {person.source}
                              </Quiet>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}
          </ScrollView>

          <Button
            label={recipientCount > 0 ? `Done · ${peopleLabel}` : 'Done'}
            onPress={handleClose}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(26, 23, 54, 0.38)',
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    backgroundColor: color.paper,
    borderTopLeftRadius: s(28),
    borderTopRightRadius: s(28),
    borderTopWidth: 1,
    borderColor: color.line,
    paddingHorizontal: s(20),
    paddingTop: s(10),
    maxHeight: '82%',
    gap: s(14),
  },
  handle: {
    alignSelf: 'center',
    width: s(38),
    height: s(4),
    borderRadius: s(2),
    backgroundColor: '#D6CADC',
  },
  title: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(25),
    lineHeight: sf(30),
    letterSpacing: -0.6,
    color: ink,
    flexShrink: 1,
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    gap: s(16),
    paddingBottom: s(2),
  },
  section: {
    gap: s(9),
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(8),
  },
  sectionLabel: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
    lineHeight: sf(15),
    letterSpacing: 0.7,
    color: color.muted,
  },
  circleWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(8),
  },
  circlePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    minHeight: s(42),
    paddingHorizontal: s(12),
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.white,
    maxWidth: '100%',
  },
  circlePillName: {
    fontSize: sf(14),
    lineHeight: sf(18),
    flexShrink: 1,
  },
  circleCountInline: {
    fontSize: sf(12.5),
    lineHeight: sf(16),
  },
  selectAllLink: {
    paddingVertical: s(2),
    paddingHorizontal: s(2),
  },
  selectAllText: {
    fontSize: sf(12.5),
    lineHeight: sf(16),
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(8),
  },
  minNote: {
    fontSize: sf(12),
    lineHeight: sf(16),
    color: color.muted,
  },
  personChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(7),
    minHeight: s(40),
    paddingLeft: s(7),
    paddingRight: s(11),
    paddingVertical: s(5),
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.white,
    maxWidth: '100%',
  },
  avatarRing: {
    borderRadius: 999,
  },
  avatarRingActive: {
    backgroundColor: color.white,
  },
  personName: {
    fontSize: sf(13.5),
    lineHeight: sf(17),
    flexShrink: 1,
  },
  extraPersonText: {
    gap: 1,
    flexShrink: 1,
  },
  personSource: {
    fontSize: sf(11),
    lineHeight: sf(13),
    color: color.muted,
  },
  extrasSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    paddingTop: s(10),
  },
  extrasHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    minHeight: s(44),
    paddingVertical: s(4),
  },
  extrasIcon: {
    width: s(32),
    height: s(32),
    borderRadius: s(16),
    alignItems: 'center',
    justifyContent: 'center',
  },
  extrasTitle: {
    flex: 1,
    fontSize: sf(14),
    lineHeight: sf(18),
    color: ink,
  },
  extrasBadge: {
    minWidth: s(24),
    height: s(22),
    borderRadius: 999,
    paddingHorizontal: s(7),
    alignItems: 'center',
    justifyContent: 'center',
  },
  extrasBadgeText: {
    color: color.white,
    fontSize: sf(11.5),
    lineHeight: sf(14),
  },
  extrasBody: {
    paddingTop: s(10),
  },
  pressed: {
    opacity: 0.72,
  },
});
