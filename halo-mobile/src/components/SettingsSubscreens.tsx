import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Circle } from '../api';
import { modes, type TravelMode } from '../saved-journeys';
import { useAction, useSession } from '../session';
import { saveSOSPin } from '../sos-pin';
import {
  DEFAULT_SOS_QUICK_MESSAGES,
  saveJourneyPrefs,
  saveQuickMessages,
  type JourneyPrefs,
} from '../user-preferences';
import { Button, color, Copy, Field, Icon, Notice, Page, Quiet, Section, Strong, Title } from './ui';

export function PinSettings({
  userId,
  pin,
  onSaved,
  onBack,
}: {
  userId: number;
  pin: string | null;
  onSaved: (nextPin: string) => void;
  onBack: () => void;
}) {
  const action = useAction();
  const [currentPin, setCurrentPin] = useState('');
  const [nextPin, setNextPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  return (
    <Page onBack={action.busy ? undefined : onBack}>
      <Title compact>{pin ? 'Change SOS PIN' : 'Set SOS PIN'}</Title>
      <Copy>Use four digits to cancel an SOS or confirm you’re safe on this device.</Copy>
      <Notice text={action.error} />
      {pin ? (
        <Field label="Current PIN" value={currentPin} onChangeText={setCurrentPin} keyboardType="number-pad" maxLength={4} secureTextEntry />
      ) : null}
      <Field label="New PIN" value={nextPin} onChangeText={setNextPin} keyboardType="number-pad" maxLength={4} secureTextEntry />
      <Field label="Confirm new PIN" value={confirmPin} onChangeText={setConfirmPin} keyboardType="number-pad" maxLength={4} secureTextEntry />
      <Button
        label="Save PIN"
        icon="checkmark"
        busy={action.busy}
        disabled={!/^\d{4}$/.test(nextPin) || nextPin !== confirmPin}
        onPress={() => void action.run(async () => {
          if (pin && currentPin !== pin) throw new Error('The current PIN is incorrect.');
          await saveSOSPin(userId, nextPin);
          onSaved(nextPin);
          onBack();
        })}
      />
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

const styles = StyleSheet.create({
  msgRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, paddingVertical: 10, borderBottomWidth: 1, borderColor: color.line },
  lastRow: { borderBottomWidth: 0 },
  msgText: { flex: 1, fontSize: 15 },
  removeBtn: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  noticeCard: { padding: 14, borderRadius: 16, backgroundColor: color.lilac, gap: 3 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingVertical: 10, borderBottomWidth: 1, borderColor: color.line },
  switchTrack: { width: 52, height: 32, borderRadius: 16, backgroundColor: '#DDD3EC', padding: 3, justifyContent: 'center' },
  switchTrackOn: { backgroundColor: color.violet, alignItems: 'flex-end' },
  switchThumb: { width: 26, height: 26, borderRadius: 13, backgroundColor: color.white },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  pill: { minWidth: 74, minHeight: 46, paddingHorizontal: 14, borderRadius: 23, borderWidth: 1, borderColor: '#BCA9CC', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFCFA' },
  pillOn: { backgroundColor: color.violet, borderColor: color.violet },
  pillText: { color: color.ink, fontSize: 14 },
  pillOnText: { color: color.white, fontSize: 14 },
  pressed: { opacity: 0.7 },
});
