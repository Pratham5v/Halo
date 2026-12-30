import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';

import { trackEvent } from '../analytics';
import { cancelCheckinReminder } from '../checkin-notifications';
import { hapticSuccess } from '../haptics';
import { ApiError, type Journey as TripJourney } from '../api';
import { JourneyMap } from '../components/RouteArt';
import { Avatar, AvatarStack, Button, color, Copy, Disclosure, Dock, Icon, Loading, Notice, Page, Quiet, Row, Section, Status, Strong, Title } from '../components/ui';
import { errorMessage, formatTime, useAction, useSession } from '../session';
import { PreviewMap } from '../components/RealJourneyMap';
import { directions } from '../directions';
import { LocationSettingsError, reconcileLocation, startSharing, stopSharing } from '../live-location';
import { HomeSafe } from './HomeSafe';
import { LiveJourney } from './LiveJourney';

import { s, sf } from '../layout';
type Mode = 'trip' | 'eta' | 'follow-up' | 'cancel';
const eventLabels: Record<string, string> = {
  departed: 'Departure shared', eta_updated: 'ETA updated', arrived: 'Arrival recorded',
  overdue: 'Overdue update shared', cancelled: 'Journey cancelled', contact_attempt: 'Contact attempt recorded',
  follow_up_requested: 'Follow-up requested', follow_up_accepted: 'Follow-up accepted',
};

export default function JourneyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { account } = useSession();
  return <JourneyContent id={id} key={`${account ?? ''}/${id ?? ''}`} />;
}

