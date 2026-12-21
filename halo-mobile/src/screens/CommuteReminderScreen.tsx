import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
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

import { TravelGlyph, TravelPrimaryButton } from '../components/TravelChrome';
import { Icon, Quiet, Strong, color } from '../components/ui';
import {
  DEFAULT_COMMUTE_REMINDER,
  computeReminderTime,
  formatTime12h,
  readCommuteReminder,
  saveCommuteReminder,
  type CommuteReminderPrefs,
} from '../commute-reminders';
import { useSession } from '../session';

const QUICK_TIMES = [
  { label: '9:00 AM', hour: 9, minute: 0 },
  { label: '5:45 PM', hour: 17, minute: 45 },
  { label: '6:30 PM', hour: 18, minute: 30 },
  { label: '8:00 PM', hour: 20, minute: 0 },
] as const;

const LEADS: (5 | 10 | 15)[] = [5, 10, 15];

export function CommuteReminderScreen() {
  const router = useRouter();
  const { data } = useSession();
  const userId = data?.me.id;

  const [prefs, setPrefs] = useState<CommuteReminderPrefs>(DEFAULT_COMMUTE_REMINDER);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    if (userId === undefined) return;
    void readCommuteReminder(userId).then(stored => {
      if (active) setPrefs(stored);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  const savedRouteOptions = (data?.trips ?? [])
    .slice(0, 4)
    .map(t => `${t.origin_label} to ${t.destination_label}`);

  const adjustMinutes = (delta: number) => {
    setPrefs(current => {
      const total = ((current.hour * 60 + current.minute + delta) % 1440 + 1440) % 1440;
      return { ...current, hour: Math.floor(total / 60), minute: total % 60 };
    });
    setSavedNotice(null);
  };

  const reminderFire = computeReminderTime(prefs.hour, prefs.minute, prefs.leadMinutes);

  const handleSave = async () => {
    if (userId === undefined || busy) return;
    setBusy(true);
    try {
      const clean: CommuteReminderPrefs = {
        ...prefs,
        routeLabel: prefs.routeLabel.trim() || 'Office to Home',
      };
      await saveCommuteReminder(userId, clean);
      setPrefs(clean);
      setSavedNotice(
        clean.enabled
          ? `Reminder set for ${reminderFire.label} daily.`
          : 'Daily commute reminder turned off.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={styles.backBtn}
          >
            <Icon name="chevron-back" size={20} tint={color.ink} />
          </Pressable>
          <Text style={styles.headerTag}>COMMUTE REMINDER</Text>
          <View style={styles.backSpacer} />
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.titleBlock}>
            <Text style={styles.headline}>Daily nudge before you leave.</Text>
            <Quiet style={styles.lede}>
              Set your usual commute time and Halo will quietly remind you right before you head out.
            </Quiet>
          </View>

          <View style={styles.card}>
            <Pressable
              onPress={() => {
                setPrefs(p => ({ ...p, enabled: !p.enabled }));
                setSavedNotice(null);
              }}
              accessibilityRole="switch"
              accessibilityState={{ checked: prefs.enabled }}
              style={styles.switchRow}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Strong style={{ fontSize: 15.5 }}>Daily commute reminder</Strong>
                <Quiet style={{ fontSize: 12.5 }}>
                  {prefs.enabled
                    ? `Notifies you at ${reminderFire.label} every day`
                    : 'Off · No daily notification scheduled'}
                </Quiet>
              </View>
              <View style={[styles.track, prefs.enabled && styles.trackOn]}>
                <View style={[styles.thumb, prefs.enabled && styles.thumbOn]} />
              </View>
            </Pressable>
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>ROUTE</Text>
            <TextInput
              value={prefs.routeLabel}
              onChangeText={val => {
                setPrefs(p => ({ ...p, routeLabel: val }));
                setSavedNotice(null);
              }}
              placeholder="Office to Home"
              placeholderTextColor={color.muted}
              style={styles.input}
              maxLength={60}
            />
            {savedRouteOptions.length > 0 ? (
              <View style={styles.chipRow}>
                {savedRouteOptions.map(route => {
                  const active = prefs.routeLabel.trim() === route;
                  return (
                    <Pressable
                      key={route}
                      onPress={() => {
                        setPrefs(p => ({ ...p, routeLabel: route }));
                        setSavedNotice(null);
                      }}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {route}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>USUAL DEPARTURE TIME</Text>
            <View style={styles.stepperRow}>
              <Pressable
                onPress={() => adjustMinutes(-5)}
                accessibilityLabel="5 minutes earlier"
                style={styles.stepBtn}
              >
                <Text style={styles.stepGlyph}>−</Text>
              </Pressable>
              <Text style={styles.timeValue}>{formatTime12h(prefs.hour, prefs.minute)}</Text>
              <Pressable
                onPress={() => adjustMinutes(5)}
                accessibilityLabel="5 minutes later"
                style={styles.stepBtn}
              >
                <Text style={styles.stepGlyph}>+</Text>
              </Pressable>
            </View>
            <View style={styles.chipRow}>
              {QUICK_TIMES.map(item => {
                const active = prefs.hour === item.hour && prefs.minute === item.minute;
                return (
                  <Pressable
                    key={item.label}
                    onPress={() => {
                      setPrefs(p => ({ ...p, hour: item.hour, minute: item.minute }));
                      setSavedNotice(null);
                    }}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>REMIND ME</Text>
            <View style={styles.leadRow}>
              {LEADS.map(min => {
                const active = prefs.leadMinutes === min;
                return (
                  <Pressable
                    key={min}
                    onPress={() => {
                      setPrefs(p => ({ ...p, leadMinutes: min }));
                      setSavedNotice(null);
                    }}
                    style={[styles.leadBtn, active && styles.leadBtnActive]}
                  >
                    <Strong
                      style={
                        active
                          ? { fontSize: 13.5, color: color.violet }
                          : { fontSize: 13.5, color: color.ink }
                      }
                    >
                      {min} min before
                    </Strong>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.previewStrip}>
              <TravelGlyph name="rest" tint={color.violet} size={15} />
              <Text style={styles.previewText}>
                You’ll get a quiet nudge at <Strong style={{ fontSize: 13, color: color.violet }}>{reminderFire.label}</Strong> for {prefs.routeLabel.trim() || 'your commute'}.
              </Text>
            </View>
          </View>

          {savedNotice ? (
            <View style={styles.savedBanner}>
              <TravelGlyph name="check" tint="#16745D" size={14} />
              <Text style={styles.savedText}>{savedNotice}</Text>
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          <TravelPrimaryButton
            label={busy ? 'Saving…' : 'Save reminder'}
            palette={{
              id: 'violet',
              name: 'Halo Violet',
              accent: color.violet,
              mist: '#EEE6FA',
              mistInk: '#532C73',
              dashBorder: '#CDBCE3',
              softBg: '#FCF9FF',
              heroBg: '#ECE4F7',
              heroBorder: '#DBCEEB',
              bannerBg: '#F6F1FA',
              bannerBorder: '#E9DFF1',
              orbitOuter: '#F0EAFA',
              orbitRing: '#B7A0EA',
              orbitInner: '#E3D8F6',
              mapBg: '#F0EDF5',
              mapBlock: '#DCD3EF',
              mapRiver: '#DBD2ED',
              mapCasing: '#C6B4E5',
            }}
            onPress={() => void handleSave()}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 6,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backSpacer: { width: 40 },
  headerTag: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 11,
    letterSpacing: 1.2,
    color: color.muted,
  },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 24,
    gap: 13,
  },
  titleBlock: { gap: 4 },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: 31,
    lineHeight: 35,
    letterSpacing: -0.9,
    color: color.ink,
  },
  lede: { fontSize: 14, lineHeight: 20 },
  card: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 19,
    padding: 15,
    gap: 11,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  track: {
    width: 44,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#DFD7E2',
    padding: 3,
    justifyContent: 'center',
  },
  trackOn: { backgroundColor: color.violet },
  thumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  thumbOn: { alignSelf: 'flex-end' },
  label: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 10.5,
    letterSpacing: 1,
    color: color.muted,
  },
  input: {
    minHeight: 46,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
    paddingHorizontal: 13,
    fontFamily: 'DMSans_700Bold',
    fontSize: 15,
    color: color.ink,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  stepBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepGlyph: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 22,
    lineHeight: 24,
    color: color.ink,
  },
  timeValue: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.6,
    color: color.ink,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
  },
  chipActive: { backgroundColor: '#EEE6FA', borderColor: color.violet },
  chipText: { fontFamily: 'DMSans_700Bold', fontSize: 12, color: color.muted },
  chipTextActive: { color: color.violet },
  leadRow: { flexDirection: 'row', gap: 8 },
  leadBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  leadBtnActive: { backgroundColor: '#EEE6FA', borderColor: color.violet },
  previewStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F6F1FA',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  previewText: {
    flex: 1,
    fontFamily: 'DMSans_400Regular',
    fontSize: 13,
    lineHeight: 18,
    color: color.ink,
  },
  savedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#E4F2ED',
    borderRadius: 13,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  savedText: { fontFamily: 'DMSans_700Bold', fontSize: 13, color: '#16745D' },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 14,
    borderTopWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
  },
});
