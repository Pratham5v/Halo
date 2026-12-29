import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, FadeIn, ReduceMotion, SlideInDown, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Circle, EmergencyContact } from '../api';
import { hapticTap, hapticTick } from '../haptics';
import { s, sf } from '../layout';
import { useSeasonalTheme } from '../seasonal-theme';
import { Avatar, Button, color, Icon, Quiet, Strong } from './ui';

const ink = '#21193D';

export type ExtraPersonOption = {
  userId: number;
  name: string;
  source: string;
};

export function toggleMemberSelection(
  prev: number[],
  userId: number,
  allMemberIds: number[],
): number[] {
  const next = prev.length === 0
    ? allMemberIds.filter(id => id !== userId)
    : prev.includes(userId)
      ? prev.filter(id => id !== userId)
      : [...prev, userId];
  return next.length === 0 || next.length === allMemberIds.length ? [] : next;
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

export function getRecipientCount({
  circle,
  ownerId,
  selectedMemberIds,
  extraRecipientIds = [],
}: {
  circle?: Circle;
  ownerId: number;
  selectedMemberIds: number[];
  extraRecipientIds?: number[];
}): number {
  const members = circle?.members.filter(member => member.user_id !== ownerId) ?? [];
  const baseCount = selectedMemberIds.length
    ? members.filter(member => selectedMemberIds.includes(member.user_id)).length
    : members.length;
  return baseCount + extraRecipientIds.length;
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
  const members = circle.members.filter(member => member.user_id !== ownerId);
  const chosen = selectedMemberIds.length
    ? members.filter(member => selectedMemberIds.includes(member.user_id))
    : [];
  const baseWho = chosen.length
    ? chosen.length <= 2
      ? chosen.map(member => member.name || 'Member').join(', ')
      : `${chosen.length} of ${members.length}`
    : members.length === 1
      ? (members[0].name || '1 person')
      : 'Whole circle';
  const extras = extraPeople.filter(person => extraRecipientIds.includes(person.userId));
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
  if (!visible) return null;
  return (
    <JourneySharingSheetBody
      circles={circles}
      selectedCircle={selectedCircle}
      ownerId={ownerId}
      selectedMemberIds={selectedMemberIds}
      extraPeople={extraPeople}
      extraRecipientIds={extraRecipientIds}
      onSelectCircle={onSelectCircle}
      onToggleMember={onToggleMember}
      onSelectWholeCircle={onSelectWholeCircle}
      onToggleExtra={onToggleExtra}
      onClose={onClose}
    />
  );
}

function JourneySharingSheetBody({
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
  const [closing, setClosing] = useState(false);
  const exitProgress = useSharedValue(1);
  const scrimExitStyle = useAnimatedStyle(() => ({
    opacity: exitProgress.get(),
  }));
  const sheetExitStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - exitProgress.get()) * 420 }],
  }));

  // Use one unified accent tone across pills, icons, count badge, and primary CTA.
  const accent = seasonal.accent;
  const accentSoft = seasonal.accentSoft;
  const accentBorder = seasonal.useFrostMap ? seasonal.accentBorder : '#C4B0F6';
  const accentText = seasonal.useFrostMap ? seasonal.accentText : '#3B19C8';
  const countMutedActive = seasonal.useFrostMap ? seasonal.accentText : '#5E42C7';

  const members = selectedCircle?.members.filter(member => member.user_id !== ownerId) ?? [];
  const wholeCircle = selectedMemberIds.length === 0;
  const showMembers = Boolean(selectedCircle && members.length > 1);
  const showExtras = Boolean(selectedCircle && extraPeople.length > 0 && onToggleExtra);
  const extrasOpen = extrasExpanded || extraRecipientIds.length > 0;
  const recipientCount = getRecipientCount({
    circle: selectedCircle,
    ownerId,
    selectedMemberIds,
    extraRecipientIds,
  });
  const peopleLabel = `${recipientCount} ${recipientCount === 1 ? 'person' : 'people'}`;

  const handleClose = () => {
    if (closing) return;
    setClosing(true);
    hapticTap();
    exitProgress.set(
      withTiming(
        0,
        { duration: 190, easing: Easing.in(Easing.cubic), reduceMotion: ReduceMotion.System },
        finished => {
          if (finished) scheduleOnRN(onClose);
        },
      ),
    );
  };

  return (
    <Modal
      transparent
      visible
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <View style={styles.backdrop}>
        <Animated.View
          entering={FadeIn.duration(200).easing(Easing.out(Easing.quad)).reduceMotion(ReduceMotion.System)}
          style={[styles.scrim, scrimExitStyle]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close sharing options"
            style={StyleSheet.absoluteFill}
            onPress={handleClose}
          />
        </Animated.View>
        <Animated.View
          entering={SlideInDown.duration(260).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System)}
          style={[
            styles.sheet,
            { paddingBottom: Math.max(s(20), bottom + s(12)) },
            sheetExitStyle,
          ]}
        >
          <View style={styles.handle} />

          <View style={styles.headerRow}>
            <Text accessibilityRole="header" style={styles.title}>Who gets updates?</Text>
            {recipientCount > 0 ? (
              <View style={[styles.countPill, { backgroundColor: accentSoft }]}>
                <Strong style={{ ...styles.countText, color: accentText }}>{peopleLabel}</Strong>
              </View>
            ) : null}
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {circles.length > 0 ? (
              <View style={styles.section}>
                <Quiet style={styles.sectionLabel}>CIRCLES</Quiet>
                <View style={styles.circleWrap}>
                  {circles.map(item => {
                    const active = item.id === selectedCircle?.id;
                    const count = Math.max(0, item.members.filter(m => m.user_id !== ownerId).length);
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

            {showMembers && selectedCircle ? (
              <View style={styles.section}>
                <View style={styles.sectionHeaderRow}>
                  <Quiet style={styles.sectionLabel}>IN {selectedCircle.name.toUpperCase()}</Quiet>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: wholeCircle }}
                    hitSlop={8}
                    onPress={() => {
                      hapticTick();
                      onSelectWholeCircle();
                    }}
                    style={[
                      styles.allToggle,
                      wholeCircle
                        ? { backgroundColor: accentSoft, borderColor: accentBorder }
                        : styles.allToggleIdle,
                    ]}
                  >
                    <Strong
                      style={{
                        ...styles.allToggleText,
                        color: wholeCircle ? accentText : accent,
                      }}
                    >
                      {wholeCircle ? 'Everyone' : 'Select all'}
                    </Strong>
                  </Pressable>
                </View>
                <View style={styles.chips}>
                  {members.map(member => {
                    const included = wholeCircle || selectedMemberIds.includes(member.user_id);
                    const name = member.name || 'Member';
                    return (
                      <Pressable
                        key={member.user_id}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: included }}
                        onPress={() => {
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
                  {extraRecipientIds.length > 0 ? (
                    <View style={[styles.extrasBadge, { backgroundColor: accent }]}>
                      <Strong style={styles.extrasBadgeText}>+{extraRecipientIds.length}</Strong>
                    </View>
                  ) : null}
                  <Icon name={extrasOpen ? 'chevron-up' : 'chevron-down'} size={17} tint={color.muted} />
                </Pressable>
                {extrasOpen ? (
                  <View style={styles.extrasBody}>
                    <View style={styles.chips}>
                      {extraPeople.map(person => {
                        const active = extraRecipientIds.includes(person.userId);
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
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(26, 23, 54, 0.36)',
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(10),
  },
  title: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(25),
    lineHeight: sf(30),
    letterSpacing: -0.6,
    color: ink,
    flexShrink: 1,
  },
  countPill: {
    paddingHorizontal: s(10),
    paddingVertical: s(4),
    borderRadius: 999,
  },
  countText: {
    fontSize: sf(12),
    lineHeight: sf(16),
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
  allToggle: {
    paddingHorizontal: s(10),
    paddingVertical: s(4),
    borderRadius: 999,
    borderWidth: 1,
  },
  allToggleIdle: {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
  },
  allToggleText: {
    fontSize: sf(12),
    lineHeight: sf(16),
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(8),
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
