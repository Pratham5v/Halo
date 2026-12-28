import { useRouter } from 'expo-router';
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
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSampleData } from '../api';
import { TravelGlyph } from '../components/TravelChrome';
import { Icon, Quiet, Strong, color } from '../components/ui';
import {
  DEFAULT_COMMUTE_REMINDER,
  computeReminderTime,
  formatTime12h,
  readCommuteReminder,
  saveCommuteReminder,
  sendTestCommuteReminder,
  type CommuteReminderPrefs,
} from '../commute-reminders';
import { useSession } from '../session';

import { s, sf } from '../layout';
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
  const [simNotice, setSimNotice] = useState<string | null>(null);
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
  const routeName = prefs.routeLabel.trim() || 'Office to Home';

  const handleSave = async () => {
    if (userId === undefined || busy) return;
    setBusy(true);
    try {
      const clean: CommuteReminderPrefs = {
        ...prefs,
        routeLabel: routeName,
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
        behavior="padding"
      >
        <View style={styles.header}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={styles.backBtn}
          >
            <Icon name="chevron-back" size={20} tint={color.ink} />
          </Pressable>
          <Text maxFontSizeMultiplier={1.12} style={styles.headerTag}>COMMUTE REMINDER</Text>
          <View style={styles.backSpacer} />
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.titleBlock}>
            <Text maxFontSizeMultiplier={1.1} style={styles.headline}>Daily nudge{'\n'}before you leave.</Text>
            <Quiet style={styles.lede}>
              A quiet heads-up right before your usual commute — never sent to your circle.
            </Quiet>
          </View>

          {/* Hero Preview + Integrated Switch */}
          <View style={[styles.heroCard, !prefs.enabled && styles.heroCardOff]}>
            <View style={styles.heroGlow} />
            <View style={styles.heroTopRow}>
              <View style={styles.heroBadge}>
                <Icon
                  name="time-outline"
                  size={13}
                  tint={prefs.enabled ? color.violet : color.muted}
                />
                <Text maxFontSizeMultiplier={1.12} style={[styles.heroBadgeText, !prefs.enabled && { color: color.muted }]}>
                  {prefs.enabled ? 'ACTIVE DAILY' : 'PAUSED'}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  setPrefs(p => ({ ...p, enabled: !p.enabled }));
                  setSavedNotice(null);
                }}
                accessibilityRole="switch"
                accessibilityState={{ checked: prefs.enabled }}
                hitSlop={10}
                style={[styles.track, prefs.enabled && styles.trackOn]}
              >
                <View style={[styles.thumb, prefs.enabled && styles.thumbOn]} />
              </Pressable>
            </View>

            <View style={styles.heroCenter}>
              <Text maxFontSizeMultiplier={1.2} style={[styles.heroCaption, !prefs.enabled && { color: color.muted }]}>
                {prefs.enabled ? 'Notifies you at' : 'Would notify you at'}
              </Text>
              <Text maxFontSizeMultiplier={1.12} style={[styles.heroTime, !prefs.enabled && { color: color.muted }]}>
                {reminderFire.label}
              </Text>
              <Text maxFontSizeMultiplier={1.2} style={styles.heroRoute} numberOfLines={1}>
                {routeName} · {prefs.leadMinutes} min before leaving
              </Text>
            </View>
          </View>

          {/* Single Refined Grouped Settings Card */}
          <View style={styles.groupCard}>
            {/* Route */}
            <View style={styles.groupSection}>
              <Text maxFontSizeMultiplier={1.12} style={styles.sectionLabel}>ROUTE</Text>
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
                        style={({ pressed }) => [
                          styles.chip,
                          active && styles.chipActive,
                          pressed && { opacity: 0.72 },
                        ]}
                      >
                        <Text maxFontSizeMultiplier={1.12} style={[styles.chipText, active && styles.chipTextActive]}>
                          {route}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>

            <View style={styles.hairline} />

            {/* Departure Time */}
            <View style={styles.groupSection}>
              <Text maxFontSizeMultiplier={1.12} style={styles.sectionLabel}>USUAL DEPARTURE</Text>
              <View style={styles.stepperBox}>
                <Pressable
                  onPress={() => adjustMinutes(-5)}
                  accessibilityLabel="5 minutes earlier"
                  style={({ pressed }) => [styles.stepBtn, pressed && { opacity: 0.7 }]}
                >
                  <Text maxFontSizeMultiplier={1.2} style={styles.stepGlyph}>−</Text>
                </Pressable>
                <View style={styles.timeCenter}>
                  <Text maxFontSizeMultiplier={1.12} style={styles.timeValue}>{formatTime12h(prefs.hour, prefs.minute)}</Text>
                  <Quiet style={{ fontSize: 11.5 }}>Tap − or + in 5 min steps</Quiet>
                </View>
                <Pressable
                  onPress={() => adjustMinutes(5)}
                  accessibilityLabel="5 minutes later"
                  style={({ pressed }) => [styles.stepBtn, pressed && { opacity: 0.7 }]}
                >
                  <Text maxFontSizeMultiplier={1.2} style={styles.stepGlyph}>+</Text>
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
                      style={({ pressed }) => [
                        styles.chip,
                        active && styles.chipActive,
                        pressed && { opacity: 0.72 },
                      ]}
                    >
                      <Text maxFontSizeMultiplier={1.12} style={[styles.chipText, active && styles.chipTextActive]}>
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.hairline} />

            {/* Lead Time Segmented Control */}
            <View style={styles.groupSection}>
              <Text maxFontSizeMultiplier={1.12} style={styles.sectionLabel}>HEADS-UP BEFORE</Text>
              <View style={styles.segmented}>
                {LEADS.map(min => {
                  const active = prefs.leadMinutes === min;
                  return (
                    <Pressable
                      key={min}
                      onPress={() => {
                        setPrefs(p => ({ ...p, leadMinutes: min }));
                        setSavedNotice(null);
                      }}
                      style={[styles.segBtn, active && styles.segBtnActive]}
                    >
                      <Text maxFontSizeMultiplier={1.2} style={[styles.segText, active && styles.segTextActive]}>
                        {min} min
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>

          {savedNotice ? (
            <View style={styles.savedBanner}>
              <TravelGlyph name="check" tint="#16745D" size={14} />
              <Text maxFontSizeMultiplier={1.2} style={styles.savedText}>{savedNotice}</Text>
            </View>
          ) : null}

          {useSampleData ? (
            <View style={styles.groupCard}>
              <View style={styles.groupSection}>
                <Text maxFontSizeMultiplier={1.12} style={styles.sectionLabel}>LOCK-SCREEN PREVIEW · DEV ONLY</Text>
                <View style={styles.notifPreview}>
                  <View style={styles.notifHeader}>
                    <Text maxFontSizeMultiplier={1.2} style={styles.notifApp}>halo. · now</Text>
                  </View>
                  <Strong style={{ fontSize: 14 }}>Time to start {routeName}</Strong>
                  <Quiet style={{ fontSize: 12.5 }}>
                    You usually leave at {formatTime12h(prefs.hour, prefs.minute)}.
                  </Quiet>
                  <View style={styles.notifActions}>
                    <View style={styles.notifActionPill}>
                      <Text maxFontSizeMultiplier={1.2} style={styles.notifActionPrimary}>
                        Start {routeName.length > 14 ? 'trip' : routeName}
                      </Text>
                    </View>
                    <View style={styles.notifActionPill}>
                      <Text maxFontSizeMultiplier={1.2} style={styles.notifActionText}>Snooze 15m</Text>
                    </View>
                    <View style={styles.notifActionPill}>
                      <Text maxFontSizeMultiplier={1.2} style={styles.notifActionText}>Skip today</Text>
                    </View>
                  </View>
                </View>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setSimNotice('Sending test notification in 3 seconds… Lock your screen to try it.');
                    void sendTestCommuteReminder(prefs).then(ok => {
                      if (!ok) {
                        setSimNotice('Allow notification permissions (or test on an Android dev build).');
                      }
                    });
                  }}
                  style={({ pressed }) => [styles.simBtn, pressed && { opacity: 0.78 }]}
                >
                  <Icon name="time-outline" size={15} tint={color.violet} />
                  <Strong style={{ fontSize: 13.5, color: color.violet }}>
                    Simulate notification (3s)
                  </Strong>
                </Pressable>
                {simNotice ? <Quiet style={{ fontSize: 12, textAlign: 'center' }}>{simNotice}</Quiet> : null}
              </View>
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void handleSave()}
            style={({ pressed }) => [styles.saveBtn, (pressed || busy) && { opacity: 0.78 }]}
          >
            <Strong style={{ fontSize: 16, color: color.white }}>
              {busy ? 'Saving…' : 'Save reminder'}
            </Strong>
          </Pressable>
          <Quiet style={{ fontSize: 11.5, textAlign: 'center' }}>
            Local notification only · Change or pause anytime
          </Quiet>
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
    paddingHorizontal: s(20),
    paddingTop: s(10),
    paddingBottom: s(6),
  },
  backBtn: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backSpacer: { width: s(38) },
  headerTag: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.3,
    color: color.muted,
  },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: s(20),
    paddingTop: s(8),
    paddingBottom: s(24),
    gap: s(16),
  },
  titleBlock: { gap: s(5) },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(33),
    lineHeight: sf(37),
    letterSpacing: -0.9,
    color: color.ink,
  },
  lede: { fontSize: sf(14), lineHeight: sf(20) },

  heroCard: {
    backgroundColor: '#F3ECFB',
    borderWidth: 1,
    borderColor: '#DFD2F2',
    borderRadius: s(24),
    padding: s(18),
    gap: s(14),
    overflow: 'hidden',
  },
  heroCardOff: {
    backgroundColor: '#F4F1F6',
    borderColor: '#E4DCE8',
  },
  heroGlow: {
    position: 'absolute',
    top: -36,
    right: -28,
    width: s(140),
    height: s(140),
    borderRadius: s(70),
    backgroundColor: 'rgba(71, 32, 234, 0.09)',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    paddingHorizontal: s(10),
    paddingVertical: s(5),
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.72)',
  },
  heroBadgeText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    letterSpacing: 1,
    color: color.violet,
  },
  heroCenter: {
    alignItems: 'center',
    paddingVertical: s(4),
    gap: 2,
  },
  heroCaption: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(13),
    color: color.lilacText,
  },
  heroTime: {
    fontFamily: 'PlayfairDisplay_800ExtraBold',
    fontSize: sf(42),
    lineHeight: sf(48),
    letterSpacing: -1,
    color: color.ink,
  },
  heroRoute: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(13),
    color: color.muted,
    marginTop: 2,
  },
  track: {
    width: s(46),
    height: s(27),
    borderRadius: s(14),
    backgroundColor: '#D6CDD9',
    padding: s(3),
    justifyContent: 'center',
  },
  trackOn: { backgroundColor: color.violet },
  thumb: {
    width: s(21),
    height: s(21),
    borderRadius: s(10.5),
    backgroundColor: '#FFFFFF',
  },
  thumbOn: { alignSelf: 'flex-end' },

  groupCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(22),
    paddingHorizontal: s(16),
    paddingVertical: s(6),
  },
  groupSection: {
    paddingVertical: s(15),
    gap: s(11),
  },
  hairline: {
    height: 1,
    backgroundColor: '#EFE7F2',
  },
  sectionLabel: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    letterSpacing: 1.1,
    color: color.muted,
  },
  input: {
    minHeight: s(46),
    borderRadius: s(13),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
    paddingHorizontal: s(14),
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(15),
    color: color.ink,
  },
  stepperBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: color.paper,
    borderWidth: 1,
    borderColor: '#EDE4F2',
    borderRadius: s(16),
    paddingHorizontal: s(12),
    paddingVertical: s(10),
  },
  timeCenter: {
    alignItems: 'center',
    gap: 1,
  },
  stepBtn: {
    width: s(42),
    height: s(42),
    borderRadius: s(21),
    borderWidth: 1,
    borderColor: '#DFD4E8',
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepGlyph: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(22),
    lineHeight: sf(24),
    color: color.ink,
  },
  timeValue: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(28),
    lineHeight: sf(33),
    letterSpacing: -0.5,
    color: color.ink,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: s(7) },
  chip: {
    paddingHorizontal: s(12),
    paddingVertical: s(7),
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
  },
  chipActive: { backgroundColor: '#EEE6FA', borderColor: '#B89FF2' },
  chipText: { fontFamily: 'DMSans_700Bold', fontSize: sf(12), color: color.muted },
  chipTextActive: { color: color.violet },

  segmented: {
    flexDirection: 'row',
    backgroundColor: '#F3EDF6',
    borderRadius: s(13),
    padding: s(4),
    gap: s(4),
  },
  segBtn: {
    flex: 1,
    minHeight: s(38),
    borderRadius: s(10),
    alignItems: 'center',
    justifyContent: 'center',
  },
  segBtnActive: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E1D5EF',
  },
  segText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(13),
    color: color.muted,
  },
  segTextActive: {
    color: color.violet,
  },

  savedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    backgroundColor: '#E4F2ED',
    borderRadius: s(14),
    paddingHorizontal: s(14),
    paddingVertical: s(11),
  },
  savedText: { fontFamily: 'DMSans_700Bold', fontSize: sf(13), color: '#16745D' },
  notifPreview: {
    backgroundColor: color.paper,
    borderWidth: 1,
    borderColor: '#E5DAEE',
    borderRadius: s(16),
    padding: s(13),
    gap: s(4),
  },
  notifHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 1 },
  notifApp: { fontFamily: 'DMSans_700Bold', fontSize: sf(11), color: color.muted },
  notifActions: { flexDirection: 'row', flexWrap: 'wrap', gap: s(6), marginTop: s(8) },
  notifActionPill: {
    paddingHorizontal: s(10),
    paddingVertical: s(6),
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2D7EB',
  },
  notifActionPrimary: { fontFamily: 'DMSans_700Bold', fontSize: sf(11.5), color: color.violet },
  notifActionText: { fontFamily: 'DMSans_700Bold', fontSize: sf(11.5), color: color.muted },
  simBtn: {
    minHeight: s(44),
    borderRadius: s(13),
    borderWidth: 1,
    borderColor: '#CFC0EE',
    backgroundColor: '#F3ECFB',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(7),
  },

  footer: {
    paddingHorizontal: s(20),
    paddingTop: s(10),
    paddingBottom: s(14),
    gap: s(8),
    borderTopWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
  },
  saveBtn: {
    minHeight: s(52),
    borderRadius: s(16),
    backgroundColor: color.violet,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
