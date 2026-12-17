import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import type { EmergencyContact, SOSAlert } from '../api';
import { SessionNotice } from '../components/SessionNotice';
import {
  Avatar, AvatarStack, Button, color, Copy, Icon, Page, Quiet, Row, Status, Strong, Title, type IconName,
} from '../components/ui';
import { useSession } from '../session';
import { useWorkMode } from '../work-mode';
import { WorkInbox } from './WorkInbox';
import { InboxActivity, isActiveSOS } from './InboxActivity';

const demoPreviews: Record<string, { detail: string; time: string } | undefined> = {
  riya: { detail: 'Text me when you’re home.', time: '2:15 PM' },
  dev: { detail: 'Voice message · 0:12', time: 'Monday' },
};

function openSOSAlert(item: SOSAlert) {
  router.push({ pathname: '/sos-alert/[id]', params: { id: item.incident_id } });
}

export default function Inbox() {
  const { account, employee } = useSession();
  const { mode } = useWorkMode();
  if (mode === 'work') return <WorkInbox key={(account ?? 'local')+employee} />;
  return <InboxContent key={account ?? 'local'} />;
}

function InboxContent() {
  const { api, data, isDemo, refresh, refreshing } = useSession();
  const [view, setView] = useState<'Messages' | 'Activity'>('Messages');
  const [snapshot, setSnapshot] = useState<{ api: typeof api; alerts: SOSAlert[] } | null>(null);
  const [alertError, setAlertError] = useState(false);
  const [demoRead, setDemoRead] = useState(false);
  const [notice, setNotice] = useState('');
  const [callContacts, setCallContacts] = useState<EmergencyContact[] | null>(null);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const alerts = useMemo(() => (snapshot?.api === api ? snapshot?.alerts ?? [] : []), [snapshot, api]);
  const loadAlerts = useCallback(async (current: () => boolean = () => true) => {
    if (!api) return;
    try {
      const result = await api.sosAlerts();
      if (current()) { setSnapshot({ api, alerts: result }); setAlertError(false); }
    } catch {
      if (current()) setAlertError(true);
    }
  }, [api]);
  useFocusEffect(useCallback(() => {
    let current = true;
    const load = () => void loadAlerts(() => current);
    load();
    const timer = setInterval(load, 12_000);
    return () => { current = false; clearInterval(timer); };
  }, [loadAlerts]));
  const latestAlerts = useMemo(() => {
    const seen = new Set<string>();
    return alerts.filter(item => {
      if (seen.has(item.incident_id)) return false;
      seen.add(item.incident_id);
      return true;
    });
  }, [alerts]);
  const activeAlert = useMemo(() => latestAlerts.find(isActiveSOS), [latestAlerts]);
  const members = useMemo(() => [...new Map(data?.circles.flatMap(circle => circle.members)
    .filter(member => member.user_id !== data.me.id).map(member => [member.user_id, member])).values()], [data]);

  function preview(feature: 'message' | 'walkie', name?: string) {
    setCallContacts(null);
    setNotice(feature === 'walkie' ? 'Walkie-talkie is coming soon.'
      : name ? `Messaging ${name} is coming soon.` : 'In-app messaging is coming soon.');
  }

  async function chooseCall() {
    if (!api || loadingContacts) return;
    setNotice('');
    setCallContacts(null);
    setLoadingContacts(true);
    try {
      setCallContacts(await api.emergencyContacts());
    } catch {
      setNotice('Halo couldn’t load your saved contacts. Try again.');
    } finally {
      setLoadingContacts(false);
    }
  }

  function call(phone: string) {
    setNotice('');
    void Linking.openURL(`tel:${phone}`).catch(() => setNotice('Halo couldn’t open the phone dialer.'));
  }

  return (
    <Page onSos={() => router.push('/sos')} onRefresh={() => void Promise.all([refresh(), loadAlerts()])}
      refreshing={refreshing} contentStyle={styles.body} scrollOnlyWhenNeeded>
      <View style={styles.heading}>
        <Title>Inbox</Title>
        <Copy style={styles.subtitle}>Your circles and conversations</Copy>
      </View>
      <View style={styles.tabs} accessibilityRole="tablist" accessibilityLabel="Inbox view">
        {(['Messages', 'Activity'] as const).map(tab => (
          <Pressable key={tab} accessibilityRole="tab" aria-selected={view === tab}
            onPress={() => setView(tab)} style={[styles.tab, view === tab && styles.tabSelected]}>
            <Strong style={view === tab ? styles.tabText : styles.tabMuted}>{tab}</Strong>
          </Pressable>
        ))}
      </View>
      <SessionNotice />
      {view === 'Messages' ? <>
        {activeAlert ? <View style={styles.activeAlert}>
          <Row title={`SOS from ${activeAlert.sender_name}`} detail="Active SOS · View alert"
            leading={<Icon name="warning-outline" tint={color.red} />} onPress={() => openSOSAlert(activeAlert)} />
        </View> : null}
        <View style={styles.tools}>
          <QuickTool label="Message" detail="Text a circle" icon="message-outline" onPress={() => preview('message')} />
          <QuickTool label="Call" detail={loadingContacts ? 'Loading…' : 'Open dialer'} icon="call-outline"
            onPress={() => void chooseCall()} disabled={!api || loadingContacts} />
          <QuickTool label="Walkie" detail="Hold to talk" icon="microphone-outline" onPress={() => preview('walkie')} />
        </View>
        {notice ? <View style={styles.notice} accessibilityLiveRegion="polite"><Quiet>{notice}</Quiet></View> : null}
        {callContacts ? (
          <View style={styles.callPanel}>
            <View style={styles.conversationHeader}>
              <Strong>Choose who to call</Strong>
              <Button label="Close" variant="link" onPress={() => setCallContacts(null)} />
            </View>
            {callContacts.length ? callContacts.map(contact => (
              <Row key={contact.id} title={contact.name} detail={contact.phone_number}
                leading={<Avatar name={contact.name} size={34} />} trailing={<Icon name="call-outline" tint={color.violet} />}
                onPress={() => call(contact.phone_number)} />
            )) : <Quiet>Add a phone number under Emergency contacts to call from here.</Quiet>}
          </View>
        ) : null}
        <View>
          <View style={styles.conversationHeader}>
            <Strong style={styles.sectionTitle}>Conversations</Strong>
            <Button label="New" icon="add" variant="link" onPress={() => preview('message')} />
          </View>
          {data?.circles.map(circle => {
            const demoCircle = isDemo && circle.name === 'Flatmates';
            const otherNames = circle.members.filter(member => member.user_id !== data.me.id).map(member => member.name).filter(Boolean);
            return <Conversation key={circle.id} title={circle.name}
              detail={demoCircle ? (data.me.first_name === 'Dev' ? 'Riya: Text me when you’re home.' : 'Dev: On my way, back by 7.') : 'Circle conversation'}
              time={demoCircle ? '6:20 PM' : undefined} unread={demoCircle && !demoRead}
              leading={otherNames.length > 1
                ? <AvatarStack names={otherNames.slice(0, 2)} size={25} />
                : <View style={styles.glyph}><Icon name="people-outline" tint={color.violet} size={17} /></View>}
              onPress={() => { if (demoCircle) setDemoRead(true); preview('message', circle.name); }} />;
          })}
          {members.map(member => {
            const name = member.name || 'Circle member';
            const example = isDemo ? demoPreviews[name.toLowerCase()] : undefined;
            return <Conversation key={member.user_id} title={name} detail={example?.detail ?? 'Direct conversation'} time={example?.time}
              leading={<Avatar name={name} size={38} />} onPress={() => preview('message', name)} />;
          })}
          {data && !data.circles.length ? <Status label="No circles yet" detail="Add a Circle of Care to see your contacts here."
            icon="people-outline" /> : null}
        </View>
      </> : <InboxActivity alerts={latestAlerts} updates={data?.inbox ?? []}
        circles={data?.circles ?? []} error={alertError} ready={Boolean(data)} />}
    </Page>
  );
}

