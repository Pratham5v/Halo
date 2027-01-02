import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, AppState, BackHandler, Linking, PermissionsAndroid, Platform, Pressable, Share, StyleSheet, Text,
  useWindowDimensions, Vibration, View,
} from 'react-native';

import { ApiError, type EmergencyContact, type Journey, type SOSIncident, type SOSLocation, type SOSResponderUpdate } from '../api';
import { FakeCallFlow } from '../components/FakeCallFlow';
import { MedicalIDCard } from '../components/MedicalIDCard';
import { PersonalConversation } from '../components/PersonalConversation';
import { PreviewMap } from '../components/RealJourneyMap';
import { Avatar, AvatarStack, Button, color, Copy, Icon, Notice, Quiet, Strong, Title } from '../components/ui';
import { readSOSLocation } from '../foreground-place';
import { errorMessage, formatTime, useAction, useSession } from '../session';
import {
  copyTextSafely,
  formatJourneyContext,
  responderStatusMeta,
  reverseGeocodeSOS,
  sosFreshness,
  startSirenPlayer,
} from '../sos-helpers';
import { buildSingleSosSmsUrl, collectSmsContacts } from '../sos-sms';
import { readDuressPin, readSOSPin } from '../sos-pin';
import { trackEvent } from '../analytics';
import { addHaloBreadcrumb, reportHaloError } from '../sentry';
import { hapticSafe, hapticWarning } from '../haptics';
import { emergencyNumberForCountry, readUserCountry } from '../user-country';
import { DEFAULT_MEDICAL_ID, readAvatarChoice, readMedicalId, type MedicalId } from '../user-preferences';
import { HelpingHands } from './HelpingHands';
import { NearbyHelp } from './NearbyHelp';
import { SOSContacts } from './SOSContacts';
import {
  ActivatingBreathView,
  Close,
  ClosingBreathView,
  Countdown,
  Keypad,
  LocationPanel,
  RefreshGlyph,
  SafeCelebration,
  SafeSlideIn,
  ShareGlyph,
  SOSHold,
  SOSPage,
  Tool,
} from '../components/SOSPrimitives';

import { s, sf } from '../layout';
const INK = '#1A1736';
const BRICK = '#AE301D';
const CORAL = '#FF8C7C';
const PAPER = '#FFF9F6';
const SECONDS = 5;
function currentTimeMs() {
  return Date.now();
}