function JourneyContent({ id }: { id?: string }) {
  const { account, api, data, profileName, profileAvatar, refresh, error: sessionError } = useSession();
  const action = useAction();
  const [journey, setJourney] = useState<TripJourney | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('trip');
  const [extra, setExtra] = useState(15);
  const [recipient, setRecipient] = useState<number | null>(null);

  const sequence = useRef(0);
  const openSOS = useCallback(() => router.push('/sos'), []);

  const viewerId = data?.me.id;
  const load = useCallback(async () => {
    if (!id || !api) return;
    const current = ++sequence.current;
    try {
      const next = await api.journey(id);
      if (current === sequence.current) {
        setJourney(next);
        if (account && next.sender_id === viewerId) void reconcileLocation(account, next).catch(() => undefined);
        setLastSyncedAt(new Date().toISOString());
        setFailure(null);
      }
    } catch (error) {
      if (current === sequence.current) {
        setFailure(errorMessage(error));
        if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404)) {
          setJourney(null);
          setLastSyncedAt(null);
        }
      }
    }
  }, [api, id, account, viewerId]);

  useEffect(() => {
    const initial = setTimeout(() => void load(), 0);
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void load();
    }, 10_000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load();
    });
    return () => { sequence.current += 1; clearTimeout(initial); clearInterval(interval); subscription.remove(); };
  }, [load]);

  useEffect(() => {
    if (mode === 'trip' || Platform.OS !== 'android') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setMode('trip');
      return true;
    });
    return () => back.remove();
  }, [mode]);

  const leave = () => router.canGoBack() ? router.back() : router.replace('/');
  const changeMode = (next: Mode) => { setMode(next); action.clear(); };
  if (!api || !id || !journey || !data) {
    return (
      <Page onBack={leave} headerTitle="Journey">
        {!api || !id ? <Copy>Open a journey from your Daybook or Inbox.</Copy> :
          failure || sessionError ? <Notice text={failure ?? sessionError} onRetry={() => { void load(); void refresh(); }} /> : <Loading />}
      </Page>
    );
  }

  const trip = journey;
  const owner = trip.sender_id === data.me.id;
  const sender = trip.sender_name || 'Your circle member';
  const first = sender.split(' ')[0];
  const open = trip.status === 'active' || trip.status === 'overdue';
  const active = trip.status === 'active';
  const overdue = trip.status === 'overdue';
  const arrival = trip.status === 'arrived';
  const follow = trip.follow_up;
  const recipients = trip.recipients.map(member => member.name || 'Circle member');
  const sharedWith = recipients.length > 1 ? `${recipients.slice(0, -1).join(', ')} and ${recipients.at(-1)}` : recipients[0] ?? trip.circle_name;
  const expected = formatTime(trip.expected_arrival_at);
  const quick = Boolean(trip.is_checkin);
  const goingHome = !quick && (!trip.saved_trip || trip.saved_trip.destination_label.toLowerCase() === 'home');
  if (owner && arrival) {
    return <HomeSafe trip={trip} onDone={() => router.dismissTo('/')} />;
  }
  const routeShared = trip.sharing_mode === 'demo_route';
  const eligible = trip.recipients.filter(member => member.id !== data.me.id);
  const attempts = trip.events.filter(event => event.kind === 'contact_attempt')
    .sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at));
  const attempted = attempts.some(event => event.actor_id === data.me.id);
  const visibleFollowUp = follow && follow.status !== 'resolved' ? follow : null;
  const selected = eligible.find(member => member.id === recipient) ?? eligible[0];
  const callNumber = trip.call_number;
  const canDial = Boolean(callNumber) && Platform.OS !== 'web';
  const recordingAttempt = mode === 'follow-up' && !visibleFollowUp && Boolean(selected);
  const acceptingFollowUp = visibleFollowUp?.status === 'requested' && visibleFollowUp.assignee_id === data.me.id;
  const lastJourneyUpdate = trip.events.filter(event => event.kind === 'departed' || event.kind === 'eta_updated')
    .sort((a, b) => Date.parse(b.recorded_at) - Date.parse(a.recorded_at))[0];
  const lastUpdated = formatTime(lastJourneyUpdate?.recorded_at ?? trip.started_at);
  const activity = trip.events.filter(event => !arrival || event.kind !== 'arrived')
    .sort((a, b) => Date.parse(b.recorded_at) - Date.parse(a.recorded_at)).slice(0, 6);
  const activityRows = activity.map(event => (
    <Row key={event.id} title={eventLabels[event.kind] ?? 'Journey updated'} trailing={<Quiet>{formatTime(event.recorded_at)}</Quiet>} />
  ));
  const handler = (task: () => Promise<unknown>, next: Mode = 'trip') => void action.run(async () => {
    await task();
    setMode(next);
    await load();
    void refresh();
  });

  const error = <Notice text={action.error} />;
  const syncNotice = failure ? <Notice text={`Couldn’t refresh this journey. ${lastSyncedAt ? `Last synced at ${formatTime(lastSyncedAt)}.` : ''}`} onRetry={() => void load()} /> : null;
  const pageProps = {
    onBack: mode === 'trip' ? leave : () => changeMode('trip'),
    headerTitle: !owner ? (trip.circle_name || 'Trip update') : undefined,
    onSos: owner ? openSOS : undefined,
    profile: owner ? undefined : profileName,
    profileAvatar: owner ? undefined : profileAvatar,
    profileIconOnly: !owner,
  };

  if (mode === 'eta' && owner && active) {
    const nextEta = new Date(Date.parse(trip.expected_arrival_at) + extra * 60_000).toISOString();
    const nextAlert = new Date(Date.parse(trip.alert_at) + extra * 60_000).toISOString();
    return (
      <Page {...pageProps} footer={<Dock>{error}<Button label="Update ETA" onPress={() => handler(() => api.eta(trip.id, nextEta))} busy={action.busy} /></Dock>}>
        <Title>{quick ? 'Need more time?' : 'Running late?'}</Title>
        <Copy>{quick ? 'Update your check-in time.' : 'Update your arrival time.'}</Copy>
        <View style={styles.etaCompare}>
          <Quiet>{expected}</Quiet><Icon name="arrow-forward" tint={color.muted} /><Strong style={styles.newTime}>{formatTime(nextEta)}</Strong>
        </View>
        <View style={styles.options}>
          {[5, 15, 30].map(minutes => (
            <Pressable key={minutes} accessibilityRole="button" aria-selected={minutes === extra}
              onPress={() => setExtra(minutes)} style={[styles.option, minutes === extra && styles.optionSelected]}>
              <Strong style={{ color: minutes === extra ? color.white : color.ink }}>+{minutes} min</Strong>
            </Pressable>
          ))}
        </View>
        <View style={styles.people}>
          <AvatarStack names={recipients} />
          <View style={styles.personCopy}><Strong>{trip.circle_name} will get your {quick ? 'new check-in time' : 'new ETA'} in Halo</Strong><Quiet>Missed check-in moves to {formatTime(nextAlert)}.</Quiet></View>
        </View>
        {syncNotice}
        <Button label="Back to journey" variant="link" onPress={() => changeMode('trip')} />
      </Page>
    );
  }

  if (mode === 'cancel' && owner && open) {
    return (
      <Page {...pageProps}>
        <Title>Cancel this journey?</Title>
        <Copy>{trip.circle_name} will get a cancellation update in Halo. This ends the check-in deadline.</Copy>
        {syncNotice}
        {error}
        <Button label="Cancel journey" variant="danger" busy={action.busy} onPress={() => handler(() => api.cancel(trip.id))} />
        <Button label="Keep journey active" variant="secondary" onPress={() => changeMode('trip')} />
      </Page>
    );
  }

  const tripDetails = (
    <Disclosure title="Trip details" icon="time-outline">
      {active && trip.travel_mode ? <Row title="Travel mode" detail={trip.travel_mode[0].toUpperCase() + trip.travel_mode.slice(1)}
        trailing={trip.vehicle_plate ? <Quiet>{trip.vehicle_plate}</Quiet> : null} /> : null}
      <Button label="Cancel journey" variant="link" style={styles.quietAction} onPress={() => changeMode('cancel')} />
      {activityRows}
    </Disclosure>
  );

  if (owner && active && trip.saved_trip) {
    return (
      <LiveJourney trip={trip} names={recipients} sharedWith={sharedWith}
        goingHome={goingHome} busy={action.busy} onBack={leave} onSos={openSOS}
        onLate={() => changeMode('eta')} onArrive={() => handler(async () => {
          const next = await api.arrive(trip.id);
          void cancelCheckinReminder(trip.id);
          hapticSuccess();
          trackEvent('journey_arrived', { is_checkin: Boolean(trip.is_checkin) });
          return next;
        })} onRefresh={() => void load()} error={error}>
        {syncNotice}
        <SharingControl trip={trip} reload={load} />
        {tripDetails}
      </LiveJourney>
    );
  }

  const senderAction = owner && open ? (
    <>
      <Button label="I’m safe" icon="checkmark" onPress={() => handler(async () => {
        const next = await api.arrive(trip.id);
        void cancelCheckinReminder(trip.id);
        hapticSuccess();
        trackEvent('journey_arrived', { is_checkin: Boolean(trip.is_checkin) });
        return next;
      })} busy={action.busy} />
      {active ? <Button label={quick ? 'Add time' : 'Running late?'} variant="link" onPress={() => changeMode('eta')} /> : null}
    </>
  ) : null;
  const hasRecipientAction = acceptingFollowUp || canDial || !attempted || (!visibleFollowUp && selected);
  const recipientActions = !owner && overdue && hasRecipientAction ? (
    <View style={styles.actions}>
      {recordingAttempt && selected ? (
        <Button label={`Ask ${selected.name || 'them'} to check`} busy={action.busy} onPress={() => handler(() => api.ask(trip.id, selected.id))} />
      ) : (
        <>
          {acceptingFollowUp ? <Button label="I’ll check on them" icon="checkmark" busy={action.busy} onPress={() => handler(() => api.acceptFollowUp(visibleFollowUp.id))} /> : null}
          {canDial && callNumber ? <Button label={`Call ${first}`} variant={visibleFollowUp ? 'secondary' : 'danger'} icon="call-outline" disabled={action.busy} onPress={() => void action.run(async () => {
            try { await Linking.openURL(`tel:${callNumber}`); }
            catch { throw new Error('Couldn’t open your phone app. You can call using the number above.'); }
          })} /> : null}
          {!attempted ? <Button label={`Couldn’t reach ${first}`} variant={canDial || acceptingFollowUp ? 'secondary' : 'primary'} busy={action.busy} onPress={() => handler(() => api.contactAttempt(trip.id), eligible.length && !visibleFollowUp ? 'follow-up' : 'trip')} />
            : !visibleFollowUp && selected ? <Button label="Ask someone to check" variant={canDial ? 'secondary' : 'primary'} onPress={() => changeMode('follow-up')} /> : null}
        </>
      )}
    </View>
  ) : null;
  const doneAction = !open ? <Button label="Done" icon={arrival ? 'checkmark' : undefined}
    onPress={owner ? () => router.dismissTo('/') : leave} /> : null;
  const footer = senderAction ?? recipientActions ?? doneAction;

  return (
    <Page {...pageProps} onRefresh={() => void load()} footer={footer ? <Dock>{error}{footer}</Dock> : null}>
      {syncNotice}
      {owner && open ? (
        <>
          {overdue ? <>
            <Strong style={{ color: color.red }}>Check-in overdue</Strong>
            <Title>Time to check in.</Title>
            <Status label="Overdue update posted in Halo" detail="You can still check in and share your arrival." icon="warning-outline" urgent />
          </> : <Title time={expected}>{quick ? 'Check in by ' : 'Arriving by '}</Title>}
          {quick && trip.note ? <Copy>{trip.note}</Copy> : null}
          <View style={[styles.people, styles.sharingBand]}><AvatarStack names={recipients} /><View style={styles.personCopy}>
            <Strong>Sharing with {trip.circle_name}</Strong>
            <Quiet>{routeShared && active ? `${sharedWith} can view the demo route.`
              : routeShared ? 'Demo route sharing ended when the trip went overdue.' : 'Trip updates only · Live location off'}</Quiet>
          </View></View>
          {active ? <Quiet>Halo alerts {trip.circle_name} if you miss the <Strong>{formatTime(trip.alert_at)}</Strong> check-in deadline.</Quiet> : null}
          {tripDetails}
        </>
      ) : arrival ? (
        <>
          <Title>{quick ? (owner ? 'Checked in safe.' : `${first} checked in safe.`) : owner ? 'Arrived safely.' : `${first} arrived safely.`}</Title>
          <Copy>{formatTime(trip.closed_at ?? trip.updated_at)}{owner ? ` · ${trip.circle_name} notified in Halo` : ''}</Copy>
          <View style={styles.arrivalBand}>
            <View style={styles.arrivalCheck}><Icon name="checkmark" tint={color.violet} size={24} /></View>
            <View style={styles.personCopy}>
              <Strong>{quick ? 'Check-in confirmed' : 'Arrival confirmed'}</Strong>
              <Quiet>{trip.had_live_sharing ? 'Live sharing ended.' : routeShared ? 'Demo route sharing ended.' : 'Live location stayed off.'}</Quiet>
            </View>
          </View>
          {owner && recipients.length ? <View style={styles.people}>
            <AvatarStack names={recipients} /><View style={styles.personCopy}><Strong>{sharedWith}</Strong><Quiet>Arrival update posted in Halo.</Quiet></View>
          </View> : null}
        </>
      ) : trip.status === 'cancelled' ? (
        <>
          <Title>Journey cancelled.</Title>
          <Copy>The check-in deadline has ended.</Copy>
        </>
      ) : overdue ? (
        <>
          <Strong style={{ color: color.red }}>Check-in overdue</Strong>
          <Title>{first} hasn’t checked in.</Title>
          <Copy>{quick ? 'Check-in due' : 'Expected by'} {expected}</Copy>
          {quick && trip.note ? <Copy>{trip.note}</Copy> : null}
          {attempts.length || visibleFollowUp ? (
            <Section title="Circle response">
              <View style={styles.timeline}>
                {attempts.map(event => {
                  const name = trip.recipients.find(member => member.id === event.actor_id)?.name;
                  return <Row key={event.id} leading={<Avatar name={name} />} title={`${name || 'A circle member'} couldn’t reach ${first}`} detail={formatTime(event.recorded_at)} />;
                })}
                {visibleFollowUp ? <View style={styles.followCard}>
                  <Avatar name={visibleFollowUp.assignee_name} />
                  <View style={styles.personCopy}>
                    <Strong>{visibleFollowUp.status === 'accepted' ? `${visibleFollowUp.assignee_name} is following up` : `Waiting for ${visibleFollowUp.assignee_name}`}</Strong>
                    <Quiet>{visibleFollowUp.accepted_at ? `Accepted at ${formatTime(visibleFollowUp.accepted_at)}` : `Request posted in Halo at ${formatTime(visibleFollowUp.requested_at)}`}</Quiet>
                  </View>
                </View> : null}
              </View>
              <Quiet>Waiting for {first} to check in.</Quiet>
            </Section>
          ) : null}
          {recordingAttempt ? (
            <Section title="Who can check?">
              {eligible.map(member => (
                <Row key={member.id} title={member.name || 'Circle member'} detail={trip.circle_name} leading={<Avatar name={member.name} />}
                  selected={selected?.id === member.id} trailing={<Icon name={selected?.id === member.id ? 'radio-button-on' : 'radio-button-off'} tint={color.violet} />}
                  onPress={() => setRecipient(member.id)} />
              ))}
              <Button label="Back to alert" variant="link" onPress={() => changeMode('trip')} />
            </Section>
          ) : null}
          <Row leading={<Avatar name={sender} />} title={`Last update · ${lastUpdated}`} detail={quick ? `${first} started a check-in.` : `${first} was on their way.`} />
          <View style={styles.confirmation}><Icon name="lock-closed-outline" size={16} tint={color.muted} /><Quiet>{routeShared ? 'Demo route sharing has ended.' : 'Live location is off.'}</Quiet></View>
          {callNumber ? <Quiet selectable>{canDial ? 'Shared number' : 'Call from your phone'} · {callNumber}</Quiet>
            : <Quiet>{first} hasn’t shared a number in Halo. Call from your contacts if you have it.</Quiet>}
          {!footer ? error : null}
        </>
      ) : (
        <CircleTripView trip={trip} sender={sender} expected={expected} lastUpdated={lastUpdated} />
      )}
      {activity.length && !(owner && open) && !overdue ? (
        <Disclosure title={arrival ? 'Earlier on this trip' : 'Activity'} icon="time-outline">
          {activityRows}
        </Disclosure>
      ) : null}
    </Page>
  );
}

