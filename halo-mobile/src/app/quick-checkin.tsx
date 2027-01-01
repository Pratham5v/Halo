import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { trackEvent } from '../analytics';
import { scheduleCheckinReminder } from '../checkin-notifications';
import { buildExtraPeople, JourneySharingSheet } from '../components/JourneySharingPicker';
import { CrossFadeSlot, SlidingPill } from '../components/Motion';
import { AvatarStack, Button, color, Dock, Field, Icon, Notice, Page, Quiet, Section, Strong, type IconName } from '../components/ui';
import { hapticTap, hapticTick } from '../haptics';
import { s, sf } from '../layout';
import { useSeasonalTheme } from '../seasonal-theme';
import { formatTime, useAction, useSession } from '../session';

const PRESETS = [
  { minutes: 15, label: '15m' },
  { minutes: 30, label: '30m' },
  { minutes: 60, label: '1h' },
] as const;

const QUICK_NOTES: readonly { label: string; icon: IconName }[] = [
  { label: 'Walking home', icon: 'home-outline' },
  { label: 'In a cab', icon: 'directions-outline' },
  { label: 'Meeting someone', icon: 'people-outline' },
  { label: 'At the gym', icon: 'time-outline' },
];

const AMBER = '#B9610A';
const AMBER_INK = '#8B4D09';

