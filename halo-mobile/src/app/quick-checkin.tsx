import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { trackEvent } from '../analytics';
import { scheduleCheckinReminder } from '../checkin-notifications';
import { buildExtraPeople, JourneySharingSheet } from '../components/JourneySharingPicker';
import { AvatarStack, Button, color, Dock, Field, Icon, Notice, Page, Quiet, Section, Strong } from '../components/ui';
import { hapticTap, hapticTick } from '../haptics';
import { s, sf } from '../layout';
import { useSeasonalTheme } from '../seasonal-theme';
import { formatTime, useAction, useSession } from '../session';

const PRESETS = [
  { minutes: 15, label: '15m' },
  { minutes: 30, label: '30m' },
  { minutes: 60, label: '1h' },
] as const;

const QUICK_NOTES = [
  'Walking home',
  'In a cab',
  'Meeting someone',
  'At the gym',
] as const;

export default function QuickCheckin() {
  const { api, data, refresh, employee } = useSession();
  const seasonal = useSeasonalTheme();
  const action = useAction();
  const [minutes, setMinutes] = useState('30');
  const [customOpen, setCustomOpen] = useState(false);
  const [circleId, setCircleId] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<number[]>([]);
  const [extraRecipientIds, setExtraRecipientIds] = useState<number[]>([]);
  const [note, setNote] = useState('');
  const [sharingOpen, setSharingOpen] = useState(false);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 20_000);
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
  const targetIso = valid ? new Date(now + duration * 60_000).toISOString() : null;
  const alertIso = valid ? new Date(now + (duration + 10) * 60_000).toISOString() : null;

  const activeMembers = circle?.members.filter(
    m => m.user_id !== data?.me.id && (!selectedMemberIds.length || selectedMemberIds.includes(m.user_id)),
  ) ?? [];
  const activeExtras = extraPeople.filter(p => extraRecipientIds.includes(p.userId));
  const recipientNames = [...activeMembers.map(m => m.name || 'Member'), ...activeExtras.map(p => p.name)];
  const shareSummary = !circle
    ? 'Add someone to a circle first'
    : recipientNames.length === 1
      ? recipientNames[0]
      : `${recipientNames.length} people`;

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const start = () => {
    if (!api || !circle || !valid) return;
    void action.run(async () => {
      const options = JSON.stringify([circle.id, selectedMemberIds, extraRecipientIds, duration, note.trim()]);
      if (retry.current?.options !== options) {
        retry.current = { options, eta: new Date(Date.now() + duration * 60_000).toISOString() };
      }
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

  const durationBadge = valid
    ? duration >= 60 && duration % 60 === 0
      ? `${duration / 60}h`
      : `${duration} min`
    : '—';

  return (
    <Page
      onBack={back}
      headerTitle="Quick check-in"
      footer={
        <Dock>
          <Notice text={action.error} />
          <Button
            label="Start check-in"
            icon="arrow-forward"
            onPress={start}
            busy={action.busy}
            disabled={!circle || !valid}
          />
        </Dock>
      }
    >
      {/* Hero time readout */}
      <View style={[styles.heroCard, { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder }]}>
        <View style={styles.heroTop}>
          <Strong style={{ ...styles.eyebrow, color: seasonal.accentText }}>CHECK IN BY</Strong>
          <View style={styles.durationPill}>
            <Strong style={{ ...styles.durationText, color: seasonal.accentText }}>{durationBadge}</Strong>
          </View>
        </View>
        <Text maxFontSizeMultiplier={1.15} style={styles.heroTime}>
          {targetIso ? formatTime(targetIso) : '—'}
        </Text>
        <Quiet style={styles.heroMeta}>
          {alertIso
            ? `Alerts ${employee ? 'your manager' : (circle?.name ?? 'your circle')} if no check-in by ${formatTime(alertIso)}`
            : 'Enter a duration between 1 and 1439 minutes.'}
        </Quiet>
      </View>

      {/* Duration picker */}
      <Section title="Check in after">
        <View style={styles.presets}>
          {PRESETS.map(preset => {
            const active = !customOpen && duration === preset.minutes;
            return (
              <Pressable
                key={preset.minutes}
                accessibilityRole="button"
                aria-selected={active}
                onPress={() => {
                  hapticTick();
                  setCustomOpen(false);
                  setMinutes(String(preset.minutes));
                }}
                style={[
                  styles.presetPill,
                  active && { backgroundColor: seasonal.accent, borderColor: seasonal.accent },
                ]}
              >
                <Strong style={{ color: active ? color.white : color.ink, fontSize: sf(14.5) }}>
                  {preset.label}
                </Strong>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            aria-selected={customOpen}
            onPress={() => {
              hapticTap();
              setCustomOpen(open => !open);
            }}
            style={[
              styles.presetPill,
              customOpen && { backgroundColor: seasonal.accent, borderColor: seasonal.accent },
            ]}
          >
            <Strong style={{ color: customOpen ? color.white : color.ink, fontSize: sf(14) }}>
              Custom
            </Strong>
          </Pressable>
        </View>
        {customOpen ? (
          <View style={styles.customBox}>
            <Field
              label="Minutes from now"
              value={minutes}
              onChangeText={setMinutes}
              keyboardType="number-pad"
              placeholder="e.g. 45"
              autoFocus
            />
          </View>
        ) : null}
      </Section>

      {/* Share with */}
      <Section title="Share with">
        {circles.length && data ? (
          <>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                hapticTap();
                setSharingOpen(true);
              }}
              style={({ pressed }) => [styles.sharingRow, pressed && { opacity: 0.78 }]}
            >
              <AvatarStack names={recipientNames} size={34} />
              <View style={styles.sharingCopy}>
                <Strong numberOfLines={1}>{circle?.name ?? 'Choose a circle'}</Strong>
                <Quiet numberOfLines={1} ellipsizeMode="tail">{shareSummary}</Quiet>
              </View>
              <Strong style={{ color: seasonal.accent, fontSize: sf(14), paddingHorizontal: s(4) }}>
                Change
              </Strong>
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
                setSelectedMemberIds(prev => (prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]));
              }}
              onSelectWholeCircle={() => setSelectedMemberIds([])}
              onToggleExtra={userId => {
                setExtraRecipientIds(prev => (prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]));
              }}
              onClose={() => setSharingOpen(false)}
            />
          </>
        ) : (
          <Quiet>Add someone to a circle before starting a check-in.</Quiet>
        )}
      </Section>

      {/* Optional note + balanced 2x2 quick pills */}
      <View style={styles.noteWrap}>
        <Field
          label="What are you up to?"
          value={note}
          onChangeText={setNote}
          maxLength={200}
          placeholder="Walking home from the metro"
        />
        <View style={styles.noteGrid}>
          {QUICK_NOTES.map(item => {
            const active = note.trim() === item;
            return (
              <Pressable
                key={item}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  hapticTick();
                  setNote(active ? '' : item);
                }}
                style={[
                  styles.noteChip,
                  active && { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder },
                ]}
              >
                <Strong
                  numberOfLines={1}
                  style={{ fontSize: sf(13), color: active ? seasonal.accentText : color.ink }}
                >
                  {item}
                </Strong>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.privacyRow}>
        <Icon name="lock-closed-outline" size={14} tint={color.muted} />
        <Quiet style={styles.privacyText}>
          {employee
            ? 'Updates only · visible to your manager.'
            : 'Updates only · live location stays off.'}
        </Quiet>
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    borderRadius: s(20),
    borderWidth: 1,
    paddingHorizontal: s(18),
    paddingVertical: s(15),
    gap: s(4),
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrow: {
    fontSize: sf(11),
    lineHeight: sf(15),
    letterSpacing: 1.1,
  },
  durationPill: {
    backgroundColor: color.white,
    paddingHorizontal: s(10),
    paddingVertical: s(3),
    borderRadius: 999,
  },
  durationText: {
    fontSize: sf(12),
    lineHeight: sf(16),
    fontVariant: ['tabular-nums'],
  },
  heroTime: {
    fontFamily: 'PlayfairDisplay_700Bold',
    color: color.ink,
    fontSize: sf(44),
    lineHeight: sf(50),
    letterSpacing: -1.2,
    fontVariant: ['tabular-nums'],
  },
  heroMeta: {
    fontSize: sf(13),
    lineHeight: sf(18),
    color: color.muted,
    marginTop: 2,
  },
  presets: {
    flexDirection: 'row',
    gap: s(8),
  },
  presetPill: {
    flex: 1,
    minHeight: s(46),
    borderRadius: s(14),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  customBox: {
    paddingTop: s(4),
  },
  sharingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(11),
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(15),
    backgroundColor: '#FFFCFA',
    paddingHorizontal: s(12),
    paddingVertical: s(10),
    minHeight: s(58),
  },
  sharingCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  noteWrap: {
    gap: s(8),
  },
  noteGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(8),
    paddingTop: 2,
  },
  noteChip: {
    width: '48%',
    flexGrow: 1,
    minHeight: s(42),
    paddingHorizontal: s(12),
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  privacyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: 2,
  },
  privacyText: {
    fontSize: sf(12.5),
    lineHeight: sf(17),
    flexShrink: 1,
  },
});
