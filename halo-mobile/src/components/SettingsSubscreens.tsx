import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Circle } from '../api';
import { MiniTripMap, TravelGlyph } from '../components/TravelChrome';
import { modes, type TravelMode } from '../saved-journeys';
import { useAction, useSession } from '../session';
import { saveDuressPin, saveSOSPin } from '../sos-pin';
import { TRAVEL_PALETTES, useTravelMode } from '../travel-mode';
import {
  DEFAULT_SOS_QUICK_MESSAGES,
  saveJourneyPrefs,
  saveQuickMessages,
  type JourneyPrefs,
  type TravelColorTheme,
} from '../user-preferences';
import { Button, color, Copy, Field, Icon, Notice, Page, Quiet, Section, Strong, Title } from './ui';

import { s, sf } from '../layout';
export function PinSettings({
  userId,
  pin,
  duressPin,
  onSaved,
  onBack,
}: {
  userId: number;
  pin: string | null;
  duressPin?: string | null;
  onSaved: (nextPin: string | null) => void;
  onBack: () => void;
}) {
  const action = useAction();
  const [requirePin, setRequirePin] = useState(Boolean(pin));
  const [currentPin, setCurrentPin] = useState('');
  const [nextPin, setNextPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  const handleToggle = () => {
    if (action.busy) return;
    action.clear();
    setRequirePin(prev => !prev);
  };

  return (
    <Page onBack={action.busy ? undefined : onBack}>
      <Title compact>SOS cancellation PIN</Title>
      <Copy>By default, you can cancel an SOS with a simple confirmation. Turn this on if you want a 4-digit PIN required.</Copy>
      <Notice text={action.error} />

      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: requirePin }}
        onPress={handleToggle}
        style={styles.switchRow}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Strong>Require PIN to cancel SOS</Strong>
          <Quiet style={{ fontSize: 12.5 }}>
            {requirePin ? 'On · 4-digit PIN needed to cancel' : 'Off · Cancel with one confirmation'}
          </Quiet>
        </View>
        <View style={[styles.switchTrack, requirePin && styles.switchTrackOn]}>
          <View style={styles.switchThumb} />
        </View>
      </Pressable>

      {requirePin ? (
        <>
          {pin ? (
            <Field label="Current PIN" value={currentPin} onChangeText={setCurrentPin} keyboardType="number-pad" maxLength={4} secureTextEntry />
          ) : null}
          <Field label={pin ? 'New PIN' : 'Choose a 4-digit PIN'} value={nextPin} onChangeText={setNextPin} keyboardType="number-pad" maxLength={4} secureTextEntry />
          <Field label="Confirm PIN" value={confirmPin} onChangeText={setConfirmPin} keyboardType="number-pad" maxLength={4} secureTextEntry />
          <Button
            label="Save PIN"
            icon="checkmark"
            busy={action.busy}
            disabled={!/^\d{4}$/.test(nextPin) || nextPin !== confirmPin}
            onPress={() => void action.run(async () => {
              if (pin && currentPin !== pin) throw new Error('The current PIN is incorrect.');
              if (duressPin && nextPin === duressPin) {
                throw new Error('Your SOS PIN must be different from your Duress PIN.');
              }
              await saveSOSPin(userId, nextPin);
              onSaved(nextPin);
              onBack();
            })}
          />
        </>
      ) : pin ? (
        <>
          <Field label="Enter current PIN to turn off" value={currentPin} onChangeText={setCurrentPin} keyboardType="number-pad" maxLength={4} secureTextEntry />
          <Button
            label="Turn off PIN requirement"
            variant="secondary"
            busy={action.busy}
            disabled={!/^\d{4}$/.test(currentPin)}
            onPress={() => void action.run(async () => {
              if (currentPin !== pin) throw new Error('The current PIN is incorrect.');
              await saveSOSPin(userId, null);
              onSaved(null);
              onBack();
            })}
          />
        </>
      ) : (
        <Quiet>No PIN is required right now. Anyone using your phone can cancel an SOS with a confirmation.</Quiet>
      )}
    </Page>
  );
}

