import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { circleDisplayName, isDirectCircle, type Circle, type InboxItem, type SOSAlert } from '../api';
import { Avatar, Button, color, Icon, Quiet, Row, Section, Status, Strong, type IconName } from '../components/ui';
import { formatTime, useSession } from '../session';

import { s, sf } from '../layout';
type Scope = { circleId: string; personId?: number };
type ActivityEntry = {
  key: string; circleId: string | null; personId: number; title: string; detail?: string;
  createdAt: string; icon: IconName; tone: 'urgent' | 'safe' | 'waiting' | 'routine';
  activeSOS?: boolean; onPress: () => void;
};

const tones = {
  urgent: { ink: color.red, fill: color.rose },
  safe: { ink: '#19634F', fill: '#E4F1EB' },
  waiting: { ink: '#89520C', fill: '#FAEED8' },
  routine: { ink: color.violet, fill: color.lilac },
};

export function isActiveSOS(alert: SOSAlert) {
  return alert.incident_status ? alert.incident_status === 'active' : alert.kind === 'sos_raised';
}

function journeyEntry(item: InboxItem): ActivityEntry {
  const name = item.sender_name || 'Circle member';
  const actor = item.actor_name || 'A circle member';
  let title = 'Journey update';
  let icon: IconName = 'route-outline';
  let tone: ActivityEntry['tone'] = 'routine';
  switch (item.kind) {
    case 'departed': title = `${name} started a journey`; break;
    case 'eta_updated': title = `${name}’s ETA changed`; break;
    case 'arrived': title = `${name} arrived safely`; icon = 'checkmark'; tone = 'safe'; break;
    case 'overdue':
      if (item.journey_status === 'overdue') {
        title = `${name} hasn’t checked in`;
        icon = 'time-outline';
        tone = 'waiting';
      } else {
        title = `${name}’s check-in was overdue`;
        icon = 'time-outline';
      }
      break;
    case 'cancelled': title = `${name}’s journey ended`; break;
    case 'contact_attempt': title = `${actor} tried to reach ${name}`; icon = 'call-outline'; break;
    case 'follow_up_requested': title = `${actor} requested a check-in for ${name}`; break;
    case 'follow_up_accepted': title = `${actor} is checking on ${name}`; break;
  }
  return {
    key: `journey-${item.id}`, circleId: item.circle_id, personId: item.sender_id, title, detail: item.circle_name,
    createdAt: item.created_at, icon, tone,
    onPress: () => router.push({ pathname: '/journey/[id]', params: { id: item.journey_id } }),
  };
}

function sosEntry(item: SOSAlert): ActivityEntry {
  const active = isActiveSOS(item);
  const name = item.sender_name || 'Emergency contact';
  return {
    key: `sos-${item.incident_id}`, circleId: item.circle_id, personId: item.sender_id,
    title: active ? `${name} sent an SOS` : `${name}’s SOS ended`,
    detail: item.circle_name || 'Emergency contacts',
    createdAt: active ? item.created_at : item.resolved_at ?? item.created_at,
    icon: active ? 'warning-outline' : 'checkmark', tone: active ? 'urgent' : 'safe', activeSOS: active,
    onPress: () => router.push({ pathname: '/sos-alert/[id]', params: { id: item.incident_id } }),
  };
}