function CircleTripView({ trip, sender, expected, lastUpdated }: {
  trip: TripJourney; sender: string; expected: string; lastUpdated: string;
}) {
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    if (trip.status !== 'active') return;
    const timer = setInterval(() => setClock(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [trip.status]);
  const first = sender.split(' ')[0];
  const quick = Boolean(trip.is_checkin);
  const route = trip.route_labels;
  const startMs = Date.parse(trip.started_at);
  const etaMs = Date.parse(trip.expected_arrival_at);
  const alertMs = Date.parse(trip.alert_at);
  const open = trip.status === 'active' || trip.status === 'overdue';
  const overdue = trip.status === 'overdue' || (open && clock >= alertMs);
  const grace = !overdue && open && clock >= etaMs;
  const minsLeft = Math.max(0, Math.ceil((etaMs - clock) / 60_000));
  const elapsedPct = Math.max(0, Math.min(1, (clock - startMs) / Math.max(1, etaMs - startMs)));
  const statusText = overdue ? 'Overdue' : grace ? 'Grace period' : quick ? 'Check-in active' : 'On the way';
  const statusTone = overdue
    ? { bg: color.rose, ink: color.red }
    : grace
      ? { bg: '#FFF0D7', ink: '#8B4D09' }
      : { bg: color.lilac, ink: color.lilacText };
  const openChat = () => {
    router.push({
      pathname: '/conversation',
      params: {
        thread: `dm:${trip.sender_id}`,
        title: sender,
        subtitle: trip.circle_name || 'Halo chat',
        avatarName: sender,
      },
    });
  };
  const callSender = () => {
    if (!trip.call_number) return;
    void Linking.openURL(`tel:${trip.call_number}`).catch(() => undefined);
  };

  return <View style={receiverStyles.wrap}>
    {/* Identity + status + ETA hero */}
    <View style={receiverStyles.heroCard}>
      <View style={receiverStyles.heroTop}>
        <Avatar name={sender} size={46} />
        <View style={receiverStyles.heroWho}>
          <Strong numberOfLines={1} style={receiverStyles.heroName}>{first} is {quick ? 'checking in' : 'on the way'}</Strong>
          <Quiet numberOfLines={1} style={receiverStyles.heroUpdated}>Last update · {lastUpdated}</Quiet>
        </View>
        <View style={[receiverStyles.statusPill, { backgroundColor: statusTone.bg }]}>
          <Strong style={{ fontSize: sf(11.5), color: statusTone.ink }}>{statusText}</Strong>
        </View>
      </View>

      <View style={receiverStyles.etaRow}>
        <View>
          <Quiet style={receiverStyles.etaEyebrow}>{quick ? 'Check-in by' : 'Expected arrival'}</Quiet>
          <Title compact time={expected}>{''}</Title>
        </View>
        {open && !overdue && !grace ? (
          <View style={receiverStyles.countdownBadge}>
            <Strong style={receiverStyles.countdownText}>{minsLeft} min left</Strong>
          </View>
        ) : null}
      </View>
      {quick && trip.note ? <Quiet style={receiverStyles.note}>“{trip.note}”</Quiet> : null}
    </View>

    {/* Map or clean honest timeline card */}
    {trip.live_recipients.length && clock < alertMs ? (
      <LivePosition clock={clock} trip={trip} expected={expected} />
    ) : trip.uses_real_places && trip.sender_destination ? (
      <View style={{ gap: 6 }}>
        <PreviewMap points={[[trip.sender_destination.longitude, trip.sender_destination.latitude]]} />
        <Quiet>Destination · {trip.sender_destination.name}</Quiet>
      </View>
    ) : route ? (
      <JourneyMap origin={route.origin_label} destination={route.destination_label} progress={0} />
    ) : (
      <View style={receiverStyles.timelineCard}>
        <View style={receiverStyles.track}>
          <View style={receiverStyles.trackBg} />
          <View style={[receiverStyles.trackFill, { width: `${Math.round(elapsedPct * 100)}%` }]} />
          <View style={[receiverStyles.trackDotStart]} />
          <View style={[receiverStyles.trackDotEnd]} />
          {open && elapsedPct > 0.04 && elapsedPct < 0.96 ? (
            <View style={[receiverStyles.trackDotNow, { left: `${Math.round(elapsedPct * 100)}%` }]} />
          ) : null}
        </View>
        <View style={receiverStyles.timesRow}>
          <View style={receiverStyles.timeCol}>
            <Quiet style={receiverStyles.timeLabel}>Left</Quiet>
            <Strong style={receiverStyles.timeVal}>{formatTime(trip.started_at)}</Strong>
          </View>
          <View style={[receiverStyles.timeCol, { alignItems: 'center' }]}>
            <Quiet style={receiverStyles.timeLabel}>{quick ? 'Check-in' : 'Expected'}</Quiet>
            <Strong style={receiverStyles.timeVal}>{expected}</Strong>
          </View>
          <View style={[receiverStyles.timeCol, { alignItems: 'flex-end' }]}>
            <Quiet style={receiverStyles.timeLabel}>Alerts at</Quiet>
            <Strong style={{ ...receiverStyles.timeVal, color: '#8B4D09' }}>{formatTime(trip.alert_at)}</Strong>
          </View>
        </View>
      </View>
    )}

    {/* Subtle privacy strip */}
    <View style={receiverStyles.privacyStrip}>
      <Icon name="lock-closed-outline" size={14} tint={color.muted} />
      <Quiet style={receiverStyles.privacyText}>
        Trip updates only · live location is off
      </Quiet>
    </View>

    {/* Real care actions */}
    <View style={receiverStyles.actionRow}>
      <Pressable
        accessibilityRole="button"
        onPress={openChat}
        style={({ pressed }) => [receiverStyles.actionBtn, pressed && { opacity: 0.78 }]}
      >
        <Icon name="message-outline" size={18} tint={color.violet} />
        <Strong style={receiverStyles.actionText}>Message {first}</Strong>
      </Pressable>
      {trip.call_number && Platform.OS !== 'web' ? (
        <Pressable
          accessibilityRole="button"
          onPress={callSender}
          style={({ pressed }) => [receiverStyles.actionBtn, receiverStyles.callBtn, pressed && { opacity: 0.78 }]}
        >
          <Icon name="call-outline" size={18} tint={color.white} />
          <Strong style={receiverStyles.callText}>Call {first}</Strong>
        </Pressable>
      ) : null}
    </View>
  </View>;
}

const receiverStyles = StyleSheet.create({
  wrap: { gap: s(12) },
  heroCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(20),
    paddingHorizontal: s(16),
    paddingVertical: s(15),
    gap: s(12),
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: s(10) },
  heroWho: { flex: 1, minWidth: 0, gap: 1 },
  heroName: { fontSize: sf(16), lineHeight: sf(21), color: color.ink },
  heroUpdated: { fontSize: sf(12), lineHeight: sf(16), color: color.muted },
  statusPill: { paddingHorizontal: s(10), paddingVertical: s(5), borderRadius: 999 },
  etaRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: s(10),
    paddingTop: s(2),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  etaEyebrow: { fontSize: sf(11.5), lineHeight: sf(15), color: color.muted, marginBottom: 2 },
  countdownBadge: {
    backgroundColor: color.lilac,
    paddingHorizontal: s(11),
    paddingVertical: s(6),
    borderRadius: 999,
    marginBottom: s(6),
  },
  countdownText: { color: color.lilacText, fontSize: sf(12.5), lineHeight: sf(16), fontVariant: ['tabular-nums'] },
  note: { fontSize: sf(13.5), lineHeight: sf(19), color: color.ink, fontStyle: 'italic' },
  timelineCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(18),
    paddingHorizontal: s(16),
    paddingVertical: s(15),
    gap: s(12),
  },
  track: { height: 18, justifyContent: 'center', position: 'relative' },
  trackBg: { height: 4, borderRadius: 2, backgroundColor: '#EAE2F1', width: '100%' },
  trackFill: { position: 'absolute', left: 0, height: 4, borderRadius: 2, backgroundColor: color.violet },
  trackDotStart: { position: 'absolute', left: 0, width: 10, height: 10, borderRadius: 5, backgroundColor: color.violet },
  trackDotEnd: { position: 'absolute', right: 0, width: 10, height: 10, borderRadius: 5, backgroundColor: color.paper, borderWidth: 2, borderColor: color.violet },
  trackDotNow: { position: 'absolute', marginLeft: -7, width: 14, height: 14, borderRadius: 7, backgroundColor: color.paper, borderWidth: 3, borderColor: color.violet },
  timesRow: { flexDirection: 'row', justifyContent: 'space-between' },
  timeCol: { flex: 1, gap: 1 },
  timeLabel: { fontSize: sf(11), lineHeight: sf(15), color: color.muted },
  timeVal: { fontSize: sf(13.5), lineHeight: sf(18), color: color.ink, fontVariant: ['tabular-nums'] },
  privacyStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(12),
    paddingVertical: s(8),
    borderRadius: s(12),
    backgroundColor: '#F6F1F8',
  },
  privacyText: { fontSize: sf(12.5), lineHeight: sf(16), color: color.muted },
  actionRow: { flexDirection: 'row', gap: s(10), paddingTop: s(2) },
  actionBtn: {
    flex: 1,
    minHeight: s(48),
    borderRadius: s(14),
    borderWidth: 1,
    borderColor: '#C9B7F1',
    backgroundColor: '#FFFCFA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
    paddingHorizontal: s(12),
  },
  actionText: { color: color.violet, fontSize: sf(14.5) },
  callBtn: { backgroundColor: color.violet, borderColor: color.violet },
  callText: { color: color.white, fontSize: sf(14.5) },
});