export default function SOS() {
  const { api, data, isDemo, employee, account, profileName, profileAvatar, refresh, activeSos, displaySosActive, setActiveSos, hideSosForDuress } = useSession();
  const action = useAction();
  const run = action.run;
  const initialActiveSos = displaySosActive && activeSos ? activeSos : null;
  const [contacts, setContacts] = useState<EmergencyContact[]>(() => data?.emergencyContacts ?? []);
  const [incident, setIncident] = useState<SOSIncident | null>(initialActiveSos);
  const [mode, setMode] = useState<'ready' | 'sending' | 'activating' | 'active' | 'closing' | 'resolved'>(initialActiveSos ? 'active' : 'ready');
  const [activatingStage, setActivatingStage] = useState<'sending' | 'sent'>('sending');
  const activatingTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [closingStage, setClosingStage] = useState<'closing' | 'notified'>('closing');
  const [closingSummary, setClosingSummary] = useState<string | null>(null);
  const closingTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [resolvedSummary, setResolvedSummary] = useState<{
    startedAt: string;
    endedAt: string;
    recipientCount: number;
    recipientSummary: string | null;
    followUps: { id: number; name: string; relationship?: string }[];
  } | null>(null);
  const [refreshingLocation, setRefreshingLocation] = useState(false);
  const [mapInteracting, setMapInteracting] = useState(false);
  const [sosAddress, setSosAddress] = useState<{ key: string; full: string; short: string } | null>(null);
  const [addressCopied, setAddressCopied] = useState(false);
  const [linkedJourney, setLinkedJourney] = useState<Journey | null>(null);
  const [sirenActive, setSirenActive] = useState(false);
  const [sirenHolding, setSirenHolding] = useState(false);
  const sirenPlayerRef = useRef<{ stop: () => void } | null>(null);
  const sirenHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sirenSeqRef = useRef(0);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [panel, setPanel] = useState<'contacts' | 'fake' | 'fake-connected' | 'reach-contacts' | 'sms-fallback' | 'safe' | 'nearby' | 'medical-id' | 'helping-hands' | null>(null);
  const [chatTarget, setChatTarget] = useState<{ thread: string; title: string; subtitle: string; avatarName?: string } | null>(null);
  const [pin, setPin] = useState<string | null>(null);
  const [duressPin, setDuressPin] = useState<string | null>(null);
  const [medicalId, setMedicalId] = useState<MedicalId>(DEFAULT_MEDICAL_ID);
  const [avatarChoice, setAvatarChoice] = useState<string | null>(null);
  const [emergencyNumber, setEmergencyNumber] = useState('112');
  const duressHiddenRef = useRef(false);
  const [digits, setDigits] = useState('');
  const [pinError, setPinError] = useState('');
  const [notice, setNotice] = useState('');
  const [locationPending, setLocationPending] = useState(false);
  const [lastCapturedLocation, setLastCapturedLocation] = useState<SOSLocation | null>(null);
  const locationAttempt = useRef<Promise<SOSLocation | null> | null>(null);
  const [deadline, setDeadline] = useState(0);
  const [clock, setClock] = useState(0);
  const sent = useRef(false);
  const userId = data?.me.id;
  const shift = employee && (isDemo || !data?.shift?.completed) ? data?.shift : undefined;
  const manager = shift?.contacts[0]?.name;
  const acknowledged = shift?.alerts.some(event=>event.incident===incident?.id && event.responding);
  const shiftId = shift?.id;
  const journeyId = employee ? (['active','overdue'].includes(shift?.trip_status ?? '') ? shift?.trip_id : undefined) : data?.journeys.find(journey => journey.sender_id === userId &&
    (journey.status === 'active' || journey.status === 'overdue'))?.id;
  const { width, height } = useWindowDimensions();
  const [readyViewportHeight, setReadyViewportHeight] = useState(0);
  const [readyTopHeight, setReadyTopHeight] = useState(0);
  const [readyBottomHeight, setReadyBottomHeight] = useState(0);
  const readyBandHeight = Math.max(readyTopHeight, readyBottomHeight);
  // Equal space above and below keeps the hold target centred in the safe area.
  const holdSize = Math.max(132, Math.min(width - 40, height * 0.39, 328,
    readyViewportHeight ? readyViewportHeight - 2 * readyBandHeight - 40 : height * 0.39));
  const remaining = Math.max(0, Math.ceil((deadline - clock) / 1000));
  const members = data?.circles.flatMap(circle => circle.members.map(member => member.user_id)) ?? [];
  const available = contacts.filter(contact => contact.halo_user_id && members.includes(contact.halo_user_id));

  const activeSosRef = useRef(activeSos);
  const displaySosActiveRef = useRef(displaySosActive);
  useEffect(() => {
    activeSosRef.current = activeSos;
    displaySosActiveRef.current = displaySosActive;
  }, [activeSos, displaySosActive]);

  useEffect(() => {
    let current = true;
    if (api) {
      void api.emergencyContacts().then(value => { if (current) setContacts(value); })
        .catch(() => { if (current) setNotice('Emergency contacts couldn’t be loaded.'); });
      void api.sosIncidents().then(items => {
        if (!current) return;
        const active = items.find(item => item.status === 'active');
        const prev = activeSosRef.current;
        const hiddenInSession = Boolean(active && prev && !displaySosActiveRef.current && active.id === prev.id);
        if (active && !duressHiddenRef.current && !hiddenInSession) {
          setIncident(active);
          setMode('active');
          setActiveSos(active);
        } else if (!active) {
          setIncident(null);
          setMode(currentMode => (currentMode === 'active' ? 'ready' : currentMode));
          setActiveSos(null);
        }
      }).catch(() => { if (current) setNotice('Halo couldn’t check for an active SOS.'); });
    }
    return () => { current = false; };
  }, [api, setActiveSos]);

  useEffect(() => {
    let current = true;
    if (userId !== undefined) {
      void Promise.all([
        readSOSPin(userId).catch(() => null),
        readDuressPin(userId).catch(() => null),
        readMedicalId(userId, account === 'Maya').catch(() => DEFAULT_MEDICAL_ID),
        readAvatarChoice(userId).catch(() => null),
        readUserCountry(userId).catch(() => 'IN' as const),
      ]).then(([value, duressValue, med, choice, country]) => {
        if (!current) return;
        setPin(value);
        setDuressPin(duressValue);
        setMedicalId(med);
        setAvatarChoice(choice);
        setEmergencyNumber(emergencyNumberForCountry(country));
      });
    }
    return () => { current = false; };
  }, [account, userId, isDemo]);

  const send = useCallback(async () => {
    if (!api || sent.current) return;
    sent.current = true;
    addHaloBreadcrumb('sos', 'SOS dispatch requested', { has_journey: Boolean(journeyId) });
    for (const timer of activatingTimersRef.current) clearTimeout(timer);
    activatingTimersRef.current = [];
    const startedAtMs = Date.now();
    await run(async () => {
      let active;
      try {
        active = await api.startSOS(journeyId, shiftId).catch(error => {
          if (journeyId && error instanceof ApiError && error.status === 404) return api.startSOS(undefined, shiftId);
          throw error;
        });
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 409) {
          reportHaloError('sos', error, { critical: true, extra: { stage: 'start_sos' } });
          throw error;
        }
        active = (await api.sosIncidents()).find(item => item.status === 'active');
        if (!active) {
          reportHaloError('sos', error, { critical: true, extra: { stage: 'start_sos_conflict_missing' } });
          throw error;
        }
      }
      setActivatingStage('sending');
      setMode('activating');
      trackEvent('sos_triggered', { has_journey: Boolean(journeyId) });
      setIncident(active);
      setActiveSos(active);

      // Kick off GPS attach immediately in parallel so the map is often ready when the view reveals.
      const reading = locationAttempt.current;
      locationAttempt.current = null;
      if (reading && !active.location) {
        const id = active.id;
        void reading.then(async location => {
          if (!location) {
            reportHaloError('sos', new Error('SOS initial GPS reading returned null'), {
              critical: true,
              extra: { stage: 'attach_location_null' },
            });
            return;
          }
          const updated = await api.attachSOSLocation(id, location);
          setIncident(current => current?.id === id && current.status === 'active' ? updated : current);
          setActiveSos(updated);
        }).catch(err => {
          reportHaloError('sos', err, { critical: true, extra: { stage: 'attach_location' } });
        }).finally(() => setLocationPending(false));
      } else {
        setLocationPending(false);
      }

      const minSendingMs = 680;
      const sentHoldMs = 740;
      const wait = Math.max(0, minSendingMs - (Date.now() - startedAtMs));
      const t1 = setTimeout(() => {
        hapticWarning();
        setActivatingStage('sent');
        const t2 = setTimeout(() => {
          setClock(Date.now());
          setMode('active');
        }, sentHoldMs);
        activatingTimersRef.current.push(t2);
      }, wait);
      activatingTimersRef.current.push(t1);
    });
  }, [api, journeyId, run, setActiveSos, shiftId]);

  const stopSiren = useCallback(() => {
    sirenSeqRef.current += 1;
    if (sirenHoldTimerRef.current) {
      clearTimeout(sirenHoldTimerRef.current);
      sirenHoldTimerRef.current = null;
    }
    setSirenHolding(false);
    if (sirenPlayerRef.current) {
      sirenPlayerRef.current.stop();
      sirenPlayerRef.current = null;
    }
    setSirenActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopSiren();
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      for (const timer of closingTimersRef.current) clearTimeout(timer);
      closingTimersRef.current = [];
      for (const timer of activatingTimersRef.current) clearTimeout(timer);
      activatingTimersRef.current = [];
    };
  }, [stopSiren]);

  const lastLocCapturedRef = useRef<string | null>(null);
  useEffect(() => {
    lastLocCapturedRef.current = incident?.location?.captured_at ?? null;
  }, [incident?.location?.captured_at]);

  useEffect(() => {
    if (mode !== 'active' || !api || !incident?.id) return;
    let alive = true;
    let pollPending = false;
    let gpsPending = false;
    const incidentId = incident.id;

    const fingerprint = (item: SOSIncident) => JSON.stringify([
      item.status,
      item.resolved_at,
      item.location?.captured_at,
      item.location?.latitude,
      item.location?.longitude,
      item.responses?.map(r => [r.user_id, r.status, r.updated_at]),
    ]);

    const poll = () => {
      if (pollPending || duressHiddenRef.current || AppState.currentState !== 'active') return;
      pollPending = true;
      void api.sosIncident(incidentId).then(latest => {
        if (!alive || duressHiddenRef.current) return;
        if (latest.status === 'active') {
          const prev = activeSosRef.current;
          if (!prev || prev.id !== latest.id || fingerprint(prev) !== fingerprint(latest)) {
            setIncident(current => (current?.id === incidentId ? latest : current));
            setActiveSos(latest);
          }
        }
      }).catch(() => undefined).finally(() => { pollPending = false; });
    };

    const quietRefreshGps = () => {
      if (gpsPending || duressHiddenRef.current || AppState.currentState !== 'active') return;
      gpsPending = true;
      void readSOSLocation().then(async loc => {
        if (!alive || !loc || duressHiddenRef.current) return;
        const prevAt = lastLocCapturedRef.current ? Date.parse(lastLocCapturedRef.current) : 0;
        const nextAt = Date.parse(loc.captured_at);
        if (Number.isFinite(prevAt) && Number.isFinite(nextAt) && nextAt <= prevAt + 5000) return;
        const updated = await api.attachSOSLocation(incidentId, loc);
        if (!alive || duressHiddenRef.current) return;
        if (updated.status === 'active') {
          lastLocCapturedRef.current = updated.location?.captured_at ?? loc.captured_at;
          setIncident(current => (current?.id === incidentId ? updated : current));
          setActiveSos(updated);
        }
      }).catch(() => undefined).finally(() => { gpsPending = false; });
    };

    const pollTimer = setInterval(poll, 6000);
    const gpsTimer = setInterval(quietRefreshGps, 30_000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        poll();
        quietRefreshGps();
      }
    });
    return () => {
      alive = false;
      clearInterval(pollTimer);
      clearInterval(gpsTimer);
      subscription.remove();
    };
  }, [mode, api, incident?.id, setActiveSos]);

  const activeJourneyRefId = incident?.journey_id ?? journeyId;
  useEffect(() => {
    if (mode !== 'active' || !api || !activeJourneyRefId) return;
    let alive = true;
    void api.journey(activeJourneyRefId).then(detail => {
      if (alive) setLinkedJourney(detail);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [mode, api, activeJourneyRefId]);

  const locLat = incident?.location?.latitude;
  const locLng = incident?.location?.longitude;
  useEffect(() => {
    if (mode !== 'active' || locLat == null || locLng == null) return;
    const key = `${locLat.toFixed(4)},${locLng.toFixed(4)}`;
    let alive = true;
    void reverseGeocodeSOS(locLat, locLng).then(result => {
      if (alive && result) setSosAddress({ key, ...result });
    });
    return () => { alive = false; };
  }, [mode, locLat, locLng]);

  useEffect(() => {
    if (mode !== 'sending' && mode !== 'active' && panel !== 'safe') return;
    const tick = () => {
      const now = Date.now();
      setClock(now);
      if (mode === 'sending' && now >= deadline) void send();
    };
    const timer = setInterval(tick, mode === 'sending' ? 125 : 1000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') tick(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [mode, panel, deadline, send]);

  const leave = () => router.canGoBack() ? router.back() : router.replace('/');
  useEffect(() => {
    if (Platform.OS !== 'android' || (mode !== 'sending' && mode !== 'activating' && mode !== 'closing' && !panel)) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (panel && !action.busy) setPanel(null);
      return true;
    });
    return () => subscription.remove();
  }, [mode, panel, action.busy]);

  function start(silent = false) {
    if (!api) return;
    addHaloBreadcrumb('sos', 'SOS countdown started', { silent, has_journey: Boolean(journeyId) });
    const now = Date.now();
    setClock(now);
    setDeadline(now + SECONDS * 1000);
    sent.current = false;
    locationAttempt.current = readSOSLocation()
      .then(loc => {
        if (loc) setLastCapturedLocation(loc);
        return loc;
      })
      .catch(err => {
        reportHaloError('sos', err, { critical: true, extra: { stage: 'initial_gps_read' } });
        return null;
      });
    setLocationPending(true);
    setDigits('');
    setPinError('');
    setNotice('');
    action.clear();
    setMode('sending');
    if (!silent && Platform.OS === 'ios') Vibration.vibrate();
    if (!silent && Platform.OS === 'android') {
      const permission = 'android.permission.VIBRATE' as Parameters<typeof PermissionsAndroid.check>[0];
      void PermissionsAndroid.check(permission).then(allowed => { if (allowed) Vibration.vibrate(70); }).catch(() => {});
    }
  }

  function cancel() {
    locationAttempt.current = null;
    setLocationPending(false);
    setMode('ready');
    setDigits('');
    setPinError('');
    setNotice('SOS cancelled.');
  }

  function cancelCountdown() {
    if (!sent.current && currentTimeMs() < deadline) cancel();
  }

  function buildResolvedSummary(active: SOSIncident) {
    const names = [
      ...(manager ? [manager] : []),
      ...available.map(c => c.name.split(' ')[0]),
    ];
    const recipientSummary = names.length
      ? names.length <= 2
        ? names.join(' & ')
        : `${names.slice(0, 2).join(', ')} +${names.length - 2}`
      : null;
    return {
      startedAt: active.started_at,
      endedAt: new Date().toISOString(),
      recipientCount: active.recipient_count ?? 0,
      recipientSummary,
      followUps: available
        .filter((c): c is EmergencyContact & { halo_user_id: number } => Boolean(c.halo_user_id))
        .slice(0, 3)
        .map(c => ({ id: c.halo_user_id, name: c.name, relationship: c.relationship })),
    };
  }

  function playSafeTransition(
    snapshot: {
      startedAt: string;
      endedAt: string;
      recipientCount: number;
      recipientSummary: string | null;
      followUps: { id: number; name: string; relationship?: string }[];
    },
    work?: () => Promise<void>,
  ) {
    for (const timer of closingTimersRef.current) clearTimeout(timer);
    closingTimersRef.current = [];
    stopSiren();
    setClosingSummary(snapshot.recipientCount > 0 ? snapshot.recipientSummary : null);
    setClosingStage('closing');
    setPanel(null);
    setNotice('');
    setMode('closing');

    const startedAtMs = Date.parse(snapshot.endedAt);
    const minClosingMs = 680;
    const notifiedHoldMs = 760;

    const finish = (elapsedMs = 0) => {
      const wait = Math.max(0, minClosingMs - elapsedMs);
      const t1 = setTimeout(() => {
        hapticSafe();
        setClosingStage('notified');
        const t2 = setTimeout(() => {
          setResolvedSummary(snapshot);
          setMode('resolved');
        }, notifiedHoldMs);
        closingTimersRef.current.push(t2);
      }, wait);
      closingTimersRef.current.push(t1);
    };

    if (!work) {
      finish();
      return;
    }
    void action.run(async () => {
      try {
        await work();
      } catch (err) {
        reportHaloError('sos', err, { critical: true, extra: { stage: 'resolve_sos' } });
        setMode('active');
        setPanel('safe');
        throw err;
      }
      setLocationPending(false);
      setIncident(null);
      setActiveSos(null);
      finish(Number.isFinite(startedAtMs) ? Date.now() - startedAtMs : 0);
    });
  }

  function resolve() {
    if (!api || !incident) return;
    const snapshot = buildResolvedSummary(incident);
    const incidentId = incident.id;
    const hadLocation = Boolean(incident.location);
    const startedMs = Date.parse(incident.started_at);
    addHaloBreadcrumb('sos', 'SOS resolve requested', { had_location: hadLocation });
    playSafeTransition(snapshot, async () => {
      await api.resolveSOS(incidentId);
      const durationSeconds = Number.isFinite(startedMs) ? Math.max(0, Math.round((Date.now() - startedMs) / 1000)) : 0;
      trackEvent('sos_cancelled', { had_location: hadLocation, duration_seconds: durationSeconds });
    });
  }

  async function refreshSOSLocation() {
    if (!api || !incident || refreshingLocation) return;
    setRefreshingLocation(true);
    setNotice('');
    addHaloBreadcrumb('sos', 'SOS manual GPS refresh requested');
    try {
      const loc = await readSOSLocation();
      if (!loc) {
        reportHaloError('sos', new Error('Manual SOS GPS refresh returned null'), {
          critical: true,
          extra: { stage: 'refresh_location_null' },
        });
        setNotice('Couldn’t get a new GPS reading.');
        return;
      }
      const prevCapturedAt = incident.location?.captured_at ?? null;
      const updated = await api.attachSOSLocation(incident.id, loc);
      setIncident(current => current?.id === incident.id && current.status === 'active' ? updated : current);
      setActiveSos(updated);
      if (prevCapturedAt && updated.location?.captured_at === prevCapturedAt) {
        setNotice(`Still showing the latest reading from ${formatTime(prevCapturedAt)}.`);
      }
    } catch (err) {
      reportHaloError('sos', err, { critical: true, extra: { stage: 'refresh_location' } });
      setNotice('Couldn’t update location. Try again in a moment.');
    } finally {
      setRefreshingLocation(false);
    }
  }

  function shareSOSLocation() {
    if (!incident?.location) return;
    const { latitude, longitude, captured_at } = incident.location;
    const locKey = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
    const addressLine = sosAddress?.key === locKey ? sosAddress.short : null;
    const activeTrip = (linkedJourney && linkedJourney.id === (incident.journey_id ?? journeyId) ? linkedJourney : undefined)
      ?? data?.journeys.find(j => j.id === (incident.journey_id ?? journeyId) && j.sender_id === userId);
    const tripCtx = formatJourneyContext(activeTrip);
    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latitude},${longitude}`)}`;
    const lines = [
      'I triggered an SOS on Halo.',
      addressLine ? `Location: ${addressLine}` : null,
      tripCtx ? `Trip: ${tripCtx.summary}` : null,
      `Map (${formatTime(captured_at)}): ${mapsUrl}`,
    ].filter(Boolean);
    void Share.share({ message: lines.join('\n') }).catch(() => undefined);
  }

  function triggerSilentDuress() {
    stopSiren();
    duressHiddenRef.current = true;
    const wasSending = mode === 'sending';
    const pendingReading = locationAttempt.current;
    locationAttempt.current = null;
    setLocationPending(false);
    setPanel(null);
    setDigits('');
    setPinError('');
    if (!wasSending && incident) {
      playSafeTransition(buildResolvedSummary(incident));
    } else {
      setMode('ready');
      setNotice('SOS cancelled.');
    }

    if (!api) return;
    if (wasSending && !sent.current) {
      sent.current = true;
      void api.startSOS(journeyId, shiftId).catch(error => {
        if (journeyId && error instanceof ApiError && error.status === 404) {
          return api.startSOS(undefined, shiftId);
        }
        throw error;
      }).then(async active => {
        trackEvent('sos_triggered', { has_journey: Boolean(journeyId) });
        hapticWarning();
        hideSosForDuress(active.id);
        setActiveSos(active);
        setIncident(active);
        const loc = (pendingReading ? await pendingReading.catch(() => null) : null)
          ?? (await readSOSLocation().catch(() => null));
        if (loc && !active.location) {
          await api.attachSOSLocation(active.id, loc).catch(() => undefined);
        }
      }).catch(() => undefined);
    } else if (incident) {
      hideSosForDuress(incident.id);
      // Keep the incident ACTIVE on the server and silently refresh location.
      void readSOSLocation()
        .then(loc => (loc ? api.attachSOSLocation(incident.id, loc) : undefined))
        .catch(() => undefined);
    }
  }

  function pressDigit(value: string) {
    if (action.busy || (mode === 'sending' && (sent.current || clock >= deadline))) return;
    setPinError('');
    if (value === 'delete') { setDigits(digits.slice(0, -1)); return; }
    const next = digits + value;
    if (next.length < 4) { setDigits(next); return; }
    setDigits('');
    if (duressPin && next === duressPin) {
      triggerSilentDuress();
      return;
    }
    if (next !== pin) { setPinError('That PIN didn’t match.'); return; }
    if (mode === 'sending') cancel();
    else resolve();
  }

  function openPhone(url: string) {
    setNotice('');
    void Linking.openURL(url).catch(error => setNotice(Platform.OS === 'web'
      ? 'Open the dialer or messaging app on your phone.'
      : errorMessage(error)));
  }

  function openOfflineSmsForContact(target?: { id: string; phone: string }) {
    const activeTrip = (linkedJourney && linkedJourney.id === (incident?.journey_id ?? journeyId) ? linkedJourney : undefined)
      ?? data?.journeys.find(j => j.id === (incident?.journey_id ?? journeyId) && j.sender_id === userId);
    const tripCtx = formatJourneyContext(activeTrip);
    const loc = incident?.location ?? lastCapturedLocation;
    const url = buildSingleSosSmsUrl({
      phone: target?.phone,
      location: loc,
      tripSummary: tripCtx?.summary ?? null,
    });
    trackEvent('sos_sms_fallback_opened', {
      recipient_count: target ? 1 : 0,
      has_location: Boolean(loc),
    });
    openPhone(url);
  }

  function openOfflineSmsFallback() {
    const smsTargets = collectSmsContacts(contacts);
    if (smsTargets.length <= 1) {
      openOfflineSmsForContact(smsTargets[0]);
      return;
    }
    setNotice('');
    setPanel('sms-fallback');
  }

  if (chatTarget) return <PersonalConversation {...chatTarget} sosActive={mode === 'active'} onBack={() => setChatTarget(null)} />;

  if (panel === 'nearby') return <NearbyHelp onBack={() => setPanel(null)} />;

  if (panel === 'helping-hands') return <HelpingHands onBack={() => setPanel(null)} />;

  if (panel === 'medical-id') {
    const fullName = [data?.me.first_name, data?.me.last_name].filter(Boolean).join(' ') || 'Halo user';
    return (
      <MedicalIDCard
        fullName={fullName}
        phoneNumber={data?.me.phone_number || undefined}
        portrait={avatarChoice ?? undefined}
        medicalId={medicalId}
        contacts={contacts}
        onClose={() => setPanel(null)}
        onEditProfile={() => {
          setPanel(null);
          router.navigate('/account');
        }}
      />
    );
  }

  if (panel === 'contacts') return <SOSContacts contacts={contacts} circles={data?.circles ?? []}
    onChange={next => { setContacts(next); void refresh(); }} onBack={() => setPanel(null)} />;

  if (panel === 'fake' || panel === 'fake-connected') {
    return (
      <FakeCallFlow
        userId={userId}
        suggestedNames={contacts.map(c => c.name)}
        onClose={() => setPanel(null)}
      />
    );
  }

  if (panel === 'sms-fallback') {
    const smsTargets = collectSmsContacts(contacts);
    const hasCapturedLoc = Boolean(incident?.location ?? lastCapturedLocation);
    return (
      <SOSPage
        dark
        compact
        footer={
          <View style={styles.smsSheetFooter}>
            <Button
              label={`Call ${emergencyNumber}`}
              icon="call-outline"
              variant="danger"
              style={styles.danger}
              onPress={() => openPhone(`tel:${emergencyNumber}`)}
            />
          </View>
        }
      >
        <View style={styles.darkTopBar}>
          <Close dark onPress={() => { setPanel(null); setNotice(''); }} />
          <View style={styles.locStatusPill}>
            <View style={[styles.locDot, hasCapturedLoc ? styles.locDotReady : styles.locDotOff]} />
            <Quiet style={styles.locStatusText}>
              {hasCapturedLoc ? 'GPS link included' : 'Offline SMS'}
            </Quiet>
          </View>
        </View>

        <View style={styles.smsSheetHeader}>
          <Text maxFontSizeMultiplier={1.12} accessibilityRole="header" style={styles.smsSheetTitle}>
            Send SOS via SMS
          </Text>
          <Copy style={styles.smsSheetSub}>
            Choose a contact to open your messaging app with your alert pre-filled.
          </Copy>
        </View>

        <Notice text={notice} />

        <View style={styles.smsSheetList}>
          {smsTargets.map((target, index) => {
            const fullContact = contacts.find(c => c.id === target.id);
            const subtitle = fullContact?.relationship?.trim() || target.phone;
            return (
              <Pressable
                key={target.id}
                accessibilityRole="button"
                accessibilityLabel={`Message ${target.name} with SOS`}
                onPress={() => openOfflineSmsForContact(target)}
                style={({ pressed }) => [
                  styles.smsSheetRow,
                  index > 0 && styles.smsSheetDivider,
                  pressed && styles.dim,
                ]}
              >
                <Avatar name={target.name} size={42} />
                <View style={styles.fill}>
                  <Strong numberOfLines={1} style={styles.smsSheetName}>{target.name}</Strong>
                  <Quiet numberOfLines={1} style={styles.smsSheetMeta}>{subtitle}</Quiet>
                </View>
                <View style={styles.smsSheetAction}>
                  <Icon name="message-outline" size={15} tint={INK} />
                  <Strong style={styles.smsSheetActionText}>Message</Strong>
                </View>
              </Pressable>
            );
          })}
        </View>
      </SOSPage>
    );
  }

  if (panel === 'reach-contacts') {
    const linkedCount = contacts.filter(c => Boolean(c.halo_user_id && members.includes(c.halo_user_id))).length;
    const reachStartedMs = incident ? Date.parse(incident.started_at) : 0;
    const reachElapsedSec = incident && clock > 0 ? Math.max(0, Math.floor((clock - reachStartedMs) / 1000)) : 0;
    const reachElapsed = `${String(Math.floor(reachElapsedSec / 60)).padStart(2, '0')}:${String(reachElapsedSec % 60).padStart(2, '0')}`;
    return <SOSPage compact>
      <View style={styles.activeHeader}>
        <Close onPress={() => { setPanel(null); setNotice(''); }} />
        <View style={styles.activeBadgePill}>
          <View style={styles.activeBadgeDot} />
          <Strong numberOfLines={1} style={styles.activeBadgeText}>
            {incident ? `SOS ACTIVE · ${reachElapsed}` : 'SOS ACTIVE'}
          </Strong>
        </View>
      </View>
      <View style={styles.intro}>
        <Title compact>Reach your contacts</Title>
        <Copy>Call directly, message on Halo, or send an SMS.</Copy>
      </View>
      {contacts.length ? (
        <View style={styles.reachSummary}>
          <Icon name="people-outline" size={15} tint={color.lilacText} />
          <Quiet style={styles.reachSummaryText}>
            {contacts.length} {contacts.length === 1 ? 'contact' : 'contacts'}
            {linkedCount ? ` · ${linkedCount} linked on Halo` : ' · SMS & call only'}
          </Quiet>
        </View>
      ) : null}
      <Notice text={notice} />
      {contacts.length ? contacts.map(contact => {
        const isLinked = Boolean(contact.halo_user_id && members.includes(contact.halo_user_id));
        return (
          <View key={contact.id} style={[styles.card, styles.reachCard]}>
            <View style={styles.contactIdentity}>
              <Avatar name={contact.name} size={44} />
              <View style={styles.fill}>
                <Strong numberOfLines={1}>{contact.name}</Strong>
                <Quiet numberOfLines={1} style={styles.small}>
                  {contact.relationship || contact.phone_number}
                </Quiet>
              </View>
              <View style={[styles.channelBadge, isLinked ? styles.channelBadgeHalo : styles.channelBadgeSms]}>
                <Strong style={isLinked ? styles.channelTextHalo : styles.channelTextSms}>
                  {isLinked ? 'Halo' : 'SMS'}
                </Strong>
              </View>
            </View>
            <View style={styles.contactActions}>
              {contact.phone_number ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`Call ${contact.name}`}
                  onPress={() => openPhone(`tel:${contact.phone_number}`)}
                  style={({ pressed }) => [styles.reachAction, styles.reachCall, pressed && styles.dim]}>
                  <Icon name="call-outline" size={18} tint={BRICK} />
                  <Strong style={styles.reachCallText}>Call</Strong>
                </Pressable>
              ) : null}
              {isLinked || contact.phone_number ? (
                <Pressable accessibilityRole="button" accessibilityLabel={isLinked ? `Message ${contact.name} on Halo` : `Text ${contact.name}`}
                  onPress={() => {
                    if (isLinked && contact.halo_user_id) {
                      setChatTarget({
                        thread: `dm:${contact.halo_user_id}`,
                        title: contact.name,
                        subtitle: contact.relationship || 'Emergency contact',
                        avatarName: contact.name,
                      });
                    } else if (contact.phone_number) {
                      openPhone(`sms:${contact.phone_number}`);
                    }
                  }}
                  style={({ pressed }) => [styles.reachAction, isLinked && styles.reachHalo, pressed && styles.dim]}>
                  <Icon name="message-outline" size={18} tint={isLinked ? color.violet : color.ink} />
                  <Strong style={isLinked ? styles.reachHaloText : styles.reachSmsText}>
                    {isLinked ? 'Message' : 'Text'}
                  </Strong>
                </Pressable>
              ) : null}
            </View>
          </View>
        );
      }) : (
        <View style={[styles.card, styles.reachEmpty]}>
          <Icon name="people-outline" size={24} tint={color.muted} />
          <Strong>No emergency contacts yet</Strong>
          <Quiet style={styles.centerText}>Add contacts in settings to reach them quickly during an SOS.</Quiet>
          <Button label="Manage contacts" variant="secondary" onPress={() => setPanel('contacts')} />
        </View>
      )}
    </SOSPage>;
  }

  if (mode === 'sending' || panel === 'safe') {
    const closing = panel === 'safe';
    const canCancel = closing || (!action.busy && !action.error && remaining > 0);
    const failed = !closing && Boolean(action.error);
    const alertNames = [
      ...(manager ? [manager] : []),
      ...available.map(c => c.name.split(' ')[0]),
    ];
    const alertSummary = alertNames.length
      ? alertNames.length <= 2
        ? alertNames.join(' & ')
        : `${alertNames.slice(0, 2).join(', ')} +${alertNames.length - 2}`
      : null;
    const elapsedSec = closing && incident && clock > 0 ? Math.max(0, Math.floor((clock - Date.parse(incident.started_at)) / 1000)) : 0;
    const elapsedLabel = `${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(elapsedSec % 60).padStart(2, '0')}`;
    const hasLoc = Boolean(incident?.location);
    const smsTargets = failed ? collectSmsContacts(contacts) : [];
    const showKeypad = Boolean(pin && canCancel);

    return (
      <SOSPage
        tone={closing ? 'safe' : 'active'}
        footer={
          <View style={styles.sosDock}>
            {closing ? (
              !pin ? (
                <>
                  <Button label="Confirm I’m safe" icon="checkmark" style={styles.safeConfirmBtn} busy={action.busy} onPress={resolve} />
                  <Button
                    label="Keep SOS active"
                    variant="secondary"
                    disabled={action.busy}
                    onPress={() => { setPanel(null); action.clear(); }}
                  />
                </>
              ) : (
                <Button
                  label="Keep SOS active"
                  variant="secondary"
                  disabled={action.busy}
                  onPress={() => { setPanel(null); action.clear(); }}
                />
              )
            ) : (
              <>
                <Button
                  label={failed ? 'Retry SOS' : 'Send SOS now'}
                  variant="danger"
                  style={styles.danger}
                  busy={action.busy}
                  onPress={() => { if (failed) sent.current = false; void send(); }}
                />
                {!pin && canCancel ? (
                  <Button
                    label="Cancel alert"
                    variant="secondary"
                    onPress={cancelCountdown}
                  />
                ) : null}
                {failed ? (
                  <>
                    <Button
                      label={smsTargets.length > 1 ? `Send SOS via SMS (${smsTargets.length})` : 'Send SOS via SMS'}
                      icon="message-outline"
                      variant="secondary"
                      onPress={openOfflineSmsFallback}
                    />
                    <Button
                      label={`Call ${emergencyNumber}`}
                      variant="secondary"
                      onPress={() => openPhone(`tel:${emergencyNumber}`)}
                    />
                  </>
                ) : null}
              </>
            )}
          </View>
        }
      >
        <View style={styles.revampTopBar}>
          {closing ? (
            <>
              <Close onPress={() => { if (!action.busy) { setPanel(null); action.clear(); } }} />
              <View style={styles.safeStatusPill}>
                <View style={styles.safeStatusDot} />
                <Strong style={styles.safeStatusPillText}>CLOSING ALERT</Strong>
              </View>
            </>
          ) : (
            <>
              <View style={styles.activeBadgePill}>
                <View style={styles.activeBadgeDot} />
                <Strong style={styles.activeBadgeText}>SENDING SOS</Strong>
              </View>
              <View style={styles.gpsLightPill}>
                <View style={[styles.freshDot, hasLoc ? styles.freshDotLive : locationPending ? styles.freshDotStale : styles.freshDotOff]} />
                <Quiet numberOfLines={1} style={styles.gpsLightText}>
                  {hasLoc ? 'GPS ready' : locationPending ? 'Finding GPS…' : 'GPS optional'}
                </Quiet>
              </View>
            </>
          )}
        </View>

        <View style={[styles.revampBody, showKeypad && styles.revampBodyCompact]}>
          {closing ? (
            showKeypad ? (
              <View style={styles.compactSafeCard}>
                <View style={styles.compactSafeSeal}>
                  <Icon name="checkmark" size={20} tint="#167262" />
                </View>
                <View style={styles.fill}>
                  <Text maxFontSizeMultiplier={1.1} accessibilityRole="header" style={styles.compactHeaderTitle}>
                    Are you safe?
                  </Text>
                  <Quiet numberOfLines={1} style={styles.compactHeaderSub}>
                    Active {elapsedLabel}{alertSummary ? ` · Notifies ${alertSummary}` : ''}
                  </Quiet>
                </View>
              </View>
            ) : (
              <SafeSlideIn delay={0} offset={16}>
                <View style={styles.safeRevampHero}>
                  <View style={styles.safeSealHalo}>
                    <View style={styles.safeSealCore}>
                      <Icon name="checkmark" size={34} tint="#167262" />
                    </View>
                  </View>
                  <Text maxFontSizeMultiplier={1.1} accessibilityRole="header" style={styles.revampTitle}>
                    Are you safe?
                  </Text>
                  <Copy style={styles.revampSub}>
                    {alertSummary
                      ? 'Confirm to close this alert and let your contacts know you’re okay.'
                      : 'Confirm to end this active SOS alert on your device.'}
                  </Copy>
                </View>
              </SafeSlideIn>
            )
          ) : showKeypad ? (
            <View style={styles.compactCountdownCard}>
              <Countdown compact remaining={remaining} fraction={(deadline - clock) / (SECONDS * 1000)} busy={action.busy} failed={failed} />
              <View style={styles.fill}>
                <Text maxFontSizeMultiplier={1.1} accessibilityRole="header" style={styles.compactHeaderTitle}>
                  {failed ? 'Alert didn’t send' : 'Alerting contacts'}
                </Text>
                <Quiet numberOfLines={1} style={styles.compactHeaderSub}>
                  {alertSummary ? alertSummary : 'Recording SOS on this device'}
                </Quiet>
              </View>
            </View>
          ) : (
            <SafeSlideIn delay={0} offset={14}>
              <View style={styles.countdownHero}>
                <Text maxFontSizeMultiplier={1.1} accessibilityRole="header" style={styles.revampTitle}>
                  {failed ? 'Alert didn’t send.' : 'Alerting in…'}
                </Text>
                <Countdown remaining={remaining} fraction={(deadline - clock) / (SECONDS * 1000)} busy={action.busy} failed={failed} />
              </View>
            </SafeSlideIn>
          )}

          {!showKeypad ? (
            closing ? (
              <SafeSlideIn delay={70} offset={14}>
                <View style={styles.safeInfoCard}>
                  <View style={styles.safeTimeRow}>
                    <Quiet style={styles.safeInfoKey}>Active duration</Quiet>
                    <Strong style={styles.safeDurationText}>{elapsedLabel}</Strong>
                  </View>
                  <View style={styles.safeCardDivider} />
                  <View style={styles.safeNotifiedRow}>
                    {alertNames.length ? (
                      <AvatarStack names={alertNames.slice(0, 3)} size={30} />
                    ) : (
                      <View style={styles.infoIconCircle}>
                        <Icon name="people-outline" size={16} tint="#167262" />
                      </View>
                    )}
                    <Quiet style={styles.safeNotifiedText}>
                      {alertSummary ? (
                        <>Notifies <Strong style={{ color: '#134A3F' }}>{alertSummary}</Strong> that you’re safe</>
                      ) : (
                        'No linked in-app contacts to notify'
                      )}
                    </Quiet>
                  </View>
                </View>
              </SafeSlideIn>
            ) : (
              <SafeSlideIn delay={70} offset={14}>
                <View style={styles.countdownInfoCard}>
                  {alertNames.length ? (
                    <AvatarStack names={alertNames.slice(0, 3)} size={34} />
                  ) : (
                    <View style={styles.infoIconCircleRed}>
                      <Icon name="people-outline" size={17} tint={BRICK} />
                    </View>
                  )}
                  <View style={styles.fill}>
                    <Strong numberOfLines={1} style={styles.inlineName}>
                      {alertSummary ? alertSummary : 'No linked contacts yet'}
                    </Strong>
                    <Quiet numberOfLines={1} style={styles.small}>
                      {alertSummary
                        ? 'Alert & live location sent on Halo'
                        : 'Recorded on this device only'}
                    </Quiet>
                  </View>
                </View>
              </SafeSlideIn>
            )
          ) : null}

          {showKeypad ? (
            <View style={styles.keypadStage}>
              <Keypad
                light
                accent={closing ? 'emerald' : 'red'}
                digits={digits}
                error={pinError}
                onDigit={pressDigit}
                prompt={closing ? 'Enter your PIN to confirm you’re safe' : 'Enter your PIN to cancel SOS'}
              />
            </View>
          ) : null}

          {action.error ? (
            <View style={styles.revampErrorBanner}>
              <Icon name="warning-outline" size={16} tint={BRICK} />
              <Quiet style={styles.revampErrorText}>{action.error}</Quiet>
            </View>
          ) : null}
        </View>
      </SOSPage>
    );
  }

  if (mode === 'activating') {
    const alertNames = [
      ...(manager ? [manager] : []),
      ...available.map(c => c.name.split(' ')[0]),
    ];
    const alertSummary = alertNames.length
      ? alertNames.length <= 2
        ? alertNames.join(' & ')
        : `${alertNames.slice(0, 2).join(', ')} +${alertNames.length - 2}`
      : null;
    const isSent = activatingStage === 'sent';
    const subtitle = alertSummary
      ? isSent
        ? `Sent to ${alertSummary}`
        : `Alerting ${alertSummary}`
      : isSent
        ? 'Opening live view…'
        : 'Starting your SOS alert…';
    return (
      <SOSPage tone="active">
        <ActivatingBreathView
          sent={isSent}
          names={alertNames}
          title={isSent ? (alertSummary ? 'Help is alerted.' : 'SOS is active.') : 'Sending your SOS…'}
          subtitle={subtitle}
        />
      </SOSPage>
    );
  }

  if (mode === 'closing') {
    const notified = closingStage === 'notified';
    const alertNames = [
      ...(manager ? [manager] : []),
      ...available.map(c => c.name.split(' ')[0]),
    ];
    const audienceLine = closingSummary
      ? notified
        ? `Sent to ${closingSummary}`
        : `Updating ${closingSummary}`
      : notified
        ? 'Your alert is closed'
        : 'Wrapping up this alert…';
    return (
      <SOSPage tone="safe">
        <ClosingBreathView
          notified={notified}
          names={alertNames}
          title={notified ? 'Everyone’s notified.' : 'Closing your alert…'}
          subtitle={audienceLine}
        />
      </SOSPage>
    );
  }

  if (mode === 'resolved' && resolvedSummary) {
    const durationSec = Math.max(0, Math.floor((Date.parse(resolvedSummary.endedAt) - Date.parse(resolvedSummary.startedAt)) / 1000));
    const mins = Math.floor(durationSec / 60);
    const secs = durationSec % 60;
    const durationLabel = mins > 0
      ? `${mins}m ${String(secs).padStart(2, '0')}s`
      : `${secs}s`;
    const followUps = resolvedSummary.followUps;
    const notifiedNames = followUps.map(f => f.name);
    const notifiedSummary = resolvedSummary.recipientCount > 0 && resolvedSummary.recipientSummary
      ? resolvedSummary.recipientSummary
      : resolvedSummary.recipientCount > 0
        ? `${resolvedSummary.recipientCount} ${resolvedSummary.recipientCount === 1 ? 'contact' : 'contacts'}`
        : null;

    return <SOSPage
      compact
      tone="safe"
      footer={
        <SafeSlideIn delay={220} offset={18}>
          <View style={styles.sosDock}>
            <Button
              label="Done"
              icon="checkmark"
              style={styles.safeConfirmBtn}
              onPress={() => router.dismissTo('/')}
            />
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setResolvedSummary(null);
                setMode('ready');
                setNotice('');
              }}
              style={({ pressed }) => [styles.quietSafeLink, pressed && styles.dim]}
            >
              <Strong style={styles.quietSafeLinkText}>Return to SOS</Strong>
            </Pressable>
          </View>
        </SafeSlideIn>
      }
    >
      {/* Serene breathing hero */}
      <SafeSlideIn delay={0} offset={22}>
        <View style={styles.safeCenteredHero}>
          <SafeCelebration size={Math.min(182, Math.max(148, width * 0.46))} />
          <Text maxFontSizeMultiplier={1.12} accessibilityRole="header" style={styles.safeEditorialTitle}>
            You’re safe.
          </Text>
          <Copy style={styles.safeEditorialSub}>
            Take a breath. Your alert is closed.
          </Copy>
        </View>
      </SafeSlideIn>

      {/* Calm 2-row summary card */}
      <SafeSlideIn delay={95} offset={20}>
        <View style={styles.safeSummaryCard}>
          <View style={styles.safeTimeRow}>
            <Strong style={styles.safeDurationText}>Active for {durationLabel}</Strong>
            <Quiet style={styles.safeRangeText}>
              {formatTime(resolvedSummary.startedAt)} → {formatTime(resolvedSummary.endedAt)}
            </Quiet>
          </View>
          <View style={styles.safeCardDivider} />
          {resolvedSummary.recipientCount > 0 && notifiedSummary ? (
            <View style={styles.safeNotifiedRow}>
              {notifiedNames.length ? <AvatarStack names={notifiedNames} size={28} /> : null}
              <Quiet style={styles.safeNotifiedText}>
                Safe update sent to <Strong style={{ color: '#134A3F' }}>{notifiedSummary}</Strong>
              </Quiet>
            </View>
          ) : (
            <Quiet style={styles.safeNotifiedText}>
              Recorded on this device · No in-app alerts were active.
            </Quiet>
          )}
        </View>
      </SafeSlideIn>

      {/* Optional check-in note */}
      {followUps.length ? (
        <SafeSlideIn delay={165} offset={20}>
          <View style={styles.followSection}>
            <View style={styles.followHeaderRow}>
              <Strong style={styles.followEyebrow}>SEND A QUICK NOTE</Strong>
              <Quiet style={styles.small}>Optional</Quiet>
            </View>
            <View style={styles.followListCard}>
              {followUps.map((person, idx) => {
                const first = person.name.split(' ')[0];
                return (
                  <Pressable
                    key={person.id}
                    accessibilityRole="button"
                    onPress={() => setChatTarget({
                      thread: `dm:${person.id}`,
                      title: person.name,
                      subtitle: person.relationship || 'Emergency contact',
                      avatarName: person.name,
                    })}
                    style={({ pressed }) => [styles.followItemRow, idx > 0 && styles.inlineContactDivider, pressed && styles.dim]}
                  >
                    <Avatar name={person.name} size={40} />
                    <View style={styles.fill}>
                      <Strong numberOfLines={1} style={styles.inlineName}>{first}</Strong>
                      <Quiet numberOfLines={1} style={styles.small}>
                        {person.relationship || 'Emergency contact'}
                      </Quiet>
                    </View>
                    <View style={styles.followMsgPill}>
                      <Icon name="message-outline" size={14} tint="#146353" />
                      <Strong style={styles.followMsgText}>Message</Strong>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </SafeSlideIn>
      ) : null}
    </SOSPage>;
  }

  if (mode === 'active' && incident) {
    const startedMs = Date.parse(incident.started_at);
    const nowMs = clock > 0 ? clock : startedMs;
    const activeSec = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
    const activeElapsed = `${String(Math.floor(activeSec / 60)).padStart(2, '0')}:${String(activeSec % 60).padStart(2, '0')}`;
    const sortedContacts = [...contacts].sort((a, b) => {
      const aLinked = Boolean(a.halo_user_id && members.includes(a.halo_user_id));
      const bLinked = Boolean(b.halo_user_id && members.includes(b.halo_user_id));
      return Number(bLinked) - Number(aLinked);
    });
    const visibleContacts = sortedContacts.slice(0, 3);
    const linkedCount = sortedContacts.filter(c => Boolean(c.halo_user_id && members.includes(c.halo_user_id))).length;
    const alertedCount = incident.recipient_count ?? linkedCount;
    const responseByUser = new Map<number, SOSResponderUpdate>(
      (incident.responses ?? []).map(r => [r.user_id, r]),
    );
    const loc = incident.location;
    const locKey = loc ? `${loc.latitude.toFixed(4)},${loc.longitude.toFixed(4)}` : '';
    const activeAddress = loc && sosAddress?.key === locKey ? sosAddress : null;
    const locTime = loc ? formatTime(loc.captured_at) : '';
    const locAccuracy = loc?.accuracy != null ? `±${Math.ceil(loc.accuracy)} m` : '';
    const freshness = sosFreshness(loc?.captured_at, nowMs);
    const activeTrip = (linkedJourney && linkedJourney.id === (incident.journey_id ?? journeyId) ? linkedJourney : undefined)
      ?? data?.journeys.find(j => j.id === (incident.journey_id ?? journeyId) && j.sender_id === userId);
    const tripCtx = formatJourneyContext(activeTrip);
    const userPortrait = profileAvatar ?? avatarChoice ?? undefined;
    const userDisplayName = data?.me.first_name || profileName || 'You';

    const openMaps = () => {
      if (!loc) return;
      void Linking.openURL(
        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${loc.latitude},${loc.longitude}`)}`,
      ).catch(() => setNotice('Couldn’t open Maps on this device.'));
    };

    const copyAddress = async () => {
      if (!loc) return;
      const textToCopy = activeAddress
        ? `${activeAddress.short} (${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)})`
        : `${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}`;
      const ok = await copyTextSafely(textToCopy);
      if (ok) {
        hapticWarning();
        setAddressCopied(true);
        if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = setTimeout(() => setAddressCopied(false), 2000);
      } else {
        setNotice('Couldn’t copy address on this device.');
      }
    };

    const beginSirenHold = () => {
      if (sirenActive) {
        stopSiren();
        return;
      }
      setSirenHolding(true);
      sirenHoldTimerRef.current = setTimeout(() => {
        sirenHoldTimerRef.current = null;
        setSirenHolding(false);
        hapticWarning();
        const token = ++sirenSeqRef.current;
        void startSirenPlayer().then(player => {
          if (sirenSeqRef.current !== token) {
            player?.stop();
            return;
          }
          if (!player) {
            reportHaloError('sos', new Error('SOS siren player unavailable'), {
              critical: true,
              extra: { stage: 'siren_start' },
            });
            setNotice('Siren isn’t available on this build.');
            return;
          }
          sirenPlayerRef.current = player;
          setSirenActive(true);
        });
      }, 950);
    };

    const endSirenHold = () => {
      if (sirenHoldTimerRef.current) {
        clearTimeout(sirenHoldTimerRef.current);
        sirenHoldTimerRef.current = null;
      }
      setSirenHolding(false);
    };

    const freshnessDotStyle = freshness.tone === 'live'
      ? styles.freshDotLive
      : freshness.tone === 'stale'
        ? styles.freshDotStale
        : styles.freshDotOff;
    const freshnessTextStyle = freshness.tone === 'stale'
      ? styles.freshTextStale
      : styles.locSubText;

    return <SOSPage
      compact
      tone="active"
      scrollEnabled={!mapInteracting}
      footer={
        <SafeSlideIn delay={150} offset={16}>
          <View style={styles.sosDock}>
          <Button
            label={`Call ${emergencyNumber}`}
            icon="call-outline"
            variant="danger"
            style={styles.danger}
            onPress={() => openPhone(`tel:${emergencyNumber}`)}
          />
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [styles.safeButton, pressed && styles.dim]}
            onPress={() => {
              action.clear(); setPinError(''); setDigits(''); setClock(Date.now()); setPanel('safe');
            }}
          >
            <Strong style={styles.safeText}>{pin ? 'I’m safe · cancel with PIN' : 'I’m safe'}</Strong>
          </Pressable>
          </View>
        </SafeSlideIn>
      }
    >
      {/* Clean top bar */}
      <View style={styles.activeHeader}>
        <View style={styles.activeBadgePill}>
          <View style={styles.activeBadgeDot} />
          <Strong numberOfLines={1} style={styles.activeBadgeText}>SOS ACTIVE · {activeElapsed}</Strong>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Minimize SOS screen. Your alert stays active in the background."
          onPress={leave}
          style={({ pressed }) => [styles.close, pressed && styles.dim]}
        >
          <Text maxFontSizeMultiplier={1.2} style={styles.closeText}>×</Text>
        </Pressable>
      </View>

      {sirenActive ? (
        <Pressable
          accessibilityRole="button"
          onPress={stopSiren}
          style={({ pressed }) => [styles.sirenBanner, pressed && styles.dim]}
        >
          <View style={styles.sirenBannerLeft}>
            <Icon name="volume-high-outline" size={18} tint={color.white} />
            <Strong style={styles.sirenBannerText}>Emergency siren sounding</Strong>
          </View>
          <View style={styles.sirenStopPill}>
            <Strong style={styles.sirenStopText}>Stop</Strong>
          </View>
        </Pressable>
      ) : null}

      <Notice text={notice} />

      {/* Centerpiece Hero Map Card */}
      <SafeSlideIn delay={0} offset={18}>
      <View style={styles.locCard}>
        {loc ? (
          <PreviewMap
            points={[[loc.longitude, loc.latitude]]}
            accent="sos"
            height={s(248)}
            embedded
            interactive
            onInteractChange={setMapInteracting}
            accuracyMeters={loc.accuracy}
            avatarName={userDisplayName}
            avatarPortrait={userPortrait}
          />
        ) : (
          <View style={styles.locPlaceholderWrap}>
            <LocationPanel label={locationPending ? 'Finding your location…' : 'Location unavailable'} />
          </View>
        )}

        <View style={styles.locBody}>
          <Pressable
            accessibilityRole="button"
            disabled={!loc}
            onPress={() => void copyAddress()}
            style={({ pressed }) => [styles.locAddressTap, pressed && styles.dim]}
          >
            <View style={styles.locAddressLine}>
              <Strong numberOfLines={1} style={styles.locTitle}>
                {addressCopied
                  ? 'Address copied'
                  : activeAddress
                    ? activeAddress.short
                    : loc
                      ? `${loc.latitude.toFixed(4)}, ${loc.longitude.toFixed(4)}`
                      : locationPending
                        ? 'Finding your location…'
                        : 'Location unavailable'}
              </Strong>
              {loc ? (
                <Icon
                  name={addressCopied ? 'checkmark' : 'copy-outline'}
                  size={15}
                  tint={addressCopied ? '#167262' : color.muted}
                />
              ) : null}
            </View>
            <View style={styles.freshInline}>
              <View style={[styles.freshDot, freshnessDotStyle]} />
              <Quiet numberOfLines={1} style={freshnessTextStyle}>
                {loc
                  ? [freshness.label, locTime, locAccuracy].filter(Boolean).join(' · ')
                  : 'Tap Refresh to retry GPS'}
              </Quiet>
            </View>
          </Pressable>

          {tripCtx ? (
            <View style={styles.tripContextStrip}>
              <Icon name="route-outline" size={14} tint={color.muted} />
              <Quiet numberOfLines={1} style={styles.tripContextText}>{tripCtx.summary}</Quiet>
            </View>
          ) : null}
        </View>

        {/* Clean divider-separated action bar (no bulky grey pill boxes) */}
        <View style={styles.locActionBar}>
          <Pressable
            accessibilityRole="button"
            disabled={refreshingLocation}
            onPress={() => void refreshSOSLocation()}
            style={({ pressed }) => [styles.locBarBtn, pressed && styles.dim]}
          >
            {refreshingLocation ? (
              <ActivityIndicator size="small" color={color.ink} />
            ) : (
              <RefreshGlyph tint={color.ink} />
            )}
            <Strong style={styles.locBarText}>Refresh</Strong>
          </Pressable>

          {loc ? (
            <>
              <View style={styles.locBarDivider} />
              <Pressable
                accessibilityRole="button"
                onPress={shareSOSLocation}
                style={({ pressed }) => [styles.locBarBtn, pressed && styles.dim]}
              >
                <ShareGlyph tint={color.ink} />
                <Strong style={styles.locBarText}>Share</Strong>
              </Pressable>
              <View style={styles.locBarDivider} />
              <Pressable
                accessibilityRole="button"
                onPress={openMaps}
                style={({ pressed }) => [styles.locBarBtn, pressed && styles.dim]}
              >
                <Icon name="directions-outline" size={15} tint={color.ink} />
                <Strong style={styles.locBarText}>Maps</Strong>
              </Pressable>
            </>
          ) : null}
        </View>
      </View>
      </SafeSlideIn>

      {/* Alerted Contacts */}
      <SafeSlideIn delay={65} offset={16}>
      <View style={styles.contactsSection}>
        <View style={styles.contactsHeader}>
          <Strong style={styles.sectionEyebrow}>
            {alertedCount ? `ALERTED · ${alertedCount}` : 'EMERGENCY CONTACTS'}
          </Strong>
          {contacts.length > 3 ? (
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => { setPanel('reach-contacts'); setNotice(''); }}>
              <Strong style={styles.seeAllLink}>See all ({contacts.length}) ›</Strong>
            </Pressable>
          ) : contacts.length === 0 ? (
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setPanel('contacts')}>
              <Strong style={styles.seeAllLink}>Add ›</Strong>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.contactsCard}>
          {manager ? (
            <View style={[styles.inlineContactRow, visibleContacts.length > 0 && styles.inlineContactDivider]}>
              <Avatar name={manager} size={42} />
              <View style={styles.fill}>
                <Strong numberOfLines={1} style={styles.inlineName}>{manager}</Strong>
                <View style={styles.statusRow}>
                  {acknowledged ? <View style={[styles.statusDot, styles.statusDotResponding]} /> : null}
                  <Quiet numberOfLines={1} style={acknowledged ? styles.statusTextResponding : styles.statusTextWaiting}>
                    {acknowledged ? 'Responding · Shift manager' : 'Shift manager'}
                  </Quiet>
                </View>
              </View>
            </View>
          ) : null}

          {visibleContacts.length ? visibleContacts.map((contact, idx) => {
            const isLinked = Boolean(contact.halo_user_id && members.includes(contact.halo_user_id));
            const resp = contact.halo_user_id ? responseByUser.get(contact.halo_user_id) : undefined;
            const respMeta = resp ? responderStatusMeta(resp.status) : null;
            const statusLabel = respMeta && resp
              ? `${respMeta.label} · ${formatTime(resp.updated_at)}`
              : isLinked
                ? 'In-app alert sent'
                : 'SMS / call only';
            const dotStyle = respMeta?.tone === 'on_my_way' || respMeta?.tone === 'calling'
              ? styles.statusDotResponding
              : styles.statusDotSeen;
            const labelStyle = respMeta?.tone === 'on_my_way' || respMeta?.tone === 'calling'
              ? styles.statusTextResponding
              : respMeta?.tone === 'seen'
                ? styles.statusTextSeen
                : styles.statusTextWaiting;

            return (
              <View key={contact.id} style={[styles.inlineContactRow, (idx > 0 || Boolean(manager)) && styles.inlineContactDivider]}>
                <Avatar name={contact.name} size={42} />
                <View style={styles.fill}>
                  <Strong numberOfLines={1} style={styles.inlineName}>{contact.name}</Strong>
                  <View style={styles.statusRow}>
                    {respMeta ? <View style={[styles.statusDot, dotStyle]} /> : null}
                    <Quiet numberOfLines={1} style={labelStyle}>{statusLabel}</Quiet>
                  </View>
                </View>
                <View style={styles.inlineActionGroup}>
                  {contact.phone_number ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Call ${contact.name}`}
                      onPress={() => openPhone(`tel:${contact.phone_number}`)}
                      style={({ pressed }) => [styles.contactPillBtn, styles.contactPillCall, pressed && styles.dim]}
                    >
                      <Icon name="call-outline" size={14} tint={BRICK} />
                      <Strong style={styles.contactPillCallText}>Call</Strong>
                    </Pressable>
                  ) : null}
                  {isLinked || contact.phone_number ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={isLinked ? `Message ${contact.name} on Halo` : `Text ${contact.name}`}
                      onPress={() => {
                        if (isLinked && contact.halo_user_id) {
                          setChatTarget({
                            thread: `dm:${contact.halo_user_id}`,
                            title: contact.name,
                            subtitle: contact.relationship || 'Emergency contact',
                            avatarName: contact.name,
                          });
                        } else if (contact.phone_number) {
                          openPhone(`sms:${contact.phone_number}`);
                        }
                      }}
                      style={({ pressed }) => [styles.contactPillBtn, styles.contactPillSms, pressed && styles.dim]}
                    >
                      <Icon name="message-outline" size={14} tint={color.ink} />
                      <Strong style={styles.contactPillSmsText}>
                        {isLinked ? 'Chat' : 'Text'}
                      </Strong>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            );
          }) : !manager ? (
            <Quiet style={styles.emptyContactsCopy}>No contacts saved yet. Add one for in-app alerts.</Quiet>
          ) : null}
        </View>
      </View>
      </SafeSlideIn>

      {/* Two clean side-by-side tools: Nearby help & Siren */}
      <SafeSlideIn delay={120} offset={14}>
      <View style={styles.quickToolsRow}>
        <Pressable
          accessibilityRole="button"
          onPress={() => { trackEvent('nearby_help_opened', { source: 'sos_active' }); setPanel('nearby'); }}
          style={({ pressed }) => [styles.toolCard, pressed && styles.dim]}
        >
          <View style={styles.toolIconCircle}>
            <Icon name="locate-outline" size={18} tint={color.ink} />
          </View>
          <View style={styles.toolCardCopy}>
            <Strong numberOfLines={1} style={styles.toolCardTitle}>Nearby help</Strong>
            <Quiet numberOfLines={1} style={styles.toolCardSub}>Hospitals & police</Quiet>
          </View>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={sirenActive ? 'Stop emergency siren' : 'Hold to sound emergency siren'}
          onPressIn={beginSirenHold}
          onPressOut={endSirenHold}
          style={({ pressed }) => [
            styles.toolCard,
            sirenActive && styles.toolCardSirenOn,
            sirenHolding && styles.toolCardSirenHold,
            pressed && styles.dim,
          ]}
        >
          <View style={[styles.toolIconCircle, sirenActive && styles.toolIconSirenOn]}>
            <Icon name="volume-high-outline" size={18} tint={sirenActive ? color.white : color.ink} />
          </View>
          <View style={styles.toolCardCopy}>
            <Strong numberOfLines={1} style={sirenActive ? styles.toolCardTitleOn : styles.toolCardTitle}>
              {sirenActive ? 'Siren on' : 'Siren'}
            </Strong>
            <Quiet numberOfLines={1} style={sirenActive ? styles.toolCardSubOn : styles.toolCardSub}>
              {sirenActive ? 'Tap to stop' : sirenHolding ? 'Keep holding…' : 'Hold to sound'}
            </Quiet>
          </View>
        </Pressable>
      </View>
      </SafeSlideIn>
    </SOSPage>;
  }

  return <SOSPage ready onReadyLayout={setReadyViewportHeight}>
    <View style={[styles.readyBand, { minHeight: readyBandHeight }]}>
      <View onLayout={event => setReadyTopHeight(event.nativeEvent.layout.height)}>
        <View style={styles.readyHeader}><Close onPress={leave} /><Strong style={styles.lightLabel}>SOS</Strong></View>
        <View style={[styles.intro, styles.center, styles.readyIntro]}>
          <Title compact>Need help?</Title>
          <Copy style={styles.centerText}>{manager ? 'Hold to alert your manager and emergency contacts with your location.' : 'Hold to alert your emergency contacts and share your location.'}</Copy>
        </View>
      </View>
    </View>
    <View style={{ alignSelf: 'center', flexShrink: 0, transform: [{ translateY: -Math.min(32, height * 0.04) }] }}>
      <SOSHold size={holdSize} retentionOffset={Math.max(width, height)} disabled={!api} onComplete={start} />
    </View>
    <View style={[styles.readyBand, styles.readyBottom, { minHeight: readyBandHeight }]}>
      <View style={styles.actions} onLayout={event => setReadyBottomHeight(event.nativeEvent.layout.height)}>
        <View style={[styles.card, styles.audience]}>
          {available.length ? <AvatarStack names={available.slice(0, 2).map(contact => contact.name)} size={28} /> :
            <Icon name="people-outline" tint={color.violet} />}
          <View style={styles.fill}>
            <Strong style={styles.cardHeading}>{manager ? manager+' · Manager' : 'Emergency contacts'}</Strong>
            <Quiet style={styles.small}>{manager ? 'Shift manager + '+available.length+' linked contacts' : available.length ? `${available.length} linked to receive in-app alerts` : 'Link contacts to receive in-app alerts'}</Quiet>
          </View>
          <Button label="Edit" variant="link" onPress={() => setPanel('contacts')} />
        </View>
        <View style={styles.tools}>
          <Tool label={`Call ${emergencyNumber}`} icon="call-outline" red onPress={() => openPhone(`tel:${emergencyNumber}`)} />
          <Tool label="Silent alert" icon="warning-outline" onPress={() => start(true)} disabled={!api} />
          <Tool label="Fake call" icon="call-outline" onPress={() => setPanel('fake')} />
        </View>
        <View style={styles.secondaryLinks}>
          <Button label="Medical ID" variant="link" icon="person-circle-outline" onPress={() => { trackEvent('medical_id_opened', { source: 'sos_ready' }); setPanel('medical-id'); }} />
          <Button label="Nearby help" variant="link" icon="locate-outline" onPress={() => { trackEvent('nearby_help_opened', { source: 'sos_ready' }); setPanel('nearby'); }} />
          <Button label="Helping hands" variant="link" icon="people-outline" onPress={() => setPanel('helping-hands')} />
        </View>
        <Notice text={notice} />
      </View>
    </View>
  </SOSPage>;
}


const styles = StyleSheet.create({
  sosDock: { paddingHorizontal: s(20), paddingTop: s(10), paddingBottom: s(10), gap: s(8), borderTopWidth: 1, borderColor: color.line, backgroundColor: PAPER },
  revampTopBar: { minHeight: s(44), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(10) },
  gpsLightPill: { flexDirection: 'row', alignItems: 'center', gap: s(6), backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: '#ECE0E6', borderRadius: 999, paddingHorizontal: s(11), paddingVertical: s(6) },
  gpsLightText: { fontSize: sf(12), lineHeight: sf(16), color: color.muted },
  safeStatusPill: { flexDirection: 'row', alignItems: 'center', gap: s(6), backgroundColor: '#E5F4EC', borderWidth: 1, borderColor: '#C5E2D2', borderRadius: 999, paddingHorizontal: s(12), paddingVertical: s(6) },
  safeStatusDot: { width: 6.5, height: 6.5, borderRadius: 3.25, backgroundColor: '#167262' },
  safeStatusPillText: { color: '#146353', fontSize: sf(11), letterSpacing: 0.9 },
  revampBody: { flexGrow: 1, justifyContent: 'center', gap: s(22), paddingVertical: s(14) },
  revampBodyCompact: { justifyContent: 'flex-start', gap: s(18), paddingTop: s(10), paddingBottom: s(10) },
  countdownHero: { alignItems: 'center', gap: s(18) },
  safeRevampHero: { alignItems: 'center', gap: s(12), paddingHorizontal: s(8) },
  safeSealHalo: { width: s(100), height: s(100), borderRadius: s(50), backgroundColor: 'rgba(216, 239, 226, 0.72)', borderWidth: 1, borderColor: '#C5E2D2', alignItems: 'center', justifyContent: 'center', marginBottom: s(4) },
  safeSealCore: { width: s(74), height: s(74), borderRadius: s(37), backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: '#CEE6D9', alignItems: 'center', justifyContent: 'center', boxShadow: '0 10px 24px rgba(22, 114, 98, 0.14)' },
  revampTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(36), lineHeight: sf(42), letterSpacing: -1.0, color: color.ink, textAlign: 'center' },
  revampSub: { textAlign: 'center', color: color.muted, fontSize: sf(15), lineHeight: sf(22), maxWidth: s(300) },
  compactCountdownCard: { flexDirection: 'row', alignItems: 'center', gap: s(14), backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: '#F0DCE0', borderRadius: s(20), padding: s(13), boxShadow: '0 6px 18px rgba(48, 19, 51, 0.04)' },
  compactSafeCard: { flexDirection: 'row', alignItems: 'center', gap: s(13), backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: '#DAEBE1', borderRadius: s(20), padding: s(14), boxShadow: '0 6px 18px rgba(22, 114, 98, 0.05)' },
  compactSafeSeal: { width: s(46), height: s(46), borderRadius: s(23), backgroundColor: '#E8F6EE', borderWidth: 1, borderColor: '#C5E2D2', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  compactHeaderTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(22), lineHeight: sf(27), letterSpacing: -0.4, color: color.ink },
  compactHeaderSub: { fontSize: sf(12.5), lineHeight: sf(17), color: color.muted, fontVariant: ['tabular-nums'], marginTop: 1 },
  countdownInfoCard: { flexDirection: 'row', alignItems: 'center', gap: s(12), backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: '#ECE0E6', borderRadius: s(20), paddingHorizontal: s(15), paddingVertical: s(14), boxShadow: '0 6px 18px rgba(48, 19, 51, 0.04)' },
  safeInfoCard: { backgroundColor: '#FFFCFA', borderColor: '#DAEBE1', borderWidth: 1, borderRadius: s(20), paddingHorizontal: s(16), paddingVertical: s(15), gap: s(12), boxShadow: '0 6px 18px rgba(22, 114, 98, 0.05)' },
  safeInfoKey: { color: color.muted, fontSize: sf(14) },
  infoIconCircle: { width: s(34), height: s(34), borderRadius: s(17), backgroundColor: '#E8F6EE', alignItems: 'center', justifyContent: 'center' },
  infoIconCircleRed: { width: s(34), height: s(34), borderRadius: s(17), backgroundColor: '#FBECE8', alignItems: 'center', justifyContent: 'center' },
  keypadStage: { alignItems: 'center', paddingTop: s(4) },
  revampErrorBanner: { flexDirection: 'row', alignItems: 'center', gap: s(8), backgroundColor: '#FBECE8', borderWidth: 1, borderColor: '#ECC4BC', borderRadius: s(14), paddingHorizontal: s(14), paddingVertical: s(10) },
  revampErrorText: { flex: 1, fontSize: sf(13), lineHeight: sf(18), color: BRICK },
  activeBadgePill: { flexDirection: 'row', flexShrink: 0, alignItems: 'center', gap: s(7), backgroundColor: BRICK, borderRadius: 999, paddingHorizontal: s(14), paddingVertical: s(8), boxShadow: '0 6px 14px rgba(174, 48, 29, 0.22)' },
  activeBadgeDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#FFD6CE' },
  activeBadgeText: { color: color.white, fontSize: sf(11.5), lineHeight: sf(15), letterSpacing: 0.7, fontVariant: ['tabular-nums'] },
  sirenBanner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: BRICK, borderRadius: s(14), paddingHorizontal: s(14), paddingVertical: s(10), gap: s(10) },
  sirenBannerLeft: { flexDirection: 'row', alignItems: 'center', gap: s(8), flex: 1 },
  sirenBannerText: { color: color.white, fontSize: sf(13.5) },
  sirenStopPill: { backgroundColor: color.white, borderRadius: 999, paddingHorizontal: s(12), paddingVertical: s(4) },
  sirenStopText: { color: BRICK, fontSize: sf(12) },
  locCard: { backgroundColor: '#FFFCFA', borderColor: '#ECE2EC', borderWidth: 1, borderRadius: s(22), overflow: 'hidden', boxShadow: '0 8px 24px rgba(48, 19, 51, 0.06)' },
  locPlaceholderWrap: { padding: s(12), paddingBottom: 0 },
  locBody: { paddingHorizontal: s(16), paddingTop: s(14), paddingBottom: s(13), gap: s(8) },
  locAddressTap: { gap: s(4) },
  locAddressLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(10) },
  locTitle: { flex: 1, fontSize: sf(16.5), lineHeight: sf(22), letterSpacing: -0.2, color: color.ink },
  freshInline: { flexDirection: 'row', alignItems: 'center', gap: s(6) },
  locSubText: { fontSize: sf(12.5), lineHeight: sf(17), color: color.muted, fontVariant: ['tabular-nums'], flexShrink: 1 },
  freshDot: { width: 6.5, height: 6.5, borderRadius: 3.5, flexShrink: 0 },
  freshDotLive: { backgroundColor: '#167262' },
  freshDotStale: { backgroundColor: '#C97214' },
  freshDotOff: { backgroundColor: '#A191A9' },
  freshTextStale: { fontSize: sf(12.5), lineHeight: sf(17), color: '#8B4D09', fontVariant: ['tabular-nums'], flexShrink: 1 },
  tripContextStrip: { flexDirection: 'row', alignItems: 'center', gap: s(7), backgroundColor: '#F6F1F7', borderRadius: s(10), paddingHorizontal: s(10), paddingVertical: s(6), marginTop: s(2) },
  tripContextText: { flex: 1, fontSize: sf(12.5), lineHeight: sf(16), color: color.ink },
  locActionBar: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#ECE2EC', backgroundColor: '#FDF9FB' },
  locBarBtn: { flex: 1, minHeight: s(46), flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(6) },
  locBarDivider: { width: StyleSheet.hairlineWidth, height: s(20), backgroundColor: '#E4D8E5' },
  locBarText: { color: color.ink, fontSize: sf(13), lineHeight: sf(16) },
  contactsSection: { gap: s(8), paddingTop: s(2) },
  contactsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: s(4) },
  sectionEyebrow: { fontSize: sf(11), lineHeight: sf(15), letterSpacing: 1.0, color: color.muted },
  seeAllLink: { color: color.violet, fontSize: sf(13) },
  contactsCard: { backgroundColor: '#FFFCFA', borderColor: '#ECE2EC', borderWidth: 1, borderRadius: s(20), paddingHorizontal: s(14), paddingVertical: s(2) },
  inlineContactRow: { flexDirection: 'row', alignItems: 'center', gap: s(11), paddingVertical: s(12) },
  inlineContactDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#EFE6F0' },
  inlineName: { fontSize: sf(15.5), lineHeight: sf(20), color: color.ink },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: s(5), marginTop: 1 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusDotSeen: { backgroundColor: color.violet },
  statusDotResponding: { backgroundColor: '#167262' },
  statusTextWaiting: { fontSize: sf(12.5), lineHeight: sf(16), color: color.muted },
  statusTextSeen: { fontSize: sf(12.5), lineHeight: sf(16), color: color.lilacText },
  statusTextResponding: { fontSize: sf(12.5), lineHeight: sf(16), color: '#146353' },
  inlineActionGroup: { flexDirection: 'row', gap: s(6) },
  contactPillBtn: { minHeight: s(38), paddingHorizontal: s(12), borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(5) },
  contactPillCall: { backgroundColor: '#FBECE8' },
  contactPillCallText: { color: BRICK, fontSize: sf(13) },
  contactPillSms: { backgroundColor: '#F3EEF5' },
  contactPillSmsText: { color: color.ink, fontSize: sf(13) },
  quickToolsRow: { flexDirection: 'row', gap: s(10), paddingTop: s(2) },
  toolCard: { flex: 1, backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: '#ECE2EC', borderRadius: s(18), paddingHorizontal: s(13), paddingVertical: s(13), flexDirection: 'row', alignItems: 'center', gap: s(10), minHeight: s(62) },
  toolCardSirenOn: { backgroundColor: BRICK, borderColor: BRICK },
  toolCardSirenHold: { backgroundColor: '#FBECE8', borderColor: '#E5BEB5' },
  toolIconCircle: { width: s(36), height: s(36), borderRadius: s(18), backgroundColor: '#F4EEF5', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  toolIconSirenOn: { backgroundColor: 'rgba(255,255,255,0.22)' },
  toolCardCopy: { flex: 1, minWidth: 0, gap: 1 },
  toolCardTitle: { fontSize: sf(14), lineHeight: sf(18), color: color.ink },
  toolCardSub: { fontSize: sf(11.5), lineHeight: sf(15), color: color.muted },
  toolCardTitleOn: { fontSize: sf(14), lineHeight: sf(18), color: color.white },
  toolCardSubOn: { fontSize: sf(11.5), lineHeight: sf(15), color: '#FFE7E2' },
  emptyContactsCopy: { paddingVertical: s(12), fontSize: sf(13.5) },
  safeCenteredHero: { alignItems: 'center', paddingTop: s(34), paddingBottom: s(10), gap: s(8) },
  safeEditorialTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(38), lineHeight: sf(44), letterSpacing: -1.1, color: color.ink, textAlign: 'center' },
  safeEditorialSub: { fontSize: sf(15), lineHeight: sf(22), color: '#2F6658', textAlign: 'center' },
  safeSummaryCard: { backgroundColor: '#FFFCFA', borderColor: '#DAEBE1', borderWidth: 1, borderRadius: s(20), paddingHorizontal: s(16), paddingVertical: s(15), gap: s(12) },
  safeTimeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(10) },
  safeDurationText: { fontSize: sf(15), lineHeight: sf(20), color: color.ink, fontVariant: ['tabular-nums'] },
  safeRangeText: { fontSize: sf(13), lineHeight: sf(18), color: color.muted, fontVariant: ['tabular-nums'] },
  safeCardDivider: { height: StyleSheet.hairlineWidth, backgroundColor: '#E3EFE8' },
  safeNotifiedRow: { flexDirection: 'row', alignItems: 'center', gap: s(10) },
  safeNotifiedText: { flex: 1, fontSize: sf(13.5), lineHeight: sf(19), color: color.muted },
  followSection: { gap: s(8), marginTop: s(4) },
  followHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: s(4) },
  followEyebrow: { fontSize: sf(11), lineHeight: sf(15), letterSpacing: 1.0, color: color.muted },
  followListCard: { backgroundColor: '#FFFCFA', borderColor: color.line, borderWidth: 1, borderRadius: s(18), paddingHorizontal: s(13), paddingVertical: s(2) },
  followItemRow: { flexDirection: 'row', alignItems: 'center', gap: s(11), paddingVertical: s(11) },
  followMsgPill: { flexDirection: 'row', alignItems: 'center', gap: s(5), backgroundColor: '#E6F4EC', borderRadius: 999, paddingHorizontal: s(12), paddingVertical: s(7) },
  followMsgText: { fontSize: sf(12.5), lineHeight: sf(16), color: '#146353' },
  quietSafeLink: { minHeight: s(42), alignItems: 'center', justifyContent: 'center' },
  quietSafeLinkText: { color: '#5A5066', fontSize: sf(14.5) },
  readyBand: { flexGrow: 1, flexBasis: 0 },
  readyIntro: { marginTop: s(8) },
  readyBottom: { justifyContent: 'flex-end' },
  readyHeader: { minHeight: s(44), flexDirection: 'row', alignItems: 'center' },
  activeHeader: { minHeight: s(44), flexDirection: 'row', alignItems: 'center', gap: s(8), justifyContent: 'space-between' },
  lightLabel: { position: 'absolute', left: 50, right: 50, color: BRICK, textAlign: 'center', letterSpacing: 2, fontSize: sf(12) },
  darkLabel: { color: CORAL, textAlign: 'center', letterSpacing: 2, fontSize: sf(12) },
  close: { width: s(44), height: s(44), borderRadius: s(22), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFEFE', alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center' },
  closeText: { color: INK, fontSize: sf(26), lineHeight: sf(28) },
  intro: { gap: s(4) },
  center: { alignItems: 'center', paddingHorizontal: s(8) },
  centerText: { textAlign: 'center' },
  actions: { gap: s(10) },
  card: { backgroundColor: '#FFFEFE', borderColor: color.line, borderWidth: 1, borderRadius: s(17), padding: s(12) },
  audience: { flexDirection: 'row', alignItems: 'center', gap: s(8), paddingVertical: s(4) },
  fill: { flex: 1, minWidth: 0 },
  cardHeading: { fontSize: sf(14), lineHeight: sf(19) },
  small: { fontSize: sf(12), lineHeight: sf(16) },
  tools: { flexDirection: 'row', gap: s(6) },
  dim: { opacity: 0.65 },
  danger: { backgroundColor: BRICK },
  sending: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: s(30), paddingTop: s(6), paddingBottom: s(26) },
  darkTopBar: { minHeight: s(44), paddingTop: s(4), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  locStatusPill: { flexDirection: 'row', alignItems: 'center', gap: s(7), paddingHorizontal: s(12), paddingVertical: s(7), borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  locDot: { width: 7, height: 7, borderRadius: 3.5 },
  locDotReady: { backgroundColor: '#48C9A9' },
  locDotFinding: { backgroundColor: '#F5C46B' },
  locDotOff: { backgroundColor: '#9E93BD' },
  locStatusText: { color: '#EAE3F7', fontSize: sf(12), lineHeight: sf(15) },
  safeHero: { alignItems: 'center', gap: s(22) },
  safeShieldOuter: { width: s(142), height: s(142), borderRadius: s(71), backgroundColor: 'rgba(22, 114, 98, 0.22)', borderWidth: 1, borderColor: 'rgba(108, 212, 185, 0.34)', alignItems: 'center', justifyContent: 'center' },
  safeShieldInner: { width: s(100), height: s(100), borderRadius: s(50), backgroundColor: '#167262', alignItems: 'center', justifyContent: 'center' },
  darkSummaryCard: { width: '100%', borderRadius: s(20), borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: 'rgba(255,255,255,0.06)', paddingHorizontal: s(18), paddingVertical: s(16), gap: s(11) },
  darkSummaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  darkSummaryKey: { color: '#BEB5D6', fontSize: sf(13) },
  darkSummaryVal: { color: color.white, fontSize: sf(16), fontVariant: ['tabular-nums'] },
  darkSummaryDivider: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.12)' },
  darkSummaryNote: { color: '#EAE3F7', fontSize: sf(13.5), lineHeight: sf(19) },
  darkAudience: { alignItems: 'center', gap: s(11), paddingHorizontal: s(12) },
  darkAvatarRow: { flexDirection: 'row', alignItems: 'center' },
  darkAvatarRing: { borderWidth: 2, borderColor: INK, borderRadius: 999 },
  safeConfirmBtn: { backgroundColor: '#167262', minHeight: s(54), borderRadius: s(15) },
  darkGhostBtn: { width: '100%', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)', minHeight: s(52), borderRadius: s(15), alignItems: 'center', justifyContent: 'center', paddingHorizontal: s(16) },
  darkGhostText: { color: '#F2E8F9', fontSize: sf(15.5) },
  countdownGroup: { alignItems: 'center', gap: s(16) },
  darkCopy: { color: '#F2E8F9', textAlign: 'center', fontSize: sf(14), lineHeight: sf(19) },
  darkTitle: { fontFamily: 'PlayfairDisplay_800ExtraBold', color: color.white, fontSize: sf(38), textAlign: 'center' },
  lightButton: { backgroundColor: '#F5EAF9' },
  smsSheetHeader: { gap: s(6), paddingTop: s(6), paddingBottom: s(4) },
  smsSheetTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(32), lineHeight: sf(38), letterSpacing: -0.6, color: color.white },
  smsSheetSub: { color: '#C8BEDF', fontSize: sf(14), lineHeight: sf(20) },
  smsSheetList: {
    borderRadius: s(20),
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(255,255,255,0.06)',
    overflow: 'hidden',
  },
  smsSheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    paddingHorizontal: s(14),
    paddingVertical: s(13),
  },
  smsSheetDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.12)' },
  smsSheetName: { color: color.white, fontSize: sf(15), lineHeight: sf(20) },
  smsSheetMeta: { color: '#BEB5D6', fontSize: sf(12.5), lineHeight: sf(17) },
  smsSheetAction: {
    minHeight: s(36),
    paddingHorizontal: s(13),
    borderRadius: 999,
    backgroundColor: '#F5EAF9',
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
  },
  smsSheetActionText: { color: INK, fontSize: sf(13) },
  smsSheetFooter: { paddingHorizontal: s(20), paddingTop: s(10), paddingBottom: s(16) },
  reachCard: { gap: s(12), padding: s(14) },
  reachSummary: { flexDirection: 'row', alignItems: 'center', gap: s(7), alignSelf: 'flex-start', paddingHorizontal: s(11), paddingVertical: s(6), borderRadius: 999, backgroundColor: color.lilac },
  reachSummaryText: { fontSize: sf(12.5), lineHeight: sf(16), color: color.lilacText },
  reachEmpty: { alignItems: 'center', gap: s(8), paddingVertical: s(24), paddingHorizontal: s(18) },
  channelBadge: { paddingHorizontal: s(9), paddingVertical: s(4), borderRadius: 999 },
  channelBadgeHalo: { backgroundColor: '#EFE7FC', borderWidth: 1, borderColor: '#DCCBF5' },
  channelBadgeSms: { backgroundColor: '#F3EFF6', borderWidth: 1, borderColor: color.line },
  channelTextHalo: { fontSize: sf(11), lineHeight: sf(14), color: color.lilacText },
  channelTextSms: { fontSize: sf(11), lineHeight: sf(14), color: color.muted },
  contactIdentity: { flexDirection: 'row', alignItems: 'center', gap: s(11) },
  contactActions: { flexDirection: 'row', gap: s(8) },
  reachAction: { flex: 1, minHeight: s(46), borderWidth: 1, borderColor: color.line, borderRadius: s(12), backgroundColor: '#FFFCFA', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(6) },
  reachCall: { borderColor: '#EBC8C0', backgroundColor: '#FCEEE9' },
  reachCallText: { color: BRICK },
  reachHalo: { borderColor: '#CBB7F2', backgroundColor: '#F4EEFD' },
  reachHaloText: { color: color.violet },
  reachSmsText: { color: color.ink },
  safeButton: { borderRadius: s(14), minHeight: s(50), borderColor: '#0B6858', borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  safeText: { color: '#075C4E', textAlign: 'center', fontSize: sf(15) },
  secondaryLinks: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', columnGap: s(18), rowGap: s(4) },
});
