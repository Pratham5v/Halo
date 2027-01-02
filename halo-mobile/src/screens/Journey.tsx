import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { trackEvent } from '../analytics';
import { cancelCheckinReminder, scheduleCheckinReminder } from '../checkin-notifications';
import { hapticSuccess, hapticTap, hapticTick } from '../haptics';
import { ApiError, type Journey as TripJourney } from '../api';
import { JourneyMap } from '../components/RouteArt';
import { Avatar, AvatarStack, Button, color, Copy, Disclosure, Dock, Field, Icon, Loading, Notice, Page, Quiet, Row, Section, Status, Strong, Title } from '../components/ui';
import { useSeasonalTheme } from '../seasonal-theme';
import { errorMessage, formatTime, useAction, useSession } from '../session';
import { PreviewMap } from '../components/RealJourneyMap';
import { directions } from '../directions';
import { LocationSettingsError, reconcileLocation, startSharing, stopSharing } from '../live-location';
import { enqueueJourneyAction, isOfflineOrNetworkError, usePendingJourneyAction } from '../offline-queue';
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
  const seasonal = useSeasonalTheme();
  const action = useAction();
  const [journey, setJourney] = useState<TripJourney | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('trip');
  const [extra, setExtra] = useState(15);
  const [customEtaOpen, setCustomEtaOpen] = useState(false);
  const [customEta, setCustomEta] = useState('15');
  const [recipient, setRecipient] = useState<number | null>(null);
  const pendingOffline = usePendingJourneyAction(account, id);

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
  const tripMetrics = () => {
    const startedMs = Date.parse(trip.started_at);
    const alertMs = Date.parse(trip.alert_at);
    const nowMs = Date.now();
    return {
      is_checkin: Boolean(trip.is_checkin),
      duration_minutes: Number.isFinite(startedMs) ? Math.max(0, Math.round((nowMs - startedMs) / 60_000)) : 0,
      was_overdue: trip.status === 'overdue' || (Number.isFinite(alertMs) && nowMs >= alertMs),
      eta_extended_count: trip.events.filter(event => event.kind === 'eta_updated').length,
    };
  };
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

  const runArrive = async () => {
    try {
      const next = await api.arrive(trip.id);
      void cancelCheckinReminder(trip.id);
      hapticSuccess();
      trackEvent('journey_arrived', tripMetrics());
      return next;
    } catch (err) {
      if (account && isOfflineOrNetworkError(err)) {
        await enqueueJourneyAction(account, { journeyId: trip.id, kind: 'arrive' });
        void cancelCheckinReminder(trip.id);
        hapticSuccess();
        return;
      }
      throw err;
    }
  };

  const runEta = async (nextIso: string) => {
    try {
      const next = await api.eta(trip.id, nextIso);
      void scheduleCheckinReminder({
        journeyId: trip.id,
        expectedArrivalAt: nextIso,
        label: trip.saved_trip?.destination_label,
        isCheckin: Boolean(quick),
      });
      trackEvent('eta_extended', { is_checkin: Boolean(quick) });
      return next;
    } catch (err) {
      if (account && isOfflineOrNetworkError(err)) {
        await enqueueJourneyAction(account, {
          journeyId: trip.id,
          kind: 'eta',
          expectedArrivalAt: nextIso,
          label: trip.saved_trip?.destination_label,
          isCheckin: Boolean(quick),
        });
        void scheduleCheckinReminder({
          journeyId: trip.id,
          expectedArrivalAt: nextIso,
          label: trip.saved_trip?.destination_label,
          isCheckin: Boolean(quick),
        });
        return;
      }
      throw err;
    }
  };

  const runCancel = async () => {
    try {
      const next = await api.cancel(trip.id);
      void cancelCheckinReminder(trip.id);
      trackEvent('journey_cancelled', tripMetrics());
      return next;
    } catch (err) {
      if (account && isOfflineOrNetworkError(err)) {
        await enqueueJourneyAction(account, { journeyId: trip.id, kind: 'cancel' });
        void cancelCheckinReminder(trip.id);
        return;
      }
      throw err;
    }
  };

  const offlineBanner = pendingOffline ? (
    <Status
      label={
        pendingOffline.kind === 'arrive'
          ? 'Saved offline · will mark safe once back online'
          : pendingOffline.kind === 'cancel'
            ? 'Saved offline · cancellation will sync once back online'
            : `Saved offline · ETA (${pendingOffline.expectedArrivalAt ? formatTime(pendingOffline.expectedArrivalAt) : 'updated'}) will sync once back online`
      }
      detail="Halo will automatically send this as soon as signal returns."
      icon="time-outline"
    />
  ) : null;

  const error = <Notice text={action.error} />;
  const syncNotice = failure ? <Notice text={`Couldn’t refresh this journey. ${lastSyncedAt ? `Last synced at ${formatTime(lastSyncedAt)}.` : ''}`} onRetry={() => void load()} /> : null;
  const computedHeaderTitle = !owner
    ? (trip.circle_name || 'Trip update')
    : mode === 'eta'
      ? (quick ? 'Add time' : 'Running late')
      : mode === 'cancel'
        ? 'Cancel journey'
        : arrival
          ? (quick ? 'Checked in' : 'Arrived safely')
          : trip.status === 'cancelled'
            ? 'Journey cancelled'
            : overdue
              ? 'Check-in overdue'
              : (quick ? 'Check-in' : 'Active journey');
  const pageProps = {
    onBack: mode === 'trip' ? leave : () => changeMode('trip'),
    headerTitle: computedHeaderTitle,
    onSos: owner ? openSOS : undefined,
    profile: owner ? undefined : profileName,
    profileAvatar: owner ? undefined : profileAvatar,
    profileIconOnly: !owner,
  };

  if (mode === 'eta' && owner && active) {
    const parsedCustom = Number(customEta);
    const activeExtra = customEtaOpen ? parsedCustom : extra;
    const validExtra = Number.isInteger(activeExtra) && activeExtra >= 1 && activeExtra <= 180;
    const safeExtra = validExtra ? activeExtra : extra;
    const startMs = Date.parse(trip.started_at);
    const etaMs = Date.parse(trip.expected_arrival_at);
    const nextEtaMs = etaMs + safeExtra * 60_000;
    const nextAlertMs = Date.parse(trip.alert_at) + safeExtra * 60_000;
    const nextEta = new Date(nextEtaMs).toISOString();
    const nextAlert = new Date(nextAlertMs).toISOString();
    const totalSpan = Math.max(1, nextAlertMs - startMs);
    const basePct = Math.max(0.08, Math.min(0.75, (etaMs - startMs) / totalSpan));
    const addedPct = validExtra
      ? Math.max(0.05, Math.min(1 - basePct - 0.04, (nextEtaMs - etaMs) / totalSpan))
      : 0;
    return (
      <Page
        {...pageProps}
        contentStyle={styles.stateBody}
        footer={
          <Dock>
            {error}
            <Button
              label={quick ? 'Update check-in time' : 'Update ETA'}
              icon="checkmark"
              disabled={!validExtra}
              onPress={() => handler(() => runEta(nextEta))}
              busy={action.busy}
            />
            <Button label="Back to journey" variant="link" onPress={() => changeMode('trip')} />
          </Dock>
        }
      >
        <View style={[styles.etaHero, { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder }]}>
          <View style={styles.etaTopGroup}>
            <Strong style={{ ...styles.etaEyebrow, color: seasonal.accentText }}>
              {quick ? 'NEW CHECK-IN TIME' : 'NEW ARRIVAL TIME'}
            </Strong>

            <View style={styles.etaCompareRow}>
              <View style={styles.etaColLeft}>
                <Quiet style={styles.etaColLabel}>Current</Quiet>
                <Text maxFontSizeMultiplier={1.1} style={styles.etaOldTime}>{expected}</Text>
              </View>
              <View style={styles.etaArrowWrap}>
                <Icon name="arrow-forward" size={18} tint={seasonal.accent} />
              </View>
              <View style={styles.etaColRight}>
                <Quiet style={styles.etaColLabel}>Updated</Quiet>
                <Text maxFontSizeMultiplier={1.1} style={styles.newTime}>
                  {validExtra ? formatTime(nextEta) : '—'}
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.etaBarGroup}>
            <View style={styles.etaBarTrack}>
              <View style={[styles.etaBarBase, { width: `${Math.round(basePct * 100)}%` }]} />
              {addedPct > 0 ? (
                <View style={[styles.etaBarAdded, { width: `${Math.round(addedPct * 100)}%`, backgroundColor: seasonal.accent, borderColor: seasonal.accentSoft }]} />
              ) : null}
            </View>

            <View style={styles.etaMetaRow}>
              <Quiet style={styles.etaMetaLeft}>Left {formatTime(trip.started_at)}</Quiet>
              {validExtra ? (
                <Strong style={styles.etaMetaRight}>Alerts {formatTime(nextAlert)}</Strong>
              ) : (
                <Quiet style={styles.etaMetaErr}>Enter 1–180 min</Quiet>
              )}
            </View>
          </View>
        </View>

        <Section title="Add extra time">
          <View style={styles.options}>
            {([5, 15, 30] as const).map(minutes => {
              const selected = !customEtaOpen && extra === minutes;
              return (
                <Pressable
                  key={minutes}
                  accessibilityRole="button"
                  aria-selected={selected}
                  onPress={() => {
                    hapticTick();
                    setCustomEtaOpen(false);
                    setExtra(minutes);
                  }}
                  style={[
                    styles.option,
                    selected && { backgroundColor: seasonal.accent, borderColor: seasonal.accent },
                  ]}
                >
                  <Strong style={{ color: selected ? color.white : color.ink, fontSize: sf(14.5) }}>
                    +{minutes}m
                  </Strong>
                </Pressable>
              );
            })}
            <Pressable
              accessibilityRole="button"
              aria-selected={customEtaOpen}
              onPress={() => {
                hapticTap();
                if (!customEtaOpen) setCustomEta(String(extra));
                setCustomEtaOpen(open => !open);
              }}
              style={[
                styles.option,
                customEtaOpen && { backgroundColor: seasonal.accent, borderColor: seasonal.accent },
              ]}
            >
              <Strong style={{ color: customEtaOpen ? color.white : color.ink, fontSize: sf(14) }}>
                Custom
              </Strong>
            </Pressable>
          </View>
          {customEtaOpen ? (
            <Field
              label="Extra minutes"
              value={customEta}
              onChangeText={setCustomEta}
              keyboardType="number-pad"
              placeholder="e.g. 20"
              autoFocus
            />
          ) : null}
        </Section>

        <View style={styles.infoCard}>
          <AvatarStack names={recipients} size={36} />
          <View style={styles.personCopy}>
            <Strong style={styles.infoTitle}>
              {trip.circle_name} will be notified
            </Strong>
            <Quiet style={styles.infoSub}>
              {quick ? 'Your updated check-in deadline appears in Halo.' : 'Your new arrival time appears in Halo.'}
            </Quiet>
          </View>
        </View>
        {syncNotice}
      </Page>
    );
  }

  if (mode === 'cancel' && owner && open) {
    return (
      <Page
        {...pageProps}
        contentStyle={styles.stateBody}
        footer={
          <Dock>
            {error}
            <Button label="Cancel journey" variant="danger" style={styles.dangerBtn} busy={action.busy} onPress={() => handler(runCancel)} />
            <Button label="Keep journey active" variant="secondary" disabled={action.busy} onPress={() => changeMode('trip')} />
          </Dock>
        }
      >
        <View style={styles.stateIntro}>
          <Copy>
            {trip.circle_name} will see a cancellation update in Halo and your check-in deadline will end.
          </Copy>
        </View>

        <View style={styles.summaryCard}>
          <View style={styles.summaryRow}>
            <Quiet style={styles.summaryKey}>Circle</Quiet>
            <View style={styles.summaryRight}>
              {recipients.length ? <AvatarStack names={recipients} size={24} /> : null}
              <Strong style={styles.summaryVal}>{trip.circle_name}</Strong>
            </View>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryRow}>
            <Quiet style={styles.summaryKey}>Started</Quiet>
            <Strong style={styles.summaryVal}>{formatTime(trip.started_at)}</Strong>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryRow}>
            <Quiet style={styles.summaryKey}>{quick ? 'Check-in due' : 'Expected'}</Quiet>
            <Strong style={styles.summaryVal}>{expected}</Strong>
          </View>
          {trip.live_recipients.length ? (
            <>
              <View style={styles.summaryDivider} />
              <View style={styles.summaryRow}>
                <Quiet style={styles.summaryKey}>Live location</Quiet>
                <Strong style={{ ...styles.summaryVal, color: '#167262' }}>Stops immediately</Strong>
              </View>
            </>
          ) : null}
        </View>
        {syncNotice}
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
        onLate={() => changeMode('eta')}
        onQuickExtend={(extendMinutes) => handler(() => {
          const nextIso = new Date(Date.parse(trip.expected_arrival_at) + extendMinutes * 60_000).toISOString();
          return runEta(nextIso);
        })}
        onArrive={() => handler(runArrive)} onRefresh={() => void load()} error={error}>
        {offlineBanner}
        {syncNotice}
        <SharingControl trip={trip} reload={load} />
        {tripDetails}
      </LiveJourney>
    );
  }

  const senderAction = owner && open ? (
    <>
      <Button label="I’m safe" icon="checkmark" onPress={() => handler(runArrive)} busy={action.busy} />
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
      {offlineBanner}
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
        <View style={styles.stateBody}>
          <View style={styles.arrivalHero}>
            <View style={styles.arrivalIconWrap}>
              <Icon name="checkmark" tint={color.white} size={28} />
            </View>
            <Text maxFontSizeMultiplier={1.15} style={styles.arrivalHeroTitle}>
              {quick ? (owner ? 'Checked in safe' : `${first} checked in safe`) : owner ? 'Arrived safely' : `${first} arrived safely`}
            </Text>
            <Quiet style={styles.arrivalHeroMeta}>
              {formatTime(trip.closed_at ?? trip.updated_at)}{owner ? ` · ${trip.circle_name} notified in Halo` : ''}
            </Quiet>
          </View>
          <View style={styles.infoCard}>
            <View style={styles.arrivalCheck}>
              <Icon name={trip.had_live_sharing ? 'locate-outline' : 'lock-closed-outline'} tint="#146353" size={18} />
            </View>
            <View style={styles.personCopy}>
              <Strong style={styles.infoTitle}>{quick ? 'Check-in confirmed' : 'Arrival confirmed'}</Strong>
              <Quiet style={styles.infoSub}>
                {trip.had_live_sharing ? 'Live location sharing has ended.' : 'Live location stayed off.'}
              </Quiet>
            </View>
          </View>
          {owner && recipients.length ? (
            <View style={styles.infoCard}>
              <AvatarStack names={recipients} size={36} />
              <View style={styles.personCopy}>
                <Strong style={styles.infoTitle}>{sharedWith}</Strong>
                <Quiet style={styles.infoSub}>Arrival update posted in Halo.</Quiet>
              </View>
            </View>
          ) : null}
        </View>
      ) : trip.status === 'cancelled' ? (
        <View style={styles.stateBody}>
          <View style={styles.stateIntro}>
            <Copy>
              The check-in deadline has ended and {trip.circle_name} was updated in Halo.
            </Copy>
          </View>
          <View style={styles.summaryCard}>
            <View style={styles.summaryRow}>
              <Quiet style={styles.summaryKey}>Status</Quiet>
              <Strong style={styles.summaryVal}>Cancelled</Strong>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryRow}>
              <Quiet style={styles.summaryKey}>Ended</Quiet>
              <Strong style={styles.summaryVal}>{formatTime(trip.closed_at ?? trip.updated_at)}</Strong>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryRow}>
              <Quiet style={styles.summaryKey}>Circle</Quiet>
              <Strong style={styles.summaryVal}>{trip.circle_name}</Strong>
            </View>
          </View>
        </View>
      ) : overdue ? (
        <View style={styles.stateBody}>
          <View style={styles.overdueHero}>
            <View style={styles.overdueTop}>
              <Avatar name={sender} size={46} />
              <View style={styles.overdueBadge}>
                <Icon name="warning-outline" size={14} tint={color.red} />
                <Strong style={styles.overdueBadgeText}>OVERDUE</Strong>
              </View>
            </View>
            <Text maxFontSizeMultiplier={1.15} style={styles.overdueTitle}>
              {first} hasn’t checked in
            </Text>
            <Quiet style={styles.overdueMeta}>
              {quick ? 'Check-in was due' : 'Expected by'} {expected} · Alert posted {formatTime(trip.alert_at)}
            </Quiet>
            {quick && trip.note ? <Quiet style={styles.overdueNote}>“{trip.note}”</Quiet> : null}
            <View style={styles.overdueQuickRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push({
                  pathname: '/conversation',
                  params: {
                    thread: `dm:${trip.sender_id}`,
                    title: sender,
                    subtitle: trip.circle_name || 'Halo chat',
                    avatarName: sender,
                  },
                })}
                style={({ pressed }) => [styles.overdueQuickBtn, pressed && { opacity: 0.78 }]}
              >
                <Icon name="message-outline" size={16} tint={color.white} />
                <Strong style={styles.overdueQuickText}>Message {first}</Strong>
              </Pressable>
            </View>
          </View>

          {attempts.length || visibleFollowUp ? (
            <Section title="Circle response">
              <View style={styles.responseCard}>
                {attempts.map((event, index) => {
                  const name = trip.recipients.find(member => member.id === event.actor_id)?.name;
                  return (
                    <View key={event.id} style={[styles.responseRow, index > 0 && styles.summaryDividerTop]}>
                      <Avatar name={name} size={34} />
                      <View style={styles.personCopy}>
                        <Strong style={styles.infoTitle}>{name || 'A circle member'} couldn’t reach {first}</Strong>
                        <Quiet style={styles.infoSub}>{formatTime(event.recorded_at)}</Quiet>
                      </View>
                    </View>
                  );
                })}
                {visibleFollowUp ? (
                  <View style={styles.followCard}>
                    <Avatar name={visibleFollowUp.assignee_name} size={36} />
                    <View style={styles.personCopy}>
                      <Strong style={styles.infoTitle}>
                        {visibleFollowUp.status === 'accepted' ? `${visibleFollowUp.assignee_name} is following up` : `Waiting for ${visibleFollowUp.assignee_name}`}
                      </Strong>
                      <Quiet style={styles.infoSub}>
                        {visibleFollowUp.accepted_at ? `Accepted at ${formatTime(visibleFollowUp.accepted_at)}` : `Request posted at ${formatTime(visibleFollowUp.requested_at)}`}
                      </Quiet>
                    </View>
                  </View>
                ) : null}
              </View>
            </Section>
          ) : null}

          {recordingAttempt ? (
            <Section title="Who can check?">
              <View style={styles.responseCard}>
                {eligible.map((member, index) => (
                  <View key={member.id} style={index > 0 ? styles.summaryDividerTop : undefined}>
                    <Row
                      title={member.name || 'Circle member'}
                      detail={trip.circle_name}
                      leading={<Avatar name={member.name} />}
                      selected={selected?.id === member.id}
                      trailing={<Icon name={selected?.id === member.id ? 'radio-button-on' : 'radio-button-off'} tint={seasonal.accent} />}
                      onPress={() => setRecipient(member.id)}
                    />
                  </View>
                ))}
              </View>
              <Button label="Back to alert" variant="link" onPress={() => changeMode('trip')} />
            </Section>
          ) : null}

          <View style={styles.summaryCard}>
            <View style={styles.summaryRow}>
              <Quiet style={styles.summaryKey}>Last update</Quiet>
              <Strong style={styles.summaryVal}>{lastUpdated}</Strong>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryRow}>
              <Quiet style={styles.summaryKey}>Location</Quiet>
              <Strong style={styles.summaryVal}>Private (off)</Strong>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryRow}>
              <Quiet style={styles.summaryKey}>Phone</Quiet>
              {callNumber ? (
                <Quiet selectable style={styles.summaryVal}>{callNumber}</Quiet>
              ) : (
                <Quiet style={styles.infoSub}>Not shared in Halo</Quiet>
              )}
            </View>
          </View>
          {!footer ? error : null}
        </View>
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
  stateBody: { gap: s(14) },
  stateIntro: { gap: s(4), paddingHorizontal: 2 },
  people: { flexDirection: 'row', alignItems: 'center', gap: s(11) },
  personCopy: { flex: 1, minWidth: 0, gap: 2 },
  quietAction: { alignSelf: 'flex-start', minHeight: s(44) },
  sharingBand: { borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.line, paddingVertical: s(12) },
  dangerBtn: { backgroundColor: '#AE301D' },
  etaHero: { borderRadius: s(20), borderWidth: 1, paddingHorizontal: s(18), paddingVertical: s(16), gap: s(15) },
  etaTopGroup: { gap: s(10) },
  etaEyebrow: { fontSize: sf(11), lineHeight: sf(14), letterSpacing: 1.05 },
  etaCompareRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: s(8) },
  etaColLeft: { alignItems: 'flex-start', gap: s(2) },
  etaColRight: { alignItems: 'flex-end', gap: s(2) },
  etaColLabel: { fontSize: sf(11.5), lineHeight: sf(15), color: '#71667E' },
  etaArrowWrap: { paddingBottom: s(8), paddingHorizontal: s(4), alignItems: 'center', justifyContent: 'center' },
  etaOldTime: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(26), lineHeight: sf(32), letterSpacing: -0.5, color: '#82788E', textDecorationLine: 'line-through', fontVariant: ['tabular-nums'] },
  newTime: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(34), lineHeight: sf(38), letterSpacing: -0.8, color: color.ink, fontVariant: ['tabular-nums'] },
  etaBarGroup: { gap: s(7) },
  etaBarTrack: { height: 6, borderRadius: 3, backgroundColor: '#DDD5EA', flexDirection: 'row', overflow: 'hidden' },
  etaBarBase: { height: 6, backgroundColor: '#9E88E6' },
  etaBarAdded: { height: 6, borderLeftWidth: 1.5, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  etaMetaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(8) },
  etaMetaLeft: { fontSize: sf(12), lineHeight: sf(16), color: '#71667E', fontVariant: ['tabular-nums'] },
  etaMetaRight: { fontSize: sf(12), lineHeight: sf(16), color: '#8B4D09', fontVariant: ['tabular-nums'] },
  etaMetaErr: { fontSize: sf(12), lineHeight: sf(16), color: color.red },
  options: { flexDirection: 'row', gap: s(8) },
  option: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: s(46), borderRadius: s(14), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', paddingHorizontal: s(5) },
  infoCard: { flexDirection: 'row', alignItems: 'center', gap: s(12), borderRadius: s(18), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', paddingHorizontal: s(14), paddingVertical: s(13) },
  infoTitle: { fontSize: sf(14), lineHeight: sf(19), color: color.ink },
  infoSub: { fontSize: sf(12.5), lineHeight: sf(17), color: color.muted },
  summaryCard: { borderRadius: s(18), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', paddingHorizontal: s(16), paddingVertical: s(14), gap: s(11) },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(10) },
  summaryRight: { flexDirection: 'row', alignItems: 'center', gap: s(8) },
  summaryKey: { fontSize: sf(13), color: color.muted },
  summaryVal: { fontSize: sf(14), color: color.ink, fontVariant: ['tabular-nums'] },
  summaryDivider: { height: StyleSheet.hairlineWidth, backgroundColor: color.line },
  summaryDividerTop: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: color.line, paddingTop: s(10) },
  arrivalHero: { backgroundColor: '#E8F3EB', borderRadius: s(22), paddingHorizontal: s(20), paddingVertical: s(24), alignItems: 'center', gap: s(8) },
  arrivalIconWrap: { width: s(54), height: s(54), borderRadius: s(27), backgroundColor: '#167262', alignItems: 'center', justifyContent: 'center', marginBottom: s(2) },
  arrivalHeroTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(27), lineHeight: sf(33), color: color.ink, textAlign: 'center', letterSpacing: -0.7 },
  arrivalHeroMeta: { fontSize: sf(13), color: '#146353', textAlign: 'center' },
  arrivalCheck: { backgroundColor: '#E3F4EE', width: s(38), height: s(38), borderRadius: s(19), alignItems: 'center', justifyContent: 'center' },
  overdueHero: { backgroundColor: '#AE301D', borderRadius: s(22), paddingHorizontal: s(18), paddingVertical: s(16), gap: s(8) },
  overdueTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(8) },
  overdueBadge: { flexDirection: 'row', alignItems: 'center', gap: s(5), borderRadius: 999, paddingHorizontal: s(10), paddingVertical: s(4), backgroundColor: '#FFF6F3' },
  overdueBadgeText: { fontSize: sf(10.5), lineHeight: sf(14), letterSpacing: 0.8, color: color.red },
  overdueTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(27), lineHeight: sf(33), color: color.white, letterSpacing: -0.6 },
  overdueMeta: { fontSize: sf(13), lineHeight: sf(18), color: '#FFF2EC' },
  overdueNote: { fontSize: sf(13.5), lineHeight: sf(19), color: '#FFF8F5', fontStyle: 'italic' },
  overdueQuickRow: { flexDirection: 'row', paddingTop: s(4) },
  overdueQuickBtn: { flexDirection: 'row', alignItems: 'center', gap: s(7), paddingHorizontal: s(14), paddingVertical: s(9), borderRadius: s(12), backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)' },
  overdueQuickText: { color: color.white, fontSize: sf(13.5) },
  responseCard: { borderRadius: s(18), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', padding: s(14), gap: s(10) },
  responseRow: { flexDirection: 'row', alignItems: 'center', gap: s(10) },
  actions: { gap: s(8) },
  followCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: color.lilac, borderRadius: s(12), gap: s(11), padding: s(12) },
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