const styles = StyleSheet.create({
  people: { flexDirection: 'row', alignItems: 'center', gap: s(11) },
  personCopy: { flex: 1, gap: s(3) },
  confirmation: { flexDirection: 'row', alignItems: 'center', gap: s(7) },
  quietAction: { alignSelf: 'flex-start', minHeight: s(44) },
  sharingBand: { borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.line, paddingVertical: s(12) },
  arrivalBand: { backgroundColor: '#F0ECFA', borderRadius: s(15), marginTop: s(9), padding: s(14), flexDirection: 'row', alignItems: 'center', gap: s(12) },
  arrivalCheck: { backgroundColor: '#DDD0FB', width: s(40), height: s(40), borderRadius: s(20), alignItems: 'center', justifyContent: 'center' },
  actions: { gap: s(8) },
  timeline: { borderLeftWidth: 2, borderLeftColor: '#C8B2EF', paddingLeft: s(10), gap: s(7) },
  followCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: color.lilac, borderRadius: s(12), gap: s(11), padding: s(12) },
  etaCompare: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', paddingVertical: s(12), columnGap: s(12) },
  newTime: { color: color.violet, fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(38), lineHeight: sf(45), letterSpacing: -1.3 },
  options: { flexDirection: 'row', gap: s(7) },
  option: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: s(48), borderRadius: s(24), borderWidth: 1, borderColor: '#BCA9CC', paddingHorizontal: s(5) },
  optionSelected: { backgroundColor: color.violet, borderColor: color.violet },
});