export function InboxActivity({ alerts, updates, circles, error, ready }: {
  alerts: SOSAlert[]; updates: InboxItem[]; circles: Circle[]; error: boolean; ready: boolean;
}) {
  const { data } = useSession();
  const meId = data?.me.id;
  const [activeOnly, setActiveOnly] = useState(false);
  const [scope, setScope] = useState<Scope | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const circle = circles.find(item => item.id === scope?.circleId);
  const person = circle?.members.find(item => item.user_id === scope?.personId);
  const circleLabel = circle ? circleDisplayName(circle, meId) : '';
  const scopeLabel = circle ? [circleLabel, person && (person.name || 'Circle member')].filter(Boolean).join(' · ') : 'All circles';

  const allEntries = useMemo(
    () => [...alerts.map(sosEntry), ...updates.map(journeyEntry)]
      .sort((first, second) => Date.parse(second.createdAt) - Date.parse(first.createdAt)),
    [alerts, updates],
  );

  const { entries, today, earlier } = useMemo(() => {
    const filtered = allEntries.filter(entry => (!activeOnly || entry.activeSOS)
      && (!circle || entry.circleId === circle.id)
      && (!person || entry.personId === person.user_id));
    const day = new Date().toDateString();
    return {
      entries: filtered,
      today: filtered.filter(entry => new Date(entry.createdAt).toDateString() === day),
      earlier: filtered.filter(entry => new Date(entry.createdAt).toDateString() !== day),
    };
  }, [allEntries, activeOnly, circle, person]);

  function chooseScope(next: Scope | null, keepOpen = false) {
    setScope(next);
    if (!keepOpen) setPickerOpen(false);
  }

  return <>
    <View style={styles.filters}>
      <Pressable accessibilityRole="button" aria-pressed={!activeOnly && !circle}
        onPress={() => { setActiveOnly(false); chooseScope(null); }}
        style={[styles.allChip, !activeOnly && !circle && styles.allSelected]}>
        <Strong style={!activeOnly && !circle ? styles.whiteLabel : styles.allLabel}>All</Strong>
      </Pressable>
      <Pressable accessibilityRole="button" aria-pressed={activeOnly} onPress={() => setActiveOnly(value => !value)}
        style={[styles.activeChip, activeOnly && styles.activeSelected]}>
        <Strong style={activeOnly ? styles.whiteLabel : styles.redLabel}>SOS active</Strong>
      </Pressable>
      <View style={[styles.scopeChip, circle && styles.scopedChip]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Filter by circle or person, ${scopeLabel}`}
          aria-expanded={pickerOpen} onPress={() => setPickerOpen(value => !value)} style={styles.scopeSelect}>
          {circle ? <View style={styles.scopeTag}><Strong style={styles.whiteLabel}>Circle</Strong></View> : null}
          <Strong style={styles.scopeLabel}>{circle ? scopeLabel : 'Circles'}</Strong>
          {!circle ? <Icon name="chevron-down" tint={color.violet} size={14} /> : null}
        </Pressable>
        {circle ? <Pressable accessibilityRole="button" accessibilityLabel="Clear circle and person filter"
          onPress={() => chooseScope(null)} style={styles.clearChip}>
          <Strong style={styles.clearText}>×</Strong>
        </Pressable> : null}
      </View>
    </View>
    {pickerOpen ? <View style={styles.picker}>
      <View style={styles.pickerHeader}>
        <Strong>Filter activity</Strong>
        <Button label="Done" variant="link" onPress={() => setPickerOpen(false)} />
      </View>
      <Quiet style={styles.pickerLabel}>Circle of Care</Quiet>
      <Row title="All circles" selected={!circle} onPress={() => chooseScope(null)}
        trailing={!circle ? <Icon name="checkmark" tint={color.violet} size={17} /> : undefined} />
      {circles.map(item => <Row key={item.id} title={circleDisplayName(item, meId)} selected={item.id === circle?.id}
        onPress={() => chooseScope(item.id === circle?.id ? scope : { circleId: item.id }, true)}
        trailing={item.id === circle?.id ? <Icon name="checkmark" tint={color.violet} size={17} /> : undefined} />)}
      {circle && !isDirectCircle(circle) ? <View style={styles.people}>
        <Quiet style={styles.pickerLabel}>Person in {circleLabel}</Quiet>
        <Row title="Everyone" selected={!person} onPress={() => chooseScope({ circleId: circle.id })}
          trailing={!person ? <Icon name="checkmark" tint={color.violet} size={17} /> : undefined} />
        {circle.members.map(member => <Row key={member.user_id} title={member.name || 'Circle member'}
          selected={member.user_id === person?.user_id} leading={<Avatar name={member.name} size={30} />}
          onPress={() => chooseScope({ circleId: circle.id, personId: member.user_id })}
          trailing={member.user_id === person?.user_id ? <Icon name="checkmark" tint={color.violet} size={17} /> : undefined} />)}
      </View> : null}
    </View> : null}
    {error ? <Status label="SOS alerts couldn’t be refreshed" detail="Pull down to try again." icon="warning-outline" /> : null}
    {today.length ? <Section title="Today">{today.map(entry => <ActivityRow key={entry.key} entry={entry} />)}</Section> : null}
    {earlier.length ? <Section title="Earlier">{earlier.map(entry => <ActivityRow key={entry.key} entry={entry} earlier />)}</Section> : null}
    {!entries.length && ready && !error ? <Status
      label={activeOnly ? 'No active SOS alerts' : circle ? 'No updates in this view' : 'You’re all caught up'}
      detail={activeOnly || circle ? 'Change the filters to see more activity.' : 'Journey updates and SOS alerts will appear here.'}
      icon={activeOnly ? 'checkmark-circle-outline' : 'mail-open-outline'} /> : null}
  </>;
}

function ActivityRow({ entry, earlier }: { entry: ActivityEntry; earlier?: boolean }) {
  const tone = tones[entry.tone];
  const date = new Date(entry.createdAt);
  const time = formatTime(entry.createdAt);
  const timestamp = earlier ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : time;

  return <Pressable accessibilityRole="button"
    accessibilityLabel={[entry.title, entry.activeSOS && 'Active', entry.detail, earlier && date.toLocaleDateString(), time].filter(Boolean).join(', ')}
    onPress={entry.onPress} style={({ pressed }) => [styles.row, entry.activeSOS && styles.urgentRow, pressed && styles.pressed]}>
    <View style={[styles.icon, { backgroundColor: tone.fill }]}><Icon name={entry.icon} size={17} tint={tone.ink} /></View>
    <View style={styles.rowCopy}>
      <Strong style={entry.activeSOS ? styles.redTitle : undefined}>{entry.title}</Strong>
      {entry.detail ? <Quiet style={styles.meta}>{entry.detail}</Quiet> : null}
    </View>
    <View style={styles.rowEnd}>
      <Quiet style={styles.meta}>{timestamp}</Quiet>
      {earlier ? <Quiet style={styles.meta}>{time}</Quiet> : null}
      {entry.activeSOS ? <Strong style={styles.activeLabel}>Active</Strong> : null}
    </View>
  </Pressable>;
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: s(8) },
  allChip: { minHeight: s(44), borderRadius: s(22), borderWidth: 1, borderColor: color.line, backgroundColor: color.white,
    paddingHorizontal: s(15), alignItems: 'center', justifyContent: 'center' },
  allSelected: { backgroundColor: color.violet, borderColor: color.violet },
  allLabel: { color: color.ink, fontSize: sf(13) },
  activeChip: { minHeight: s(44), borderRadius: s(22), borderWidth: 1, borderColor: '#E8BDC1', backgroundColor: color.white,
    paddingHorizontal: s(13), alignItems: 'center', justifyContent: 'center' },
  activeSelected: { backgroundColor: color.red, borderColor: color.red },
  redLabel: { color: color.red, fontSize: sf(13) },
  whiteLabel: { color: color.white, fontSize: sf(13) },
  scopeChip: { maxWidth: '100%', flexShrink: 1, flexDirection: 'row', alignItems: 'center',
    backgroundColor: color.white, borderWidth: 1, borderColor: color.line, borderRadius: s(24) },
  scopedChip: { backgroundColor: color.lilac, borderColor: color.lilac },
  scopeSelect: { minHeight: s(44), flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: s(7), paddingLeft: s(5), paddingRight: s(9) },
  scopeTag: { backgroundColor: color.violet, paddingHorizontal: s(8), minHeight: s(34), borderRadius: s(17), justifyContent: 'center' },
  scopeLabel: { color: color.violet, fontSize: sf(13), flexShrink: 1, paddingLeft: s(3) },
  clearChip: { width: s(44), minHeight: s(44), alignItems: 'center', justifyContent: 'center' },
  clearText: { color: color.violet, fontSize: sf(20) },
  picker: { borderRadius: s(16), borderWidth: 1, borderColor: color.line, backgroundColor: color.white,
    paddingHorizontal: s(12), paddingBottom: s(6) },
  pickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(8) },
  pickerLabel: { fontSize: sf(12), lineHeight: sf(17) },
  people: { paddingTop: s(10) },
  row: { flexDirection: 'row', minHeight: s(62), alignItems: 'center', gap: s(9), paddingVertical: s(9),
    borderBottomWidth: 1, borderColor: '#EEE5EB' },
  urgentRow: { backgroundColor: color.rose, borderWidth: 1, borderColor: '#EED6D9', borderRadius: s(14), paddingHorizontal: s(8) },
  icon: { width: s(34), height: s(34), borderRadius: s(17), alignItems: 'center', justifyContent: 'center' },
  rowCopy: { flex: 1, minWidth: 0, gap: 2 },
  rowEnd: { alignItems: 'flex-end' },
  meta: { fontSize: sf(11), lineHeight: sf(16) },
  activeLabel: { color: color.red, fontSize: sf(11), lineHeight: sf(16) },
  redTitle: { color: color.red },
  pressed: { opacity: 0.65 },
});