export function DuressPinSettings({
  userId,
  pin,
  duressPin,
  onSaved,
  onBack,
}: {
  userId: number;
  pin: string | null;
  duressPin: string | null;
  onSaved: (nextPin: string | null) => void;
  onBack: () => void;
}) {
  const action = useAction();
  const [nextPin, setNextPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  return (
    <Page onBack={action.busy ? undefined : onBack}>
      <Title compact>{duressPin ? 'Duress PIN' : 'Set Duress PIN'}</Title>
      <Copy>
        An optional second 4-digit PIN. Entering it on the SOS screen looks like a normal cancel on this phone, while silently keeping your alert and location active for your circle.
      </Copy>
      <View style={styles.noticeCard}>
        <Strong style={{ fontSize: 13.5, color: color.lilacText }}>
          {duressPin ? 'Duress PIN is enabled' : 'How it protects you'}
        </Strong>
        <Quiet>
          {pin
            ? 'Choose four digits that are different from your regular SOS cancel PIN. Nothing on the SOS keypad will reveal this PIN.'
            : 'Set your regular SOS PIN first so your Duress PIN can work alongside it.'}
        </Quiet>
      </View>
      <Notice text={action.error} />
      <Field label="Duress PIN" value={nextPin} onChangeText={setNextPin} keyboardType="number-pad" maxLength={4} secureTextEntry />
      <Field label="Confirm Duress PIN" value={confirmPin} onChangeText={setConfirmPin} keyboardType="number-pad" maxLength={4} secureTextEntry />
      <Button
        label={duressPin ? 'Update Duress PIN' : 'Save Duress PIN'}
        icon="checkmark"
        busy={action.busy}
        disabled={!pin || !/^\d{4}$/.test(nextPin) || nextPin !== confirmPin}
        onPress={() => void action.run(async () => {
          if (!pin) throw new Error('Set your regular SOS PIN first.');
          if (nextPin === pin) throw new Error('Duress PIN must be different from your SOS PIN.');
          await saveDuressPin(userId, nextPin);
          onSaved(nextPin);
          onBack();
        })}
      />
      {duressPin ? (
        <Button
          label="Turn off Duress PIN"
          variant="secondary"
          disabled={action.busy}
          onPress={() => void action.run(async () => {
            await saveDuressPin(userId, null);
            onSaved(null);
            onBack();
          })}
        />
      ) : null}
    </Page>
  );
}

export function QuickMessagesSettings({
  userId,
  initial,
  onSaved,
  onBack,
}: {
  userId: number;
  initial: string[];
  onSaved: (next: string[]) => void;
  onBack: () => void;
}) {
  const action = useAction();
  const [items, setItems] = useState<string[]>(initial);
  const [draft, setDraft] = useState('');

  const persist = (next: string[]) => {
    void action.run(async () => {
      await saveQuickMessages(userId, next);
      setItems(next);
      onSaved(next);
    });
  };

  const add = () => {
    const trimmed = draft.trim();
    if (!trimmed || items.includes(trimmed)) return;
    setDraft('');
    persist([...items, trimmed]);
  };

  return (
    <Page onBack={action.busy ? undefined : onBack}>
      <Title compact>Quick messages</Title>
      <Copy>One-tap messages shown above your chat while an SOS is active.</Copy>
      <Notice text={action.error} />
      <Section title={`Your messages (${items.length}/8)`} panel>
        {items.length ? items.map((msg, index) => (
          <View key={msg} style={[styles.msgRow, index === items.length - 1 && styles.lastRow]}>
            <Strong style={styles.msgText}>{msg}</Strong>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${msg}`}
              disabled={action.busy}
              onPress={() => persist(items.filter(item => item !== msg))}
              style={({ pressed }) => [styles.removeBtn, pressed && styles.pressed]}
            >
              <Icon name="close-circle-outline" size={20} tint={color.muted} />
            </Pressable>
          </View>
        )) : <Quiet style={{ paddingVertical: 14 }}>No quick messages yet. Add one below or reset defaults.</Quiet>}
      </Section>

      {items.length < 8 ? (
        <View style={{ gap: 10 }}>
          <Field
            label="Add a quick message"
            placeholder="e.g. Calling you in 2 mins"
            maxLength={120}
            value={draft}
            onChangeText={setDraft}
          />
          <Button
            label="Add message"
            icon="add"
            busy={action.busy}
            disabled={!draft.trim() || items.includes(draft.trim())}
            onPress={add}
          />
        </View>
      ) : null}

      <Button
        label="Reset to defaults"
        variant="link"
        disabled={action.busy}
        onPress={() => persist(DEFAULT_SOS_QUICK_MESSAGES)}
      />
    </Page>
  );
}

export function PhoneVisibilitySettings({
  circles,
  userId,
  hasPhone,
  onBack,
}: {
  circles: Circle[];
  userId: number;
  hasPhone: boolean;
  onBack: () => void;
}) {
  const { api, refresh } = useSession();
  const action = useAction();

  return (
    <Page onBack={action.busy ? undefined : onBack}>
      <Title compact>Phone visibility</Title>
      <Copy>Choose which Circles can see your phone number so members can call you if a check-in is missed.</Copy>
      <Notice text={action.error} />
      {!hasPhone ? (
        <View style={styles.noticeCard}>
          <Strong style={{ color: color.lilacText }}>No phone number saved</Strong>
          <Quiet>Add your phone number in You → Edit profile before enabling sharing.</Quiet>
        </View>
      ) : null}
      {circles.length ? (
        <Section title="Your Circles" panel>
          {circles.map((circle, index) => {
            const me = circle.members.find(m => m.user_id === userId);
            const shared = Boolean(me?.share_phone);
            return (
              <Pressable
                key={circle.id}
                accessibilityRole="switch"
                accessibilityLabel={`Share phone number with ${circle.name}`}
                accessibilityState={{ checked: shared, disabled: !hasPhone && !shared }}
                disabled={action.busy || (!hasPhone && !shared)}
                onPress={() => {
                  if (!api) return;
                  void action.run(async () => {
                    await api.sharePhone(circle.id, !shared);
                    await refresh();
                  });
                }}
                style={({ pressed }) => [
                  styles.switchRow,
                  index === circles.length - 1 && styles.lastRow,
                  pressed && styles.pressed,
                ]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Strong>{circle.name}</Strong>
                  <Quiet>{circle.members.length} {circle.members.length === 1 ? 'member' : 'members'}</Quiet>
                </View>
                <View style={[styles.switchTrack, shared && styles.switchTrackOn]}>
                  <View style={styles.switchThumb} />
                </View>
              </Pressable>
            );
          })}
        </Section>
      ) : <Quiet>Join or create a Circle first to manage phone visibility.</Quiet>}
    </Page>
  );
}

export function JourneyDefaultsSettings({
  userId,
  initial,
  onSaved,
  onBack,
}: {
  userId: number;
  initial: JourneyPrefs;
  onSaved: (next: JourneyPrefs) => void;
  onBack: () => void;
}) {
  const action = useAction();
  const [prefs, setPrefs] = useState<JourneyPrefs>(initial);

  const update = (next: JourneyPrefs) => {
    setPrefs(next);
    void action.run(async () => {
      await saveJourneyPrefs(userId, next);
      onSaved(next);
    });
  };

  return (
    <Page onBack={onBack}>
      <Title compact>Travel defaults</Title>
      <Copy>Pre-selected when you plan a new journey.</Copy>
      <Notice text={action.error} />
      <Section title="Usual travel mode">
        <View style={styles.pills} accessibilityRole="radiogroup" accessibilityLabel="Usual travel mode">
          {modes.map(item => (
            <Pressable
              key={item.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: prefs.defaultMode === item.id }}
              onPress={() => update({ ...prefs, defaultMode: item.id as TravelMode })}
              style={[styles.pill, prefs.defaultMode === item.id && styles.pillOn]}
            >
              <Strong style={prefs.defaultMode === item.id ? styles.pillOnText : styles.pillText}>{item.name}</Strong>
            </Pressable>
          ))}
        </View>
      </Section>

      <Section title="Default grace time">
        <Quiet>Buffer after your expected arrival before your Circle is alerted.</Quiet>
        <View style={styles.pills} accessibilityRole="radiogroup" accessibilityLabel="Default grace time">
          {([5, 10, 15] as const).map(mins => (
            <Pressable
              key={mins}
              accessibilityRole="radio"
              accessibilityState={{ checked: prefs.defaultGraceMinutes === mins }}
              onPress={() => update({ ...prefs, defaultGraceMinutes: mins })}
              style={[styles.pill, prefs.defaultGraceMinutes === mins && styles.pillOn]}
            >
              <Strong style={prefs.defaultGraceMinutes === mins ? styles.pillOnText : styles.pillText}>{mins} min</Strong>
            </Pressable>
          ))}
        </View>
      </Section>
    </Page>
  );
}

const TRAVEL_COLOR_OPTIONS: { id: TravelColorTheme; label: string; hex: string; note: string }[] = [
  {
    id: 'violet',
    label: 'Halo Violet',
    hex: '#4720EA',
    note: 'Default · Matches everyday Halo across buttons, routes, and pins.',
  },
  {
    id: 'dusk_indigo',
    label: 'Dusk Indigo',
    hex: '#2B3A67',
    note: 'Preview · A deeper indigo accent to distinguish Travel Mode.',
  },
];

export function TravelColorSettings({ onBack }: { onBack: () => void }) {
  const { colorTheme, palette, setColorTheme, setTravelActive, prepared } = useTravelMode();

  const openTravelPreview = async () => {
    await setTravelActive(true);
    if (prepared) {
      router.navigate('/');
      return;
    }
    router.push('/travel-prepare');
  };

  return (
    <Page onBack={onBack}>
      <Title compact>Travel colour.</Title>
      <Copy>
        Choose the accent palette used across Travel Mode. You can compare Halo Violet with Dusk Indigo live.
      </Copy>

      <Section title="Palette" panel>
        {TRAVEL_COLOR_OPTIONS.map((option, index) => {
          const active = colorTheme === option.id;
          return (
            <Pressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              onPress={() => {
                void setColorTheme(option.id);
              }}
              style={({ pressed }) => [
                styles.colorRow,
                index === TRAVEL_COLOR_OPTIONS.length - 1 && styles.lastRow,
                pressed && styles.pressed,
              ]}
            >
              <View style={[styles.swatchCircle, { backgroundColor: option.hex }]} />
              <View style={styles.colorCopy}>
                <View style={styles.colorTitleLine}>
                  <Strong>{option.label}</Strong>
                  <Text maxFontSizeMultiplier={1.1} style={styles.hexCode}>{option.hex}</Text>
                </View>
                <Quiet>{option.note}</Quiet>
              </View>
              <Icon
                name={active ? 'radio-button-on' : 'radio-button-off'}
                tint={active ? palette.accent : color.muted}
                size={21}
              />
            </Pressable>
          );
        })}
      </Section>

      <Section title="Live preview">
        <View style={styles.previewCard}>
          <View style={styles.previewHeader}>
            <Text maxFontSizeMultiplier={1.1} style={styles.previewBrand}>
              halo<Text maxFontSizeMultiplier={1.2} style={{ color: palette.accent }}>.</Text>
            </Text>
            <View style={[styles.previewModePill, { backgroundColor: palette.mist }]}>
              <Text maxFontSizeMultiplier={1.12} style={[styles.previewModeText, { color: palette.mistInk }]}>TRAVEL · JAIPUR</Text>
            </View>
          </View>
          <MiniTripMap
            palette={TRAVEL_PALETTES[colorTheme]}
            fromLabel="Gurugram"
            toLabel="Jaipur"
          />
          <View style={[styles.previewAction, { backgroundColor: palette.accent }]}>
            <Strong style={{ color: color.white, fontSize: 14 }}>Prepare my trip</Strong>
            <TravelGlyph name="arrow-right" tint={color.white} size={16} />
          </View>
        </View>
      </Section>

      <Button
        label={prepared ? 'Open Travel Daybook' : 'Preview Travel Mode'}
        icon="route-outline"
        style={{ backgroundColor: palette.accent }}
        onPress={() => {
          void openTravelPreview();
        }}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  msgRow: { flexDirection: 'row', alignItems: 'center', gap: s(10), minHeight: s(54), paddingVertical: s(10), borderBottomWidth: 1, borderColor: color.line },
  lastRow: { borderBottomWidth: 0 },
  msgText: { flex: 1, fontSize: sf(15) },
  removeBtn: { minWidth: s(40), minHeight: s(40), alignItems: 'center', justifyContent: 'center' },
  noticeCard: { padding: s(14), borderRadius: s(16), backgroundColor: color.lilac, gap: s(3) },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: s(12), minHeight: s(62), paddingVertical: s(10), borderBottomWidth: 1, borderColor: color.line },
  switchTrack: { width: s(52), height: s(32), borderRadius: s(16), backgroundColor: '#DDD3EC', padding: s(3), justifyContent: 'center' },
  switchTrackOn: { backgroundColor: color.violet, alignItems: 'flex-end' },
  switchThumb: { width: s(26), height: s(26), borderRadius: s(13), backgroundColor: color.white },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: s(8), marginTop: s(4) },
  pill: { minWidth: s(74), minHeight: s(46), paddingHorizontal: s(14), borderRadius: s(23), borderWidth: 1, borderColor: '#BCA9CC', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFCFA' },
  pillOn: { backgroundColor: color.violet, borderColor: color.violet },
  pillText: { color: color.ink, fontSize: sf(14) },
  pillOnText: { color: color.white, fontSize: sf(14) },
  pressed: { opacity: 0.7 },
  colorRow: { flexDirection: 'row', alignItems: 'center', gap: s(12), paddingVertical: s(13), borderBottomWidth: 1, borderColor: color.line },
  swatchCircle: { width: s(28), height: s(28), borderRadius: s(14), borderWidth: 2, borderColor: '#FFFFFF', boxShadow: '0 2px 6px rgba(48, 19, 51, 0.2)' },
  colorCopy: { flex: 1, gap: 2 },
  colorTitleLine: { flexDirection: 'row', alignItems: 'center', gap: s(8) },
  hexCode: { fontFamily: 'DMSans_700Bold', fontSize: sf(12), color: color.muted },
  previewCard: { backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: color.line, borderRadius: s(18), padding: s(14), gap: s(12) },
  previewHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  previewBrand: { fontFamily: 'PlayfairDisplay_800ExtraBold', fontSize: sf(26), lineHeight: sf(32), color: color.ink, letterSpacing: -1.2 },
  previewModePill: { paddingHorizontal: s(10), paddingVertical: s(5), borderRadius: 999 },
  previewModeText: { fontFamily: 'DMSans_700Bold', fontSize: sf(10), letterSpacing: 0.6 },
  previewAction: { height: s(46), borderRadius: s(13), flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(8) },
});
