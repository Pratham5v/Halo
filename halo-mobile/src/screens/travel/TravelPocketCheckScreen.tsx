import { trackEvent } from '../../analytics';
import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSequence, withSpring } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import type { TravelPocketCheckItemRecord } from '../../api';
import { TravelGlyph, TravelHeader } from '../../components/TravelChrome';
import { Icon, Quiet, Strong, color } from '../../components/ui';
import {
  DEFAULT_DAILY_POCKET_CHECKLIST,
  readDailyPocketChecklist,
  saveDailyPocketChecklist,
} from '../../daily-pocket-check';
import { useSession } from '../../session';
import { TRAVEL_PALETTES, useTravelMode } from '../../travel-mode';

import { s, sf } from '../../layout';
type GroupId = 'departure' | 'stepping_out';

export function TravelPocketCheckScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string }>();
  const isDaily = params.mode === 'daily';
  const { data } = useSession();
  const userId = data?.me.id;
  const {
    palette: travelPalette,
    pocketChecklist: travelChecklist,
    togglePocketCheckItem: toggleTravelItem,
    addPocketCheckItem: addTravelItem,
    removePocketCheckItem: removeTravelItem,
    resetPocketCheckGroup: resetTravelGroup,
  } = useTravelMode();
  const palette = isDaily ? TRAVEL_PALETTES.violet : travelPalette;

  const [dailyList, setDailyList] = useState<TravelPocketCheckItemRecord[]>(DEFAULT_DAILY_POCKET_CHECKLIST);
  useEffect(() => {
    if (!isDaily || userId === undefined) return;
    let active = true;
    void readDailyPocketChecklist(userId).then(stored => {
      if (active) setDailyList(stored);
    });
    return () => { active = false; };
  }, [isDaily, userId]);

  const persistDaily = async (updater: (prev: TravelPocketCheckItemRecord[]) => TravelPocketCheckItemRecord[]) => {
    setDailyList(prev => {
      const next = updater(prev);
      if (userId !== undefined) void saveDailyPocketChecklist(userId, next).catch(() => undefined);
      return next;
    });
  };

  const pocketChecklist = isDaily ? dailyList : travelChecklist;
  const togglePocketCheckItem = isDaily
    ? (id: string) => persistDaily(prev => prev.map(i => (i.id === id ? { ...i, checked: !i.checked } : i)))
    : toggleTravelItem;
  const addPocketCheckItem = isDaily
    ? (label: string, grp: GroupId) =>
        persistDaily(prev => [...prev, { id: `dp-${Date.now()}`, label, group: grp, checked: false }])
    : addTravelItem;
  const removePocketCheckItem = isDaily
    ? (id: string) => persistDaily(prev => prev.filter(i => i.id !== id))
    : removeTravelItem;
  const resetPocketCheckGroup = isDaily
    ? (grp: GroupId) => persistDaily(prev => prev.map(i => (i.group === grp ? { ...i, checked: false } : i)))
    : resetTravelGroup;

  const [group, setGroup] = useState<GroupId>('departure');
  const [draft, setDraft] = useState('');

  const items = pocketChecklist.filter(item => item.group === group);
  const doneCount = items.filter(item => item.checked).length;

  const handleAdd = async () => {
    const clean = draft.trim();
    if (!clean) return;
    setDraft('');
    await addPocketCheckItem(clean, group);
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag="POCKET CHECK"
        palette={palette}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        onSos={() => router.push('/sos')}
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.titleBlock}>
            <View style={styles.titleRow}>
              <Text maxFontSizeMultiplier={1.1} style={styles.headline}>Pocket check.</Text>
              <View style={styles.pillWrap}>
                {doneCount > 0 ? (
                  <Pressable
                    onPress={() => void resetPocketCheckGroup(group)}
                    accessibilityRole="button"
                    style={styles.resetBtn}
                  >
                    <Text maxFontSizeMultiplier={1.2} style={[styles.resetText, { color: palette.accent }]}>Reset</Text>
                  </Pressable>
                ) : null}
                <View style={[styles.progressPill, { backgroundColor: palette.mist }]}>
                  <Text maxFontSizeMultiplier={1.2} style={[styles.progressText, { color: palette.mistInk }]}>
                    {doneCount} / {items.length}
                  </Text>
                </View>
              </View>
            </View>
            <Quiet style={styles.lede}>
              {isDaily
                ? 'Small things you take every day. Saved privately on your phone.'
                : 'Small things people forget. Saved on your phone for future trips.'}
            </Quiet>
          </View>

          <View style={styles.groupRow}>
            {([
              { id: 'departure' as const, label: isDaily ? 'Before stepping out' : 'Before leaving' },
              { id: 'stepping_out' as const, label: isDaily ? 'For the ride home' : 'Stepping out' },
            ]).map(tab => {
              const active = group === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => setGroup(tab.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={({ pressed }) => [
                    styles.groupBtn,
                    active && { backgroundColor: palette.mist, borderColor: palette.accent },
                    pressed && { opacity: 0.78 },
                  ]}
                >
                  <Strong
                    style={
                      active
                        ? { ...styles.groupText, color: palette.mistInk }
                        : styles.groupText
                    }
                  >
                    {tab.label}
                  </Strong>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.listPanel}>
            {items.length === 0 ? (
              <View style={styles.emptyState}>
                <Quiet style={{ fontSize: 13.5 }}>
                  No items here yet. Add one below to keep for future trips.
                </Quiet>
              </View>
            ) : items.map((item, idx) => (
              <PocketCheckRow
                key={item.id}
                item={item}
                isLast={idx === items.length - 1}
                onToggle={() => {
                  const willCheck = !item.checked;
                  const allOthersDone = items.every(other => other.id === item.id || other.checked);
                  if (willCheck && allOthersDone) {
                    trackEvent('pocket_check_completed', { scope: isDaily ? 'daily' : 'travel', group });
                  }
                  void togglePocketCheckItem(item.id);
                }}
                onRemove={() => void removePocketCheckItem(item.id)}
              />
            ))}
          </View>

          <View style={styles.addRow}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={
                group === 'departure'
                  ? 'Add item (e.g. adapter, sunglasses)'
                  : 'Add item (e.g. hotel card, umbrella)'
              }
              placeholderTextColor={color.muted}
              style={styles.input}
              returnKeyType="done"
              onSubmitEditing={() => void handleAdd()}
              maxLength={60}
            />
            <Pressable
              onPress={() => void handleAdd()}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.addBtn,
                { backgroundColor: palette.accent },
                (!draft.trim() || pressed) && { opacity: 0.72 },
              ]}
            >
              <Strong style={{ color: color.white, fontSize: 13.5 }}>Add</Strong>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function PocketCheckRow({
  item,
  isLast,
  onToggle,
  onRemove,
}: {
  item: TravelPocketCheckItemRecord;
  isLast: boolean;
  onToggle: () => void;
  onRemove: () => void;
}) {
  const bounce = useSharedValue(1);
  const checkStyle = useAnimatedStyle(() => ({
    transform: [{ scale: bounce.get() }],
  }));

  return (
    <View style={[styles.row, isLast && styles.lastRow]}>
      <Pressable
        onPress={() => {
          bounce.set(
            withSequence(
              withSpring(0.84, { damping: 12, stiffness: 420, reduceMotion: ReduceMotion.System }),
              withSpring(1.12, { damping: 10, stiffness: 360, reduceMotion: ReduceMotion.System }),
              withSpring(1, { damping: 14, stiffness: 280, reduceMotion: ReduceMotion.System }),
            ),
          );
          onToggle();
        }}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.checked }}
        style={styles.rowMain}
      >
        <Animated.View
          style={[
            styles.checkbox,
            item.checked && { backgroundColor: '#16745D', borderColor: '#16745D' },
            checkStyle,
          ]}
        >
          {item.checked ? <TravelGlyph name="check" tint={color.white} size={13} /> : null}
        </Animated.View>
        <Text maxFontSizeMultiplier={1.12} style={[styles.itemLabel, item.checked && styles.itemChecked]}>{item.label}</Text>
      </Pressable>
      <Pressable
        onPress={onRemove}
        accessibilityLabel={`Remove ${item.label}`}
        style={styles.removeBtn}
      >
        <Icon name="close-circle-outline" tint={color.muted} size={16} />
      </Pressable>
    </View>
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
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(10),
  },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(34),
    lineHeight: sf(38),
    letterSpacing: -1,
    color: color.ink,
  },
  progressPill: {
    paddingHorizontal: s(11),
    paddingVertical: s(5),
    borderRadius: 999,
  },
  pillWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
  },
  resetBtn: {
    paddingHorizontal: s(6),
    paddingVertical: s(4),
  },
  resetText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12.5),
  },
  emptyState: {
    paddingVertical: s(20),
    alignItems: 'center',
  },
  progressText: { fontFamily: 'DMSans_700Bold', fontSize: sf(12) },
  lede: { fontSize: sf(14.5), lineHeight: sf(20) },
  groupRow: { flexDirection: 'row', gap: s(9) },
  groupBtn: {
    flex: 1,
    minHeight: s(44),
    borderRadius: s(14),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupText: { fontSize: sf(13.5) },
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
    gap: s(8),
    paddingVertical: s(13),
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  lastRow: { borderBottomWidth: 0 },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
  },
  checkbox: {
    width: s(24),
    height: s(24),
    borderRadius: s(8),
    borderWidth: 1.5,
    borderColor: '#CBBFD0',
    backgroundColor: color.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemLabel: {
    flex: 1,
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(14.5),
    color: color.ink,
  },
  itemChecked: {
    color: color.muted,
    textDecorationLine: 'line-through',
  },
  removeBtn: {
    width: s(34),
    height: s(34),
    alignItems: 'center',
    justifyContent: 'center',
  },
  addRow: { flexDirection: 'row', gap: s(9) },
  input: {
    flex: 1,
    minHeight: s(46),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(14),
    paddingHorizontal: s(14),
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(14),
    color: color.ink,
  },
  addBtn: {
    minHeight: s(46),
    paddingHorizontal: s(18),
    borderRadius: s(14),
    alignItems: 'center',
    justifyContent: 'center',
  },
});
