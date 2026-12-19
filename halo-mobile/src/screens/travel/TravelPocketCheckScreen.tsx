import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { TravelGlyph, TravelHeader } from '../../components/TravelChrome';
import { Icon, Quiet, Strong, color } from '../../components/ui';
import { useTravelMode } from '../../travel-mode';

type GroupId = 'departure' | 'stepping_out';

export function TravelPocketCheckScreen() {
  const router = useRouter();
  const {
    palette,
    pocketChecklist,
    togglePocketCheckItem,
    addPocketCheckItem,
    removePocketCheckItem,
    resetPocketCheckGroup,
  } = useTravelMode();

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
        onBack={() => router.back()}
        onSos={() => router.push('/sos')}
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.titleBlock}>
            <View style={styles.titleRow}>
              <Text style={styles.headline}>Pocket check.</Text>
              <View style={styles.pillWrap}>
                {doneCount > 0 ? (
                  <Pressable
                    onPress={() => void resetPocketCheckGroup(group)}
                    accessibilityRole="button"
                    style={styles.resetBtn}
                  >
                    <Text style={[styles.resetText, { color: palette.accent }]}>Reset</Text>
                  </Pressable>
                ) : null}
                <View style={[styles.progressPill, { backgroundColor: palette.mist }]}>
                  <Text style={[styles.progressText, { color: palette.mistInk }]}>
                    {doneCount} / {items.length}
                  </Text>
                </View>
              </View>
            </View>
            <Quiet style={styles.lede}>
              Small things people forget. Saved on your phone for future trips.
            </Quiet>
          </View>

          <View style={styles.groupRow}>
            {([
              { id: 'departure' as const, label: 'Before leaving' },
              { id: 'stepping_out' as const, label: 'Stepping out' },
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
              <View
                key={item.id}
                style={[styles.row, idx === items.length - 1 && styles.lastRow]}
              >
                <Pressable
                  onPress={() => void togglePocketCheckItem(item.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: item.checked }}
                  style={styles.rowMain}
                >
                  <View
                    style={[
                      styles.checkbox,
                      item.checked && {
                        backgroundColor: '#16745D',
                        borderColor: '#16745D',
                      },
                    ]}
                  >
                    {item.checked ? (
                      <TravelGlyph name="check" tint={color.white} size={13} />
                    ) : null}
                  </View>
                  <Text
                    style={[
                      styles.itemLabel,
                      item.checked && styles.itemChecked,
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void removePocketCheckItem(item.id)}
                  accessibilityLabel={`Remove ${item.label}`}
                  style={styles.removeBtn}
                >
                  <Icon name="close-circle-outline" tint={color.muted} size={16} />
                </Pressable>
              </View>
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

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 15,
  },
  titleBlock: { gap: 4 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: -1,
    color: color.ink,
  },
  progressPill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  pillWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  resetBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  resetText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 12.5,
  },
  emptyState: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  progressText: { fontFamily: 'DMSans_700Bold', fontSize: 12 },
  lede: { fontSize: 14.5, lineHeight: 20 },
  groupRow: { flexDirection: 'row', gap: 9 },
  groupBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupText: { fontSize: 13.5 },
  listPanel: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 18,
    paddingHorizontal: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  lastRow: { borderBottomWidth: 0 },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#CBBFD0',
    backgroundColor: color.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemLabel: {
    flex: 1,
    fontFamily: 'DMSans_700Bold',
    fontSize: 14.5,
    color: color.ink,
  },
  itemChecked: {
    color: color.muted,
    textDecorationLine: 'line-through',
  },
  removeBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addRow: { flexDirection: 'row', gap: 9 },
  input: {
    flex: 1,
    minHeight: 46,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontFamily: 'DMSans_400Regular',
    fontSize: 14,
    color: color.ink,
  },
  addBtn: {
    minHeight: 46,
    paddingHorizontal: 18,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