function LivePosition({ clock, trip, expected }: { clock: number; trip: TripJourney; expected: string }) {
  const point = trip.live_point;
  const dest = trip.sender_destination ?? null;
  const [routeInfo, setRouteInfo] = useState<{ points: [number, number][]; minutes: number } | null>(null);
  useEffect(() => {
    if (!point || !dest || trip.travel_mode === 'transit') return;
    const controller = new AbortController();
    let current = true;
    void directions([point.longitude, point.latitude], [dest.longitude, dest.latitude], trip.travel_mode === 'walk', controller.signal)
      .then(res => { if (current && res.points.length > 1) setRouteInfo({ points: res.points, minutes: res.minutes }); })
      .catch(() => undefined);
    return () => { current = false; controller.abort(); };
  }, [point, dest, trip.travel_mode]);

  const first = trip.sender_name.split(' ')[0] || 'Your contact';
  const route = trip.route_labels;

  if (!point) {
    return (
      <View style={liveStyles.waitingCard}>
        <View style={liveStyles.waitingIcon}>
          <Icon name="locate-outline" size={20} tint={color.violet} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Strong>Live sharing is on</Strong>
          <Quiet>Waiting for {first}’s first location update…</Quiet>
        </View>
      </View>
    );
  }

  const ageMs = Math.max(0, clock - Date.parse(point.captured_at));
  const fresh = ageMs < 60_000;
  const ageMin = Math.floor(ageMs / 60_000);
  const statusLabel = fresh ? 'Live' : ageMin >= 1 ? `Last seen ${ageMin}m ago` : 'Last known';
  const mapPoints: [number, number][] = routeInfo?.points ?? (dest
    ? [[point.longitude, point.latitude], [dest.longitude, dest.latitude]]
    : [[point.longitude, point.latitude]]);
  const modeLabel = trip.travel_mode ? trip.travel_mode[0].toUpperCase() + trip.travel_mode.slice(1) : '';

  return (
    <View style={liveStyles.card}>
      <View style={liveStyles.mapWrap}>
        <PreviewMap points={mapPoints} height={240} />
        <View style={liveStyles.topOverlay} pointerEvents="none">
          <View style={[liveStyles.pill, !fresh && liveStyles.pillStale]}>
            <View style={[liveStyles.dot, !fresh && liveStyles.dotStale]} />
            <Strong style={fresh ? liveStyles.pillText : liveStyles.pillTextStale}>{statusLabel}</Strong>
          </View>
          <View style={liveStyles.timePill}>
            <Quiet style={liveStyles.timeText}>{formatTime(point.captured_at)}</Quiet>
          </View>
        </View>
      </View>

      <View style={liveStyles.details}>
        {route || dest ? (
          <View style={liveStyles.routeRow}>
            <Icon name={route ? 'route-outline' : 'pin-outline'} size={17} tint={color.violet} />
            <Strong style={liveStyles.routeText}>
              {route ? `${route.origin_label} → ${route.destination_label}` : dest?.name}
            </Strong>
            {modeLabel ? (
              <View style={liveStyles.modeBadge}>
                <Quiet style={liveStyles.modeText}>{modeLabel}</Quiet>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={liveStyles.timingGrid}>
          <View style={liveStyles.timingCell}>
            <Quiet style={liveStyles.timingLabel}>Started</Quiet>
            <Strong style={liveStyles.timingValue}>{formatTime(trip.started_at)}</Strong>
          </View>
          <View style={[liveStyles.timingCell, liveStyles.timingDivider]}>
            <Quiet style={liveStyles.timingLabel}>{routeInfo ? 'Est. away' : 'Expected'}</Quiet>
            <Strong style={liveStyles.timingValue}>{routeInfo ? `${routeInfo.minutes} min` : expected}</Strong>
          </View>
          <View style={[liveStyles.timingCell, liveStyles.timingDivider]}>
            <Quiet style={liveStyles.timingLabel}>Check-in by</Quiet>
            <Strong style={liveStyles.timingValue}>{formatTime(trip.alert_at)}</Strong>
          </View>
        </View>

        <View style={liveStyles.actions}>
          <Button
            variant="secondary"
            icon="directions-outline"
            label="Open in Maps"
            style={{ flex: 1 }}
            onPress={() => void Linking.openURL(
              `https://www.google.com/maps/search/?api=1&query=${point.latitude},${point.longitude}`,
            )}
          />
          {trip.call_number ? (
            <Button
              variant="secondary"
              icon="call-outline"
              label={`Call ${first}`}
              style={{ flex: 1 }}
              onPress={() => void Linking.openURL(`tel:${trip.call_number}`)}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}

const liveStyles = StyleSheet.create({
  waitingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    padding: s(15),
    borderRadius: s(18),
    backgroundColor: color.lilac,
  },
  waitingIcon: {
    width: s(40),
    height: s(40),
    borderRadius: s(20),
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: '#FFFCFA',
    borderRadius: s(20),
    borderWidth: 1,
    borderColor: color.line,
    overflow: 'hidden',
  },
  mapWrap: { position: 'relative' },
  topOverlay: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(8),
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(11),
    paddingVertical: s(6),
    borderRadius: s(20),
    backgroundColor: '#FFFCFAF5',
    borderWidth: 1,
    borderColor: color.line,
  },
  pillStale: { backgroundColor: '#FFF0DAF5', borderColor: '#F2D2A7' },
  dot: { width: s(8), height: s(8), borderRadius: s(4), backgroundColor: '#168475' },
  dotStale: { backgroundColor: '#8B4D09' },
  pillText: { fontSize: sf(12), color: '#146353' },
  pillTextStale: { fontSize: sf(12), color: '#8B4D09' },
  timePill: {
    paddingHorizontal: s(10),
    paddingVertical: s(6),
    borderRadius: s(20),
    backgroundColor: '#FFFCFAF5',
    borderWidth: 1,
    borderColor: color.line,
  },
  timeText: { fontSize: sf(12), color: color.ink },
  details: { padding: s(14), gap: s(12) },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: s(8) },
  routeText: { flex: 1, fontSize: sf(15) },
  modeBadge: { paddingHorizontal: s(9), paddingVertical: s(3), borderRadius: s(12), backgroundColor: color.lilac },
  modeText: { fontSize: sf(11), color: color.lilacText },
  timingGrid: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: color.line,
    paddingVertical: s(10),
  },
  timingCell: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: s(4) },
  timingDivider: { borderLeftWidth: 1, borderColor: color.line },
  timingLabel: { fontSize: sf(11) },
  timingValue: { fontSize: sf(14) },
  actions: { flexDirection: 'row', gap: s(8) },
});

function SharingControl({ trip, reload }: { trip: TripJourney; reload: () => Promise<void> }) {
  const { account, api, refresh } = useSession();
  const action = useAction();
  const [editing, setEditing] = useState(false);
  const [needsSettings, setNeedsSettings] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const people = trip.recipients.filter(p => p.id !== trip.sender_id);
  const sharing = trip.live_recipients.length > 0;
  const names = people.filter(p => trip.live_recipients.includes(p.id)).map(p => p.name).join(', ');
  if (!account || !api || (!people.length && !sharing)) return null;
  const submit = (stop: boolean) => void action.run(async () => {
    setNeedsSettings(false);
    try {
      if (stop) await stopSharing(api, trip.id);
      else await startSharing(account, api, trip, selected);
      setEditing(false);
    } catch (error) {
      if (error instanceof LocationSettingsError) setNeedsSettings(true);
      throw error;
    } finally {
      await reload();
      void refresh();
    }
  });
  return <View style={{ gap: 8 }}>
    {sharing && <>
      <Strong>Live location · {names}</Strong>
      <Quiet>{trip.live_point ? 'Last sent at ' + formatTime(trip.live_point.captured_at) : 'Waiting for a location update'}</Quiet>
      <Button variant="secondary" label="Stop sharing" busy={action.busy} onPress={() => submit(true)} />
    </>}
    {!editing && <Button variant="link" disabled={action.busy} label={sharing ? 'Change people' : 'Share live location'}
      onPress={() => { setSelected(trip.live_recipients.length ? trip.live_recipients : people.map(p => p.id)); setEditing(true); action.clear(); }} />}
    {editing && <>
      <Strong>Who can follow you?</Strong>
      {people.map(p => <Row key={p.id} title={p.name} selected={selected.includes(p.id)}
        trailing={selected.includes(p.id) ? <Icon name="checkmark-circle" tint={color.violet} /> : <Quiet>Select</Quiet>}
        onPress={() => !action.busy && setSelected(ids => ids.includes(p.id) ? ids.filter(i => i !== p.id) : [...ids, p.id])} />)}
      <Button label={sharing ? 'Update sharing' : 'Start sharing'} disabled={!selected.length} busy={action.busy} onPress={() => submit(false)} />
      <Button variant="link" label="Cancel" disabled={action.busy} onPress={() => { setEditing(false); action.clear(); }} />
    </>}
    <Notice text={action.error} />
    {needsSettings && action.error ? (
      <Button variant="secondary" label="Open location settings" onPress={() => { void Linking.openSettings().catch(() => undefined); }} />
    ) : null}
  </View>;
}
