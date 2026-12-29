import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { trackEvent } from '../analytics';
import { scheduleCheckinReminder } from '../checkin-notifications';
import { buildExtraPeople, formatSharingSummary, JourneySharingSheet, toggleMemberSelection } from '../components/JourneySharingPicker';
import { AvatarStack, Button, color, Dock, Field, Notice, Page, Quiet, Section, Strong } from '../components/ui';
import { formatTime, useAction, useSession } from '../session';

import { s } from '../layout';
const QUICK_NOTES = ['Walking home', 'In a cab', 'Meeting someone', 'At the gym'] as const;

export default function QuickCheckin() {
  const { api, data, refresh, employee } = useSession();
  const action = useAction();
  const [minutes, setMinutes] = useState('30');
  const [circleId, setCircleId] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<number[]>([]);
  const [extraRecipientIds, setExtraRecipientIds] = useState<number[]>([]);
  const [note, setNote] = useState('');
  const [sharingOpen, setSharingOpen] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 20000);
    return () => clearInterval(interval);
  }, []);
  const retry = useRef<{ options: string; eta: string } | null>(null);
  const circles = data?.circles.filter(circle => circle.members.some(member => member.user_id !== data.me.id)) ?? [];
  const circle = circles.find(item => item.id === circleId) ?? circles[0];
  const extraPeople = data
    ? buildExtraPeople({
        allCircles: circles,
        emergencyContacts: data.emergencyContacts ?? [],
        selectedCircle: circle,
        ownerId: data.me.id,
      })
    : [];
  const duration = Number(minutes);
  const valid = Number.isInteger(duration) && duration >= 1 && duration <= 1439;
  const back = () => router.canGoBack() ? router.back() : router.replace('/');
  const start = () => {
    if (!api || !circle || !valid) return;
    void action.run(async () => {
      const options = JSON.stringify([circle.id, selectedMemberIds, extraRecipientIds, duration, note.trim()]);
      if (retry.current?.options !== options) retry.current = { options, eta: new Date(Date.now() + duration * 60000).toISOString() };
      const result = await api.startCheckin({
        circle_id: circle.id,
        expected_arrival_at: retry.current.eta,
        is_checkin: true,
        note: note.trim(),
        ...(selectedMemberIds.length ? { recipient_ids: selectedMemberIds } : {}),
        ...(extraRecipientIds.length ? { extra_recipient_ids: extraRecipientIds } : {}),
      });
      void scheduleCheckinReminder({
        journeyId: result.id,
        expectedArrivalAt: retry.current.eta,
        isCheckin: true,
      });
      trackEvent('checkin_started', { minutes: duration });
      retry.current = null;
      void refresh();
      router.replace({ pathname: '/journey/[id]', params: { id: result.id } });
    });
  };
  return (
    <Page onBack={back} headerTitle="Quick check-in" footer={<Dock><Notice text={action.error} /><Button label="Start check-in" onPress={start} busy={action.busy} disabled={!circle || !valid} /></Dock>}>
      <Section title="Check in after">
        <View style={styles.options}>
          {[15, 30, 60].map(value => (
            <Pressable
              key={value}
              accessibilityRole="button"
              aria-selected={duration === value}
              onPress={() => setMinutes(String(value))}
              style={[styles.option, duration === value && styles.selected]}
            >
              <Strong style={{ color: duration === value ? color.white : color.ink }}>
                {value === 60 ? '1 hour' : `${value} min`}
              </Strong>
            </Pressable>
          ))}
        </View>
        <Field label="Custom time in minutes" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" />
        <Quiet>{valid ? `Check in by ${formatTime(new Date(now + duration * 60000).toISOString())}. ${employee?'Your manager':'Your circle'} receives an overdue update 10 minutes later.` : 'Enter a whole number from 1 to 1439 minutes.'}</Quiet>
      </Section>
      <Section title="Share with">
        {circles.length && data ? (
          <>
            <Pressable
              accessibilityRole="button"
              onPress={() => setSharingOpen(true)}
              style={({ pressed }) => [styles.sharingRow, pressed && { opacity: 0.78 }]}
            >
              <AvatarStack
                names={[
                  ...(circle?.members.filter(m => m.user_id !== data.me.id && (!selectedMemberIds.length || selectedMemberIds.includes(m.user_id))).map(m => m.name || 'Member') ?? []),
                  ...extraPeople.filter(p => extraRecipientIds.includes(p.userId)).map(p => p.name),
                ]}
                size={34}
              />
              <View style={styles.sharingCopy}>
                <Strong numberOfLines={1}>{circle?.name ?? 'Choose a circle'}</Strong>
                <Quiet numberOfLines={1} ellipsizeMode="tail">
                  {formatSharingSummary({ circle, ownerId: data.me.id, selectedMemberIds, extraPeople, extraRecipientIds, hasCircles: true })}
                </Quiet>
              </View>
              <Strong style={styles.changeLabel}>Change</Strong>
            </Pressable>
            <JourneySharingSheet
              visible={sharingOpen}
              circles={circles}
              selectedCircle={circle}
              ownerId={data.me.id}
              selectedMemberIds={selectedMemberIds}
              extraPeople={extraPeople}
              extraRecipientIds={extraRecipientIds}
              onSelectCircle={id => {
                setCircleId(id);
                setSelectedMemberIds([]);
                setExtraRecipientIds([]);
              }}
              onToggleMember={userId => {
                const memberIds = circle?.members.filter(member => member.user_id !== data.me.id).map(member => member.user_id) ?? [];
                setSelectedMemberIds(prev => toggleMemberSelection(prev, userId, memberIds));
              }}
              onSelectWholeCircle={() => setSelectedMemberIds([])}
              onToggleExtra={userId => {
                setExtraRecipientIds(prev => prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]);
              }}
              onClose={() => setSharingOpen(false)}
            />
          </>
        ) : <Quiet>Add someone to a circle before starting a check-in.</Quiet>}
      </Section>
      <View style={styles.noteWrap}>
        <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={200} placeholder="Walking home from the metro" />
        <View style={styles.quickNotes}>
          {QUICK_NOTES.map(item => {
            const active = note.trim() === item;
            return (
              <Pressable
                key={item}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setNote(active ? '' : item)}
                style={[styles.noteChip, active && styles.noteChipActive]}
              >
                <Strong style={{ fontSize: 12.5, color: active ? color.violet : color.muted }}>
                  {item}
                </Strong>
              </Pressable>
            );
          })}
        </View>
      </View>
      <Quiet>{employee ? 'Your manager can see this note. Live location is off.' : 'Check-in updates only — doesn’t change your SOS emergency contacts. Live location is off.'}</Quiet>
    </Page>
  );
}

const styles = StyleSheet.create({
  sharingRow: { flexDirection: 'row', alignItems: 'center', gap: s(11), borderWidth: 1, borderColor: color.line, borderRadius: s(15), backgroundColor: '#FFFCFA', paddingHorizontal: s(12), paddingVertical: s(10), minHeight: s(58) },
  sharingCopy: { flex: 1, minWidth: 0, gap: 1 },
  changeLabel: { color: color.violet, fontSize: 14, paddingHorizontal: s(4) },
  options: { flexDirection: 'row', gap: s(8) },
  option: { flex: 1, minHeight: s(48), borderWidth: 1, borderColor: color.line, borderRadius: s(24), alignItems: 'center', justifyContent: 'center' },
  selected: { backgroundColor: color.violet, borderColor: color.violet },
  noteWrap: { gap: s(8) },
  quickNotes: { flexDirection: 'row', flexWrap: 'wrap', gap: s(7) },
  noteChip: {
    paddingHorizontal: s(12),
    paddingVertical: s(7),
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
  },
  noteChipActive: {
    backgroundColor: '#EEE6FA',
    borderColor: color.violet,
  },
});