function formatCompactDuration(minutes: number): string {
  if (minutes >= 60 && minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes}m`;
}

function splitMeridiem(label: string): { core: string; meridiem: string | null } {
  const match = label.match(/^(.*?)\s*(AM|PM)$/i);
  if (!match) return { core: label, meridiem: null };
  return { core: match[1], meridiem: match[2].toUpperCase() };
}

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
  const nowIso = new Date(now).toISOString();
  const targetIso = valid ? new Date(now + duration * 60_000).toISOString() : null;
  const alertIso = valid ? new Date(now + (duration + 10) * 60_000).toISOString() : null;
  const targetParts = targetIso ? splitMeridiem(formatTime(targetIso)) : null;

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

  const presetIndex = customOpen
    ? PRESETS.length
    : PRESETS.findIndex(p => p.minutes === duration);
  const activeSegment = presetIndex >= 0 ? presetIndex : PRESETS.length;

  const dialBadge = valid ? formatCompactDuration(duration) : '—';
  const ctaLabel = valid ? `Start ${dialBadge} check-in` : 'Start check-in';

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
      const memberCount = circle.members.length;
      const circleSizeBucket = memberCount <= 1 ? '1' : memberCount <= 3 ? '2-3' : '4+';
      trackEvent('checkin_started', { minutes: duration, circle_size_bucket: circleSizeBucket });
      retry.current = null;
      void refresh();
      router.replace({ pathname: '/journey/[id]', params: { id: result.id } });
    });
  };

  return (
    <Page
      onBack={back}
      headerTitle="Quick check-in"
      footer={
        <Dock>
          <View style={styles.privacyRow}>
            <Icon name="lock-closed-outline" size={13} tint={color.muted} />
            <Quiet style={styles.privacyText}>
              {employee
                ? 'Updates only · visible to your manager'
                : 'Updates only · live location stays off'}
            </Quiet>
          </View>
          <Notice text={action.error} />
          <Button
            label={ctaLabel}
            icon="arrow-forward"
            onPress={start}
            busy={action.busy}
            disabled={!circle || !valid}
          />
        </Dock>
      }
    >
      {/* Hero time readout with 3-step micro-timeline */}
      <View style={[styles.heroCard, { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder }]}>
        <View style={styles.heroCopy}>
          <Strong style={{ ...styles.eyebrow, color: seasonal.accentText }}>CHECK IN BY</Strong>
          <CrossFadeSlot transitionKey={targetIso ?? 'invalid'}>
            {targetParts ? (
              <Text style={styles.heroTime} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                {targetParts.core}
                {targetParts.meridiem ? (
                  <Text style={styles.heroMeridiem}>{`\u00a0${targetParts.meridiem}.`}</Text>
                ) : null}
              </Text>
            ) : (
              <Text style={styles.heroTimeInvalid}>Set a time</Text>
            )}
          </CrossFadeSlot>
        </View>

        <View style={[styles.timeline, { borderTopColor: seasonal.accentBorder }]}>
          <View style={styles.timelineTrack}>
            <View style={styles.dotMuted} />
            <View style={[styles.trackLine, { backgroundColor: seasonal.accent, opacity: 0.5 }]} />
            <View style={[styles.dotAccent, { backgroundColor: seasonal.accent }]} />
            <View style={[styles.trackLineShort, { backgroundColor: AMBER, opacity: 0.55 }]} />
            <View style={styles.dotAlert} />
          </View>
          <View style={styles.timelineLabels}>
            <View style={styles.timeCol}>
              <Quiet style={styles.timeCaption}>Now</Quiet>
              <Strong style={styles.timeVal}>{formatTime(nowIso)}</Strong>
            </View>
            <View style={[styles.timeCol, styles.timeColCenter]}>
              <Quiet style={styles.timeCaption}>Check in</Quiet>
              <Strong style={{ ...styles.timeVal, color: seasonal.accentText }}>
                {targetIso ? formatTime(targetIso) : '—'}
              </Strong>
            </View>
            <View style={[styles.timeCol, styles.timeColEnd]}>
              <Quiet style={styles.timeCaption}>Alert</Quiet>
              <Strong style={{ ...styles.timeVal, color: AMBER_INK }}>
                {alertIso ? formatTime(alertIso) : '—'}
              </Strong>
            </View>
          </View>
        </View>
      </View>

      {/* Sliding duration rail */}
      <View style={styles.block}>
        <Strong style={styles.blockTitle}>Check in after</Strong>
        <SlidingPill
          count={PRESETS.length + 1}
          activeIndex={activeSegment}
          inset={4}
          containerStyle={styles.segmentRail}
          pillStyle={[styles.segmentPill, { backgroundColor: seasonal.accent }]}
        >
          {PRESETS.map((preset, idx) => {
            const active = activeSegment === idx;
            return (
              <Pressable
                key={preset.minutes}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                onPress={() => {
                  hapticTick();
                  setCustomOpen(false);
                  setMinutes(String(preset.minutes));
                }}
                style={styles.segmentItem}
              >
                <Strong style={{ ...styles.segmentLabel, color: active ? color.white : color.muted }}>
                  {preset.label}
                </Strong>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: activeSegment === PRESETS.length }}
            onPress={() => {
              hapticTick();
              setCustomOpen(true);
            }}
            style={styles.segmentItem}
          >
            <Strong style={{ ...styles.segmentLabel, color: activeSegment === PRESETS.length ? color.white : color.muted }}>
              Custom
            </Strong>
          </Pressable>
        </SlidingPill>
        {customOpen ? (
          <View style={styles.customBox}>
            <Field
              label="Minutes (1–1439)"
              value={minutes}
              onChangeText={setMinutes}
              keyboardType="number-pad"
              placeholder="e.g. 45"
            />
            {!valid ? <Quiet style={styles.invalidText}>Enter a whole number from 1 to 1439.</Quiet> : null}
          </View>
        ) : null}
      </View>

      {/* Compact Share with row */}
      <Section title="Share with">
        {circles.length && data ? (
          <>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                hapticTap();
                setSharingOpen(true);
              }}
              style={({ pressed }) => [styles.sharingRow, pressed && styles.pressed]}
            >
              <AvatarStack names={recipientNames.slice(0, 3)} size={34} />
              <View style={styles.sharingCopy}>
                <Strong numberOfLines={1} style={styles.sharingTitle}>{circle?.name ?? 'Choose a circle'}</Strong>
                <Quiet numberOfLines={1} ellipsizeMode="tail" style={styles.sharingSub}>
                  {shareSummary}
                </Quiet>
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

      {/* Lightweight note input + quick-fill pill tags */}
      <View style={styles.noteWrap}>
        <Field
          label="Note (optional)"
          value={note}
          onChangeText={setNote}
          maxLength={200}
          placeholder="Add a quick note"
        />
        <View style={styles.noteChips}>
          {QUICK_NOTES.map(item => {
            const active = note.trim() === item.label;
            return (
              <Pressable
                key={item.label}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  hapticTick();
                  setNote(active ? '' : item.label);
                }}
                style={({ pressed }) => [
                  styles.noteChip,
                  active && { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder },
                  pressed && styles.pressed,
                ]}
              >
                <Icon
                  name={item.icon}
                  size={13}
                  tint={active ? seasonal.accentText : color.muted}
                />
                <Strong
                  numberOfLines={1}
                  style={{ fontSize: sf(12.5), color: active ? seasonal.accentText : color.ink }}
                >
                  {item.label}
                </Strong>
              </Pressable>
            );
          })}
        </View>
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    borderRadius: s(24),
    borderWidth: 1,
    paddingHorizontal: s(18),
    paddingTop: s(22),
    paddingBottom: s(16),
    gap: s(16),
  },
  heroCopy: {
    alignItems: 'center',
    gap: s(3),
  },
  eyebrow: {
    fontSize: sf(11),
    lineHeight: sf(15),
    letterSpacing: 1.4,
    textAlign: 'center',
  },
  heroTime: {
    fontFamily: 'PlayfairDisplay_700Bold',
    color: color.ink,
    fontSize: sf(52),
    lineHeight: sf(58),
    letterSpacing: -1.6,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  heroMeridiem: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(18),
    letterSpacing: 0,
    color: color.ink,
  },
  heroTimeInvalid: {
    fontFamily: 'PlayfairDisplay_700Bold',
    color: color.muted,
    fontSize: sf(32),
    lineHeight: sf(38),
    textAlign: 'center',
  },
  timeline: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: s(12),
    gap: s(7),
  },
  timelineTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: s(2),
  },
  dotMuted: {
    width: s(7),
    height: s(7),
    borderRadius: s(3.5),
    backgroundColor: '#9B8CA6',
  },
  trackLine: {
    flex: 1,
    height: 2,
    borderRadius: 1,
    marginHorizontal: s(4),
  },
  dotAccent: {
    width: s(9),
    height: s(9),
    borderRadius: s(4.5),
  },
  trackLineShort: {
    flex: 1,
    height: 2,
    borderRadius: 1,
    marginHorizontal: s(4),
  },
  dotAlert: {
    width: s(8),
    height: s(8),
    borderRadius: s(4),
    borderWidth: 2,
    borderColor: AMBER,
    backgroundColor: color.white,
  },
  timelineLabels: {
    flexDirection: 'row',
  },
  timeCol: {
    flex: 1,
    gap: 1,
  },
  timeColCenter: {
    alignItems: 'center',
  },
  timeColEnd: {
    alignItems: 'flex-end',
  },
  timeCaption: {
    fontSize: sf(11),
    lineHeight: sf(14),
    color: color.muted,
  },
  timeVal: {
    fontSize: sf(12.5),
    lineHeight: sf(16),
    color: color.ink,
    fontVariant: ['tabular-nums'],
  },
  block: {
    gap: s(8),
  },
  blockTitle: {
    color: color.ink,
    fontSize: sf(15),
    lineHeight: sf(20),
  },
  segmentRail: {
    flexDirection: 'row',
    borderRadius: s(16),
    backgroundColor: '#F3EDF6',
    padding: 4,
    minHeight: s(48),
  },
  segmentPill: {
    borderRadius: s(12),
    boxShadow: '0 2px 6px rgba(33, 25, 61, 0.14)',
  },
  segmentItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: s(40),
  },
  segmentLabel: {
    fontSize: sf(13.5),
    lineHeight: sf(18),
  },
  customBox: {
    paddingTop: s(4),
    gap: s(4),
  },
  invalidText: {
    color: color.red,
    fontSize: sf(12.5),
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
  sharingTitle: {
    fontSize: sf(15),
    lineHeight: sf(20),
  },
  sharingSub: {
    fontSize: sf(13),
    lineHeight: sf(17),
  },
  noteWrap: {
    gap: s(10),
  },
  noteChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(8),
  },
  noteChip: {
    width: '48%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(6),
    minHeight: s(40),
    paddingHorizontal: s(10),
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#E8DFEE',
    backgroundColor: '#F8F3FA',
  },
  privacyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(5),
    marginBottom: s(8),
  },
  privacyText: {
    fontSize: sf(12),
    lineHeight: sf(16),
    color: color.muted,
  },
  pressed: {
    opacity: 0.78,
  },
});
