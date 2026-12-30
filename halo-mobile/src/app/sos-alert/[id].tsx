import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, StyleSheet, View } from 'react-native';

import { ApiError, type SOSIncident, type SOSResponderStatus } from '../../api';
import { PersonalConversation } from '../../components/PersonalConversation';
import { PreviewMap } from '../../components/RealJourneyMap';
import { Avatar, Button, color, Copy, Dock, Icon, Notice, Page, Quiet, Strong, Title } from '../../components/ui';
import { hapticTap } from '../../haptics';
import { s, sf } from '../../layout';
import { errorMessage, formatTime, useAction, useSession } from '../../session';
import { copyTextSafely, responderStatusMeta, reverseGeocodeSOS, sosFreshness } from '../../sos-helpers';
import { emergencyNumberForCountry, readUserCountry } from '../../user-country';

const RESPONDER_OPTIONS: readonly { status: SOSResponderStatus; label: string }[] = [
  { status: 'calling', label: 'Calling you' },
  { status: 'on_my_way', label: 'On my way' },
];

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
  const [clock, setClock] = useState(Date.now);
  const [address, setAddress] = useState<{ key: string; full: string; short: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [respondingStatus, setRespondingStatus] = useState<SOSResponderStatus | null>(null);
  const markedSeenFor = useRef<string | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refresh = useRef<() => void>(() => {});
  const dial = useAction();

  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 5000);
    return () => {
      clearInterval(timer);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    };
  }, []);

  const currentUserId = data?.me.id;
  useEffect(() => {
    const userId = currentUserId;
    if (userId === undefined) return;
    let active = true;
    void readUserCountry(userId).then(code => {
      if (active) setEmergencyNumber(emergencyNumberForCountry(code));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [currentUserId]);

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
        if (focused) {
          setIncident(latest);
          setError(null);
          resolved = latest.status === 'resolved';
          if (
            latest.status === 'active' &&
            currentUserId !== undefined &&
            latest.sender_id !== currentUserId &&
            markedSeenFor.current !== latest.id &&
            !(latest.responses ?? []).some(r => r.user_id === currentUserId)
          ) {
            markedSeenFor.current = latest.id;
            void api.respondToSOS(latest.id, 'seen').then(updated => {
              if (focused) setIncident(updated);
            }).catch(() => undefined);
          }
        }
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
  }, [api, id, currentUserId]));

  const locLat = incident?.location?.latitude;
  const locLng = incident?.location?.longitude;
  useEffect(() => {
    if (locLat == null || locLng == null) return;
    const key = `${locLat.toFixed(4)},${locLng.toFixed(4)}`;
    let alive = true;
    void reverseGeocodeSOS(locLat, locLng).then(result => {
      if (alive && result) setAddress({ key, ...result });
    });
    return () => { alive = false; };
  }, [locLat, locLng]);

  const active = incident?.status === 'active';
  const name = incident?.sender_name.trim() || 'Your emergency contact';
  const phone = incident?.sender_phone;
  const isRecipient = Boolean(incident && data?.me.id !== undefined && incident.sender_id !== data.me.id);
  const myResponse = (incident?.responses ?? []).find(r => r.user_id === data?.me.id);
  const canMessage = Boolean(incident?.sender_id && data?.circles.some(c => c.members.some(m => m.user_id === incident.sender_id)));
  const close = () => router.canGoBack() ? router.back() : router.replace('/inbox');

  const sendStatus = (status: SOSResponderStatus) => {
    if (!api || !incident || !active || respondingStatus) return;
    hapticTap();
    setRespondingStatus(status);
    setError(null);
    void api.respondToSOS(incident.id, status)
      .then(updated => setIncident(updated))
      .catch(failure => setError(errorMessage(failure)))
      .finally(() => setRespondingStatus(null));
  };

  if (chatOpen && incident) {
    return <PersonalConversation thread={`dm:${incident.sender_id}`} title={name} subtitle="SOS · Direct message" avatarName={incident.sender_name || undefined} onBack={() => setChatOpen(false)} />;
  }

  const loc = incident?.location;
  const locKey = loc ? `${loc.latitude.toFixed(4)},${loc.longitude.toFixed(4)}` : '';
  const activeAddress = loc && address?.key === locKey ? address : null;
  const freshness = sosFreshness(loc?.captured_at, clock);
  const openMaps = () => {
    if (!loc) return;
    void dial.run(() => Linking.openURL(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${loc.latitude},${loc.longitude}`)}`,
    ));
  };
  const copyAddress = async () => {
    if (!loc) return;
    const text = activeAddress
      ? `${activeAddress.full} (${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)})`
      : `${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}`;
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
    } else {
      setError('Couldn’t copy address on this device.');
    }
  };

  return (
    <Page
      onBack={close}
      headerTitle="SOS alert"
      onRefresh={() => refresh.current()}
      refreshing={refreshing}
      contentStyle={styles.content}
      footer={incident ? (
        <Dock>
          {active ? (
            <View style={styles.dockActions}>
              {phone ? (
                <Button
                  label={`Call ${name}`}
                  icon="call-outline"
                  onPress={() => {
                    if (isRecipient && myResponse?.status !== 'on_my_way') sendStatus('calling');
                    void dial.run(() => Linking.openURL(`tel:${phone}`));
                  }}
                />
              ) : null}
              {canMessage ? (
                <Button label={`Message ${name}`} icon="message-outline" variant="secondary" onPress={() => setChatOpen(true)} />
              ) : null}
              <Button
                label={`Call ${emergencyNumber}`}
                icon="call-outline"
                variant="danger"
                style={styles.emergencyButton}
                onPress={() => void dial.run(() => Linking.openURL(`tel:${emergencyNumber}`))}
              />
            </View>
          ) : (
            <Button label="Back to Inbox" onPress={() => router.replace('/inbox')} />
          )}
        </Dock>
      ) : undefined}
    >
      <Notice text={error || dial.error} />
      {incident ? (
        <>
          <View style={[styles.hero, !active && styles.resolvedHero]}>
            <View style={styles.identity}>
              <Avatar name={incident.sender_name || undefined} size={46} />
              <View style={[styles.badge, !active && styles.resolvedBadge]}>
                <Icon name={active ? 'warning-outline' : 'checkmark-circle-outline'} size={15} tint={active ? color.red : '#146353'} />
                <Strong style={active ? styles.badgeText : styles.resolvedText}>
                  {active ? 'SOS ACTIVE' : 'SOS RESOLVED'}
                </Strong>
              </View>
            </View>
            <Title compact tint={active ? color.white : undefined}>
              {active ? `${name} sent an SOS` : `${name} marked safe`}
            </Title>
            <Quiet style={active ? styles.activeTime : undefined}>
              {active
                ? `Started ${incidentTime(incident.started_at)}`
                : incident.resolved_at
                  ? `Resolved ${incidentTime(incident.resolved_at)}`
                  : 'Incident closed'}
            </Quiet>
          </View>

          {active && isRecipient ? (
            <View style={styles.respondCard}>
              <View style={styles.respondHeader}>
                <Strong style={styles.respondHeading}>Let {name} know</Strong>
                {myResponse ? (
                  <Quiet style={styles.respondSaved}>{responderStatusMeta(myResponse.status).label}</Quiet>
                ) : null}
              </View>
              <View style={styles.respondRow}>
                {RESPONDER_OPTIONS.map(option => {
                  const selected = myResponse?.status === option.status;
                  return (
                    <Pressable
                      key={option.status}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      disabled={Boolean(respondingStatus)}
                      onPress={() => sendStatus(option.status)}
                      style={({ pressed }) => [
                        styles.respondPill,
                        selected && styles.respondPillEmerald,
                        pressed && { opacity: 0.78 },
                      ]}
                    >
                      <Strong style={selected ? styles.respondTextOn : styles.respondText}>
                        {option.label}
                      </Strong>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {active ? (
            loc ? (
              <View style={styles.locCard}>
                <PreviewMap
                  points={[[loc.longitude, loc.latitude]]}
                  accent="sos"
                  height={s(196)}
                  embedded
                  accuracyMeters={loc.accuracy}
                />
                <View style={styles.locBody}>
                  <View style={styles.locHeaderRow}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void copyAddress()}
                      style={({ pressed }) => [styles.detail, pressed && { opacity: 0.75 }]}
                    >
                      <View style={styles.addressLine}>
                        <Strong numberOfLines={1} style={styles.addressText}>
                          {copied
                            ? 'Address copied'
                            : activeAddress
                              ? activeAddress.full
                              : `${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}`}
                        </Strong>
                        <Icon name={copied ? 'checkmark' : 'copy-outline'} size={14} tint={copied ? '#146353' : color.muted} />
                      </View>
                      <Quiet style={styles.metaText}>
                        Captured {incidentTime(loc.captured_at)}{loc.accuracy != null ? ` · ±${Math.ceil(loc.accuracy)} m` : ''}
                      </Quiet>
                    </Pressable>
                    <View style={[styles.freshChip, freshness.tone === 'stale' ? styles.freshStale : styles.freshLive]}>
                      <View style={[styles.freshDot, freshness.tone === 'stale' ? styles.freshDotStale : freshness.tone === 'recent' ? styles.freshDotRecent : styles.freshDotLive]} />
                      <Strong style={freshness.tone === 'stale' ? styles.freshTextStale : styles.freshTextLive}>
                        {freshness.label}
                      </Strong>
                    </View>
                  </View>
                  <Pressable accessibilityRole="button" onPress={openMaps} style={({ pressed }) => [styles.mapsBtn, pressed && { opacity: 0.78 }]}>
                    <Icon name="directions-outline" size={16} tint={color.violet} />
                    <Strong style={styles.mapsBtnText}>Open in Maps</Strong>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={styles.missingLocation}>
                <View style={styles.locationIcon}><Icon name="locate-outline" tint={color.muted} size={21} /></View>
                <View style={styles.detail}>
                  <Strong>Location unavailable</Strong>
                  <Quiet>Halo will show the location here once it receives a reading.</Quiet>
                </View>
              </View>
            )
          ) : null}

          {active ? (
            <View style={styles.guidance}>
              <Strong>What you can do</Strong>
              <Copy>
                {phone ? `Call ${name} to check if they can talk.` : `Try reaching ${name} using a number you already have.`} If they need emergency services, call {emergencyNumber}.
              </Copy>
            </View>
          ) : null}

          <View style={styles.activity}>
            <Strong>Incident activity</Strong>
            <IncidentActivity incident={incident} />
          </View>
        </>
      ) : null}
    </Page>
  );
}

function incidentTime(iso: string) {
  const date = new Date(iso);
  const day = date.toDateString() === new Date().toDateString()
    ? '' : `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · `;
  return day + formatTime(iso);
}

function IncidentActivity({ incident }: { incident: SOSIncident }) {
  const events: { key: string; label: string; time: string; urgent?: boolean; resolved?: boolean }[] = [
    { key: 'start', label: 'SOS started', time: incident.started_at, urgent: incident.status === 'active' },
  ];
  if (incident.location) {
    events.push({ key: 'loc', label: 'Location captured', time: incident.location.captured_at });
  }
  for (const resp of incident.responses ?? []) {
    const meta = responderStatusMeta(resp.status);
    events.push({
      key: `resp-${resp.user_id}`,
      label: `${resp.name || 'Contact'} · ${meta.label}`,
      time: resp.updated_at,
      resolved: resp.status === 'calling' || resp.status === 'on_my_way',
    });
  }
  if (incident.resolved_at) {
    events.push({ key: 'resolved', label: 'Marked safe', time: incident.resolved_at, resolved: true });
  }
  events.sort((first, next) => Date.parse(first.time) - Date.parse(next.time));
  return (
    <View>
      {events.map((event, index) => (
        <Activity key={event.key} label={event.label} time={event.time} urgent={event.urgent} resolved={event.resolved} hasNext={index < events.length - 1} />
      ))}
    </View>
  );
}

function Activity({ label, time, hasNext, urgent, resolved }: {
  label: string; time: string; hasNext?: boolean; urgent?: boolean; resolved?: boolean;
}) {
  return (
    <View style={styles.activityRow}>
      <View style={styles.activityTrack}>
        {hasNext ? <View style={styles.activityLine} /> : null}
        <View style={[styles.dot, urgent && styles.urgentDot, resolved && styles.resolvedDot]} />
      </View>
      <View style={styles.activityText}>
        <Copy style={styles.eventLabel}>{label}</Copy>
        <Quiet style={styles.eventTime}>{incidentTime(time)}</Quiet>
      </View>
    </View>
  );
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
  respondCard: { backgroundColor: '#FFFCFA', borderRadius: s(18), borderWidth: 1, borderColor: color.line, padding: s(13), gap: s(10) },
  respondHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  respondHeading: { fontSize: sf(14), color: color.ink },
  respondSaved: { fontSize: sf(12), color: color.muted },
  respondRow: { flexDirection: 'row', gap: s(7) },
  respondPill: { flex: 1, minHeight: s(42), borderRadius: s(12), borderWidth: 1, borderColor: color.line, backgroundColor: '#F7F3F8', alignItems: 'center', justifyContent: 'center', paddingHorizontal: s(6) },
  respondPillEmerald: { backgroundColor: '#167262', borderColor: '#167262' },
  respondText: { fontSize: sf(12.5), color: color.ink },
  respondTextOn: { fontSize: sf(12.5), color: color.white },
  locCard: { backgroundColor: '#FFFCFA', borderRadius: s(20), borderWidth: 1, borderColor: color.line, overflow: 'hidden' },
  locBody: { padding: s(13), gap: s(10) },
  locHeaderRow: { flexDirection: 'row', alignItems: 'flex-start', gap: s(8) },
  addressLine: { flexDirection: 'row', alignItems: 'center', gap: s(6) },
  addressText: { flexShrink: 1, fontSize: sf(14.5), lineHeight: sf(19), color: color.ink },
  metaText: { fontSize: sf(12), lineHeight: sf(16), color: color.muted, fontVariant: ['tabular-nums'] },
  freshChip: { flexDirection: 'row', alignItems: 'center', gap: s(5), paddingHorizontal: s(8), paddingVertical: s(4), borderRadius: 999, flexShrink: 0 },
  freshLive: { backgroundColor: '#E3F4EE', borderWidth: 1, borderColor: '#B8E0D4' },
  freshStale: { backgroundColor: '#FFF0D7', borderWidth: 1, borderColor: '#F0D39E' },
  freshDot: { width: 6, height: 6, borderRadius: 3 },
  freshDotLive: { backgroundColor: '#167262' },
  freshDotRecent: { backgroundColor: '#8F7E99' },
  freshDotStale: { backgroundColor: '#D9822B' },
  freshTextLive: { fontSize: sf(10.5), color: '#146353', fontVariant: ['tabular-nums'] },
  freshTextStale: { fontSize: sf(10.5), color: '#8B4D09', fontVariant: ['tabular-nums'] },
  mapsBtn: { minHeight: s(42), borderRadius: s(12), borderWidth: 1, borderColor: '#C9B7F1', backgroundColor: '#F4EEFD', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(7) },
  mapsBtnText: { color: color.violet, fontSize: sf(13.5) },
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