function QuickTool({ label, detail, icon, onPress, disabled }: {
  label: string; detail: string; icon: IconName; onPress: () => void; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={detail}
    disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.tool, (pressed || disabled) && styles.pressed]}>
    <View style={styles.glyph}><Icon name={icon} tint={color.violet} size={17} /></View>
    <Strong style={styles.toolLabel}>{label}</Strong>
    <Quiet style={styles.toolDetail}>{detail}</Quiet>
  </Pressable>;
}

function Conversation({ title, detail, time, unread, leading, onPress }: {
  title: string; detail: string; time?: string; unread?: boolean; leading: ReactNode; onPress: () => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={[title, detail, time, unread ? 'Unread' : ''].filter(Boolean).join(', ')}
    onPress={onPress} style={({ pressed }) => [styles.thread, pressed && styles.pressed]}>
    <View style={styles.avatarBox}>{leading}</View>
    <View style={styles.threadCopy}>
      <Strong>{title}</Strong>
      <Quiet style={styles.threadDetail}>{detail}</Quiet>
    </View>
    {time || unread ? <View style={styles.threadEnd}>
      {time ? <Quiet style={styles.time}>{time}</Quiet> : null}
      {unread ? <View style={styles.unread} /> : null}
    </View> : null}
  </Pressable>;
}

const styles = StyleSheet.create({
  body: { gap: 16 },
  heading: { gap: 5 },
  subtitle: { color: color.muted, fontSize: 14, lineHeight: 20 },
  tabs: { flexDirection: 'row', backgroundColor: '#EEE8F3', borderRadius: 15, padding: 4 },
  tab: { flex: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 12 },
  tabSelected: { backgroundColor: color.white, boxShadow: '0 1px 3px rgba(48, 19, 51, 0.11)' },
  tabText: { fontSize: 14 },
  tabMuted: { fontSize: 14, color: color.muted, fontFamily: 'DMSans_400Regular' },
  tools: { flexDirection: 'row', gap: 9 },
  tool: { flex: 1, minHeight: 104, padding: 10, gap: 4, borderRadius: 16, borderWidth: 1, borderColor: color.line, backgroundColor: color.white },
  glyph: { width: 32, height: 32, borderRadius: 16, backgroundColor: color.lilac, alignItems: 'center', justifyContent: 'center' },
  toolLabel: { fontSize: 13, lineHeight: 17, marginTop: 3 },
  toolDetail: { fontSize: 11, lineHeight: 14 },
  pressed: { opacity: 0.65 },
  conversationHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  sectionTitle: { fontSize: 17, lineHeight: 24 },
  thread: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64, paddingVertical: 8, borderBottomWidth: 1, borderColor: '#EEE5EB' },
  avatarBox: { width: 44, minHeight: 40, justifyContent: 'center' },
  threadCopy: { flex: 1, minWidth: 0, gap: 2 },
  threadDetail: { fontSize: 12, lineHeight: 17 },
  threadEnd: { alignItems: 'flex-end', gap: 4 },
  time: { fontSize: 11, lineHeight: 16 },
  unread: { width: 7, height: 7, borderRadius: 4, backgroundColor: color.violet },
  notice: { backgroundColor: color.lilac, borderRadius: 12, padding: 12 },
  activeAlert: { borderRadius: 14, paddingHorizontal: 12, backgroundColor: color.rose },
  callPanel: { borderRadius: 15, borderColor: color.line, borderWidth: 1, paddingHorizontal: 12, paddingBottom: 8 },
});
