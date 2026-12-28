import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TravelGlyph, TravelPrimaryButton } from './TravelChrome';
import { Icon, Quiet, Strong, color } from './ui';
import {
  convertHomeHourToDestinationLabel,
  formatClockLabel,
  formatCompactHour,
} from '../country-packs';
import { useTravelMode } from '../travel-mode';

import { s, sf } from '../layout';
function wrapHour(value: number) {
  return ((value % 24) + 24) % 24;
}

export function TravelTimesSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const {
    palette,
    tripScope,
    destinationPlace,
    homeTimezone,
    destinationTimezone,
    callWindowStartHour,
    callWindowEndHour,
    dailyCheckinEnabled,
    dailyCheckinHour,
    lastImOkDate,
    setCallWindow,
    setDailyCheckin,
    postTripUpdate,
  } = useTravelMode();

  const [startHour, setStartHour] = useState(callWindowStartHour);
  const [endHour, setEndHour] = useState(callWindowEndHour);
  const [reminderOn, setReminderOn] = useState(dailyCheckinEnabled);
  const [reminderHour, setReminderHour] = useState(dailyCheckinHour);
  const [sentNow, setSentNow] = useState(false);

  const isAbroad = tripScope === 'abroad';
  const localStart = convertHomeHourToDestinationLabel(
    startHour,
    homeTimezone,
    destinationTimezone,
  );
  const localEnd = convertHomeHourToDestinationLabel(
    endHour,
    homeTimezone,
    destinationTimezone,
  );
  const todayKey = new Date().toISOString().slice(0, 10);
  const alreadySentToday = sentNow || lastImOkDate === todayKey;

  const handleSave = async () => {
    await setCallWindow(startHour, endHour);
    await setDailyCheckin(reminderOn, reminderHour);
    onClose();
  };

  const handleSendNow = async () => {
    setSentNow(true);
    await postTripUpdate('im_ok');
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>
              {isAbroad ? 'CALLING & CHECK-IN' : 'DAILY CHECK-IN'}
            </Text>
            <Text maxFontSizeMultiplier={1.1} style={styles.headline}>
              {isAbroad ? 'Stay in touch.' : 'Daily “I’m OK”.'}
            </Text>
          </View>
          <Pressable
            onPress={onClose}
            accessibilityLabel="Close"
            style={styles.closeBtn}
          >
            <Icon name="close-circle-outline" tint={color.ink} size={20} />
          </Pressable>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          {isAbroad ? (
            <View style={styles.card}>
              <Strong style={styles.cardTitle}>Calling window at home</Strong>
              <Quiet style={styles.cardSub}>
                Halo marks “Good time to call” when home is between these hours.
              </Quiet>

              <View style={styles.stepperGrid}>
                <View style={styles.stepperBox}>
                  <Text maxFontSizeMultiplier={1.12} style={styles.stepLabel}>FROM (HOME)</Text>
                  <View style={styles.stepperRow}>
                    <Pressable
                      onPress={() => setStartHour(h => wrapHour(h - 1))}
                      accessibilityLabel="Earlier start hour"
                      style={styles.stepBtn}
                    >
                      <Text maxFontSizeMultiplier={1.2} style={styles.stepGlyph}>−</Text>
                    </Pressable>
                    <Strong style={styles.stepValue}>{formatCompactHour(startHour)}</Strong>
                    <Pressable
                      onPress={() => setStartHour(h => wrapHour(h + 1))}
                      accessibilityLabel="Later start hour"
                      style={styles.stepBtn}
                    >
                      <Text maxFontSizeMultiplier={1.2} style={styles.stepGlyph}>+</Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.stepperBox}>
                  <Text maxFontSizeMultiplier={1.12} style={styles.stepLabel}>UNTIL (HOME)</Text>
                  <View style={styles.stepperRow}>
                    <Pressable
                      onPress={() => setEndHour(h => wrapHour(h - 1))}
                      accessibilityLabel="Earlier end hour"
                      style={styles.stepBtn}
                    >
                      <Text maxFontSizeMultiplier={1.2} style={styles.stepGlyph}>−</Text>
                    </Pressable>
                    <Strong style={styles.stepValue}>{formatCompactHour(endHour)}</Strong>
                    <Pressable
                      onPress={() => setEndHour(h => wrapHour(h + 1))}
                      accessibilityLabel="Later end hour"
                      style={styles.stepBtn}
                    >
                      <Text maxFontSizeMultiplier={1.2} style={styles.stepGlyph}>+</Text>
                    </Pressable>
                  </View>
                </View>
              </View>

              <View style={[styles.conversionStrip, { backgroundColor: palette.mist }]}>
                <TravelGlyph name="rest" tint={palette.mistInk} size={15} />
                <Text maxFontSizeMultiplier={1.2} style={[styles.conversionText, { color: palette.mistInk }]}>
                  In {destinationPlace.name}, that’s{' '}
                  <Strong style={{ fontSize: 13, color: palette.mistInk }}>
                    {localStart} – {localEnd}
                  </Strong>
                </Text>
              </View>
            </View>
          ) : null}

          <View style={styles.card}>
            <Pressable
              onPress={() => setReminderOn(prev => !prev)}
              accessibilityRole="switch"
              accessibilityState={{ checked: reminderOn }}
              style={styles.switchRow}
            >
              <View style={styles.switchCopy}>
                <Strong style={styles.cardTitle}>Daily “I’m OK” reminder</Strong>
                <Quiet style={styles.cardSub}>
                  One quiet local notification each day so loved ones don’t worry.
                </Quiet>
              </View>
              <View
                style={[
                  styles.switchTrack,
                  reminderOn && { backgroundColor: palette.accent },
                ]}
              >
                <View style={[styles.switchThumb, reminderOn && styles.switchThumbOn]} />
              </View>
            </Pressable>

            {reminderOn ? (
              <View style={styles.timePickerBox}>
                <Text maxFontSizeMultiplier={1.12} style={styles.stepLabel}>REMIND ME AT ({destinationPlace.name.toUpperCase()})</Text>
                <View style={styles.stepperRowWide}>
                  <Pressable
                    onPress={() => setReminderHour(h => Math.max(7, h - 1))}
                    accessibilityLabel="Earlier reminder time"
                    style={styles.stepBtn}
                  >
                    <Text maxFontSizeMultiplier={1.2} style={styles.stepGlyph}>−</Text>
                  </Pressable>
                  <Strong style={styles.reminderValue}>
                    {formatClockLabel(reminderHour, 0)}
                  </Strong>
                  <Pressable
                    onPress={() => setReminderHour(h => Math.min(23, h + 1))}
                    accessibilityLabel="Later reminder time"
                    style={styles.stepBtn}
                  >
                    <Text maxFontSizeMultiplier={1.2} style={styles.stepGlyph}>+</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>

          <Pressable
            onPress={() => void handleSendNow()}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.sendNowCard,
              alreadySentToday && { backgroundColor: '#E4F2ED', borderColor: '#B8DEC9' },
              pressed && { opacity: 0.78 },
            ]}
          >
            <View
              style={[
                styles.sendIcon,
                { backgroundColor: alreadySentToday ? '#FFFFFF' : palette.mist },
              ]}
            >
              <TravelGlyph
                name="check"
                tint={alreadySentToday ? '#16745D' : palette.mistInk}
                size={15}
              />
            </View>
            <View style={styles.switchCopy}>
              <Strong
                style={
                  alreadySentToday
                    ? { fontSize: 14.5, color: '#16745D' }
                    : { fontSize: 14.5 }
                }
              >
                {alreadySentToday ? '“I’m OK” sent today' : 'Send “I’m OK” now'}
              </Strong>
              <Quiet style={{ fontSize: 12.5 }}>
                {alreadySentToday
                  ? 'Tap to send another quick note to your trip circle'
                  : 'Posts a short calm update in Inbox'}
              </Quiet>
            </View>
          </Pressable>
        </ScrollView>

        <View style={styles.footer}>
          <TravelPrimaryButton
            label="Save preferences"
            palette={palette}
            onPress={() => void handleSave()}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: s(22),
    paddingTop: s(14),
    paddingBottom: s(8),
    gap: s(12),
  },
  headerCopy: { flex: 1, gap: s(4) },
  eyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.2,
    color: color.muted,
  },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(32),
    lineHeight: sf(36),
    letterSpacing: -0.9,
    color: color.ink,
  },
  closeBtn: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(24),
    gap: s(14),
  },
  card: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(20),
    padding: s(16),
    gap: s(13),
  },
  cardTitle: { fontSize: sf(15.5) },
  cardSub: { fontSize: sf(13), lineHeight: sf(18) },
  stepperGrid: { flexDirection: 'row', gap: s(10) },
  stepperBox: {
    flex: 1,
    backgroundColor: color.paper,
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(14),
    padding: s(10),
    gap: s(8),
    alignItems: 'center',
  },
  stepLabel: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10),
    letterSpacing: 0.7,
    color: color.muted,
  },
  stepperRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(6),
  },
  stepperRowWide: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(12),
  },
  stepBtn: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepGlyph: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(18),
    lineHeight: sf(20),
    color: color.ink,
  },
  stepValue: { fontSize: sf(14.5) },
  reminderValue: { fontSize: sf(20), letterSpacing: -0.3 },
  conversionStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    paddingHorizontal: s(12),
    paddingVertical: s(10),
    borderRadius: s(12),
  },
  conversionText: {
    flex: 1,
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(13),
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
  },
  switchCopy: { flex: 1, gap: 2 },
  switchTrack: {
    width: s(44),
    height: s(26),
    borderRadius: s(13),
    backgroundColor: '#DFD7E2',
    padding: s(3),
    justifyContent: 'center',
  },
  switchThumb: {
    width: s(20),
    height: s(20),
    borderRadius: s(10),
    backgroundColor: '#FFFFFF',
  },
  switchThumbOn: { alignSelf: 'flex-end' },
  timePickerBox: {
    backgroundColor: color.paper,
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(14),
    padding: s(12),
    gap: s(8),
  },
  sendNowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(18),
    padding: s(14),
  },
  sendIcon: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(14),
    borderTopWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
  },
});
