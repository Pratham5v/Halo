import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, StyleSheet, View } from 'react-native';

import { ApiError, type SOSIncident } from '../../api';
import { PersonalConversation } from '../../components/PersonalConversation';
import { PreviewMap } from '../../components/RealJourneyMap';
import { SOSLocationDetails } from '../../components/SOSLocationDetails';
import { Avatar, Button, color, Copy, Dock, Icon, Notice, Page, Quiet, Strong, Title } from '../../components/ui';
import { errorMessage, formatTime, useAction, useSession } from '../../session';
import { emergencyNumberForCountry, readUserCountry } from '../../user-country';

import { s, sf } from '../../layout';
export default function SOSAlert() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { account } = useSession();
  return <IncidentDetails key={`${account}/${id}`} id={id} />;
}

function IncidentDetails({ id }: { id: string }) {
  const { api, data } = useSession();
  const [chatOpen, setChatOpen] = useState(false);
  const [incident, setIncident] = useState<SOSIncident | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emergencyNumber, setEmergencyNumber] = useState('112');
  const refresh = useRef<() => void>(() => {});
  const dial = useAction();

  useEffect(() => {
    const userId = data?.me.id;
    if (userId === undefined) return;
    let active = true;
    void readUserCountry(userId).then(code => {
      if (active) setEmergencyNumber(emergencyNumberForCountry(code));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [data?.me.id]);

  useFocusEffect(useCallback(() => {
    if (!api || !id) return;
    let focused = true;
    let pending = false;
    let resolved = false;
    async function load(manual = false) {
      if (!api || pending || !focused) return;
      pending = true;
      if (manual) setRefreshing(true);
      try {
        const latest = await api.sosIncident(id);
        if (focused) { setIncident(latest); setError(null); resolved = latest.status === 'resolved'; }
      } catch (failure) {
        if (!focused) return;
        setError(errorMessage(failure));
        if (failure instanceof ApiError && failure.status === 404) setIncident(null);
      } finally {
        pending = false;
        if (focused) setRefreshing(false);
      }
    }
    refresh.current = () => void load(true);
    void load();
    const timer = setInterval(() => { if (!resolved && AppState.currentState === 'active') void load(); }, 4000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void load(); });
    return () => {
      focused = false;
      refresh.current = () => {};
      clearInterval(timer);
      subscription.remove();
    };
  }, [api, id]));

  const active = incident?.status === 'active';
  const name = incident?.sender_name.trim() || 'Your emergency contact';
  const phone = incident?.sender_phone;
  const canMessage = Boolean(incident?.sender_id && data?.circles.some(c => c.members.some(m => m.user_id === incident.sender_id)));
  const close = () => router.canGoBack() ? router.back() : router.replace('/inbox');
  if (chatOpen && incident) {
    return <PersonalConversation thread={`dm:${incident.sender_id}`} title={name} subtitle="SOS · Direct message" avatarName={incident.sender_name || undefined} onBack={() => setChatOpen(false)} />;
  }
  return <Page onBack={close} headerTitle={incident ? undefined : 'SOS alert'}
    onRefresh={() => refresh.current()} refreshing={refreshing} contentStyle={styles.content}
    footer={incident ? <Dock>
      {active ? <View style={styles.dockActions}>
        {phone ? <Button label={`Call ${name}`} icon="call-outline" onPress={() => void dial.run(() => Linking.openURL(`tel:${phone}`))} /> : null}
        {canMessage ? <Button label={`Message ${name}`} icon="message-outline" variant="secondary" onPress={() => setChatOpen(true)} /> : null}
        <Button label={`Call ${emergencyNumber}`} icon="call-outline" variant="danger" style={styles.emergencyButton}
          onPress={() => void dial.run(() => Linking.openURL(`tel:${emergencyNumber}`))} />
      </View> : <Button label="Back to Inbox" onPress={() => router.replace('/inbox')} />}
    </Dock> : undefined}>
    <Notice text={error || dial.error} />
    {incident ? <>
      <View style={[styles.hero, !active && styles.resolvedHero]}>
        <View style={styles.identity}>
          <Avatar name={incident.sender_name || undefined} size={46} />
          <View style={[styles.badge, !active && styles.resolvedBadge]}>
            <Icon name={active ? 'warning-outline' : 'checkmark-circle-outline'} size={15} tint={active ? color.red : '#146353'} />
            <Strong style={active ? styles.badgeText : styles.resolvedText}>{active ? 'SOS ACTIVE' : 'SOS RESOLVED'}</Strong>
          </View>
        </View>
        <Title compact tint={active ? color.white : undefined}>{active ? `${name} sent an SOS` : `${name} marked safe`}</Title>
        <Quiet style={active ? styles.activeTime : undefined}>{active ? `Started ${incidentTime(incident.started_at)}` :
          incident.resolved_at ? `Resolved ${incidentTime(incident.resolved_at)}` : 'Incident closed'}</Quiet>
      </View>
      {active ? incident.location ? <>
        <PreviewMap points={[[incident.location.longitude, incident.location.latitude]]} accent="sos" />
        <SOSLocationDetails location={incident.location} />
      </> :
        <View style={styles.missingLocation}>
          <View style={styles.locationIcon}><Icon name="locate-outline" tint={color.muted} size={21} /></View>
          <View style={styles.detail}>
            <Strong>Location unavailable</Strong>
            <Quiet>Halo will show the location here once it receives a reading.</Quiet>
          </View>
        </View> : null}
      {active ? <View style={styles.guidance}>
        <Strong>What you can do</Strong>
        <Copy>{phone ? `Call ${name} to check if they can talk.` : `Try reaching ${name} using a number you already have.`} If they need emergency services, call 112.</Copy>
      </View> : null}
      <View style={styles.activity}>
        <Strong>Incident activity</Strong>
        <IncidentActivity incident={incident} />
      </View>
    </> : null}
  </Page>;
}

function incidentTime(iso: string) {
  const date = new Date(iso);
  const day = date.toDateString() === new Date().toDateString()
    ? '' : `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · `;
  return day + formatTime(iso);
}

function IncidentActivity({ incident }: { incident: SOSIncident }) {
  const events = [{ label: 'SOS started', time: incident.started_at, urgent: incident.status === 'active', resolved: false }];
  if (incident.location) events.push({ label: 'Location captured', time: incident.location.captured_at, urgent: false, resolved: false });
  if (incident.resolved_at) events.push({ label: 'Marked safe', time: incident.resolved_at, urgent: false, resolved: true });
  events.sort((first, next) => Date.parse(first.time) - Date.parse(next.time));
  return <View>{events.map((event, index) => <Activity key={event.label} {...event} hasNext={index < events.length - 1} />)}</View>;
}

function Activity({ label, time, hasNext, urgent, resolved }: {
  label: string; time: string; hasNext?: boolean; urgent?: boolean; resolved?: boolean;
}) {
  return <View style={styles.activityRow}>
    <View style={styles.activityTrack}>
      {hasNext ? <View style={styles.activityLine} /> : null}
      <View style={[styles.dot, urgent && styles.urgentDot, resolved && styles.resolvedDot]} />
    </View>
    <View style={styles.activityText}><Copy style={styles.eventLabel}>{label}</Copy><Quiet style={styles.eventTime}>{incidentTime(time)}</Quiet></View>
  </View>;
}

const styles = StyleSheet.create({
  content: { gap: s(13), paddingBottom: s(18) },
  dockActions: { gap: s(8) },
  hero: { backgroundColor: '#AE301D', borderRadius: s(20), paddingHorizontal: s(16), paddingVertical: s(15), gap: s(5) },
  activeTime: { color: '#FFF2EC' },
  resolvedHero: { backgroundColor: '#E8F3EB' },
  identity: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(8), marginBottom: s(5) },
  badge: { flexDirection: 'row', alignItems: 'center', gap: s(5), borderRadius: s(14), paddingHorizontal: s(9), paddingVertical: s(4), backgroundColor: '#FFF6F3' },
  resolvedBadge: { backgroundColor: '#F5FCF7' },
  badgeText: { fontSize: sf(10), lineHeight: sf(15), letterSpacing: 0.8, color: color.red },
  resolvedText: { fontSize: sf(10), lineHeight: sf(15), letterSpacing: 0.8, color: '#146353' },
  missingLocation: { flexDirection: 'row', alignItems: 'center', gap: s(10), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', borderRadius: s(17), padding: s(12) },
  locationIcon: { width: s(42), height: s(42), borderRadius: s(21), alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0E9F2' },
  detail: { flex: 1, minWidth: 0, gap: 2 },
  guidance: { paddingHorizontal: s(3), gap: s(3) },
  activity: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: color.line, paddingTop: s(12), gap: s(4) },
  activityRow: { flexDirection: 'row', gap: s(8), minHeight: s(34) },
  activityTrack: { width: s(13), alignItems: 'center', paddingTop: s(11) },
  activityLine: { position: 'absolute', width: 1, top: 14, bottom: -14, backgroundColor: color.line },
  dot: { width: s(7), height: s(7), borderRadius: s(4), backgroundColor: color.muted },
  urgentDot: { backgroundColor: color.red },
  resolvedDot: { backgroundColor: '#146353' },
  activityText: { minWidth: 0, flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: s(7) },
  eventLabel: { fontSize: sf(14) },
  eventTime: { fontSize: sf(12) },
  emergencyButton: { backgroundColor: '#AE301D' },
});
