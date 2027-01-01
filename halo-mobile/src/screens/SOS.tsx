import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, AppState, BackHandler, Linking, PermissionsAndroid, Platform, Pressable, ScrollView, Share, StyleSheet, Text,
  useWindowDimensions, Vibration, View, type GestureResponderEvent,
} from 'react-native';
import Animated, {
  cancelAnimation, Easing, ReduceMotion, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { ApiError, type EmergencyContact, type Journey, type SOSIncident, type SOSLocation, type SOSResponderUpdate } from '../api';
import { FakeCallFlow } from '../components/FakeCallFlow';
import { MedicalIDCard } from '../components/MedicalIDCard';
import { PersonalConversation } from '../components/PersonalConversation';
import { PreviewMap } from '../components/RealJourneyMap';
import { Avatar, AvatarStack, Button, color, Copy, Icon, Notice, Quiet, Strong, Title, type IconName } from '../components/ui';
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
import { readDuressPin, readSOSPin } from '../sos-pin';
import { trackEvent } from '../analytics';
import { addHaloBreadcrumb, reportHaloError } from '../sentry';
import { BreathingRing } from '../components/Motion';
import { hapticSafe, hapticWarning } from '../haptics';
import { emergencyNumberForCountry, readUserCountry } from '../user-country';
import { DEFAULT_MEDICAL_ID, readAvatarChoice, readMedicalId, type MedicalId } from '../user-preferences';
import { HelpingHands } from './HelpingHands';
import { NearbyHelp } from './NearbyHelp';
import { SOSContacts } from './SOSContacts';

import { s, sf } from '../layout';
const INK = '#1A1736';
const BRICK = '#AE301D';
const CORAL = '#FF8C7C';
const PAPER = '#FFF9F6';
const SECONDS = 5;
const HOLD_DURATION_MS = 2000;
const HOLD_RING_LENGTH = 2 * Math.PI * 87;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);
const SAFE_CHECK_LENGTH = 90;
const SAFE_RING_LENGTH = 2 * Math.PI * 99;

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
  const [panel, setPanel] = useState<'contacts' | 'fake' | 'fake-connected' | 'reach-contacts' | 'safe' | 'nearby' | 'medical-id' | 'helping-hands' | null>(null);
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
    locationAttempt.current = readSOSLocation().catch(err => {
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

    return <SOSPage dark>
      <View style={styles.darkTopBar}>
        {closing ? (
          <Close dark onPress={() => { if (!action.busy) { setPanel(null); action.clear(); } }} />
        ) : (
          <View style={styles.locStatusPill}>
            <View style={[styles.locDot, hasLoc ? styles.locDotReady : locationPending ? styles.locDotFinding : styles.locDotOff]} />
            <Quiet style={styles.locStatusText}>
              {hasLoc ? 'Location attached' : locationPending ? 'Finding location…' : 'Alert sends with or without GPS'}
            </Quiet>
          </View>
        )}
      </View>
      <View style={styles.sending}>
        {closing ? (
          <View style={styles.safeHero}>
            <View style={styles.safeShieldOuter}>
              <View style={styles.safeShieldInner}>
                <Icon name="checkmark" size={50} tint="#FFFFFF" />
              </View>
            </View>
            <Text maxFontSizeMultiplier={1.1} accessibilityRole="header" style={styles.darkTitle}>Are you safe?</Text>
          </View>
        ) : (
          <View style={styles.countdownGroup}>
            <Strong style={styles.darkLabel}>SENDING SOS</Strong>
            <Countdown remaining={remaining} fraction={(deadline - clock) / (SECONDS * 1000)} busy={action.busy} failed={failed} />
          </View>
        )}

        {closing ? (
          <View style={styles.darkSummaryCard}>
            <View style={styles.darkSummaryRow}>
              <Quiet style={styles.darkSummaryKey}>Active for</Quiet>
              <Strong style={styles.darkSummaryVal}>{elapsedLabel}</Strong>
            </View>
            <View style={styles.darkSummaryDivider} />
            <Copy style={styles.darkSummaryNote}>
              {alertSummary
                ? `Closing notifies ${alertSummary} that you’re safe.`
                : 'Confirm to close this active SOS alert.'}
            </Copy>
          </View>
        ) : (
          <View style={styles.darkAudience}>
            {alertNames.length ? (
              <View style={styles.darkAvatarRow}>
                {alertNames.slice(0, 3).map((name, index) => (
                  <View key={`${name}-${index}`} style={[styles.darkAvatarRing, index > 0 && { marginLeft: s(-10) }]}>
                    <Avatar name={name} size={32} />
                  </View>
                ))}
              </View>
            ) : null}
            <Copy style={styles.darkCopy}>
              {alertSummary
                ? `Alerting ${alertSummary} on Halo`
                : 'Halo will record your SOS. No linked emergency contacts yet.'}
            </Copy>
          </View>
        )}

        {pin && canCancel ? (
          <Keypad digits={digits} error={pinError} onDigit={pressDigit}
            prompt={closing ? 'Enter your PIN to confirm.' : 'Accidental? Enter your PIN to cancel.'} />
        ) : null}
        {action.error ? <Copy style={styles.darkCopy}>{action.error}</Copy> : null}
      </View>
      <View style={styles.actions}>
        {closing ? (
          !pin ? (
            <>
              <Button label="Confirm I’m safe" icon="checkmark" style={styles.safeConfirmBtn} busy={action.busy} onPress={resolve} />
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: action.busy }}
                disabled={action.busy}
                onPress={() => { setPanel(null); action.clear(); }}
                style={({ pressed }) => [styles.darkGhostBtn, action.busy && styles.dim, pressed && styles.dim]}
              >
                <Strong style={styles.darkGhostText}>Keep SOS active</Strong>
              </Pressable>
            </>
          ) : null
        ) : (
          <>
            {!pin && canCancel ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => { if (!sent.current && Date.now() < deadline) cancel(); }}
                style={({ pressed }) => [styles.darkGhostBtn, pressed && styles.dim]}
              >
                <Strong style={styles.darkGhostText}>Cancel countdown</Strong>
              </Pressable>
            ) : null}
            <Button label={failed ? 'Retry SOS' : 'Send now'} variant="danger" style={styles.danger} busy={action.busy}
              onPress={() => { if (failed) sent.current = false; void send(); }} />
          </>
        )}
        {failed ? <Button label={`Call ${emergencyNumber}`} variant="secondary" style={styles.lightButton} onPress={() => openPhone(`tel:${emergencyNumber}`)} /> : null}
      </View>
    </SOSPage>;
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
        ? `Alert sent to ${alertSummary}`
        : `Alerting ${alertSummary} on Halo`
      : isSent
        ? 'Opening your live view…'
        : 'Starting your SOS alert…';
    return (
      <SOSPage dark>
        <ActivatingBreathView
          sent={isSent}
          title={isSent ? (alertSummary ? 'Help is alerted' : 'SOS is active') : 'Sending your SOS…'}
          subtitle={subtitle}
        />
      </SOSPage>
    );
  }

  if (mode === 'closing') {
    const notified = closingStage === 'notified';
    const audienceLine = closingSummary
      ? notified
        ? `Sent to ${closingSummary}`
        : `Letting ${closingSummary} know you’re safe`
      : notified
        ? 'Your alert is now closed'
        : 'Wrapping up your alert on this device';
    return (
      <SOSPage dark>
        <ClosingBreathView
          notified={notified}
          title={notified ? 'Everyone’s notified' : 'Closing your alert…'}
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

function SOSHold({ size, retentionOffset, disabled, onComplete }: {
  size: number; retentionOffset: number; disabled: boolean; onComplete: () => void;
}) {
  const targetSize = size * 0.65;
  const radius = targetSize / 2;
  const progress = useSharedValue(0);
  const buttonScale = useSharedValue(1);
  const [holding, setHolding] = useState(false);
  const sequence = useRef(0);
  const attempt = useRef<{
    id: number; pressedAt: number; releasedAt?: number; centerX: number; centerY: number; holding: boolean;
  } | null>(null);
  const ring = useAnimatedProps(() => {
    const fraction = progress.get();
    return { strokeDashoffset: HOLD_RING_LENGTH * (1 - fraction), opacity: fraction > 0 ? 1 : 0 };
  });
  const compression = useAnimatedStyle(() => ({ transform: [{ scale: buttonScale.get() }] }));

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') return;
      attempt.current = null;
      cancelAnimation(progress);
      progress.set(0);
      buttonScale.set(1);
      setHolding(false);
    });
    return () => {
      subscription.remove();
      attempt.current = null;
      cancelAnimation(progress);
      cancelAnimation(buttonScale);
    };
  }, [buttonScale, progress]);

  function complete(id: number) {
    if (attempt.current?.id !== id) return;
    attempt.current = null;
    onComplete();
  }

  function finishAnimation(id: number) {
    if (attempt.current?.holding) complete(id);
  }

  function begin(event: GestureResponderEvent) {
    const id = ++sequence.current;
    const { pageX, pageY, locationX, locationY, timestamp } = event.nativeEvent;
    if (Math.hypot(locationX - radius, locationY - radius) > radius) return;
    attempt.current = {
      id, pressedAt: timestamp ?? event.timeStamp, centerX: pageX - locationX + radius,
      centerY: pageY - locationY + radius, holding: true,
    };
    setHolding(true);
    const pressInDuration = 115;
    buttonScale.set(withSequence(
      withTiming(0.955, { duration: pressInDuration, easing: Easing.out(Easing.cubic) }),
      withTiming(0.925, { duration: HOLD_DURATION_MS - pressInDuration, easing: Easing.linear }),
    ));
    progress.set(0);
    progress.set(withTiming(1, { duration: HOLD_DURATION_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never },
      finished => { if (finished) scheduleOnRN(finishAnimation, id); }));
  }

  function release(event: GestureResponderEvent) {
    const current = attempt.current;
    if (!current) return;
    // A valid release can reach JS before the animation's completion callback.
    const releasedAt = current.releasedAt ?? event.nativeEvent.timestamp ?? event.timeStamp;
    const { pageX, pageY } = event.nativeEvent;
    const outside = Math.hypot(pageX - current.centerX, pageY - current.centerY) > radius;
    if (!outside && releasedAt - current.pressedAt >= HOLD_DURATION_MS) {
      complete(current.id);
    } else {
      attempt.current = null;
    }
  }

  function stop(event?: GestureResponderEvent) {
    if (attempt.current) {
      attempt.current.holding = false;
      // On web, onPress runs on click, after the pointer has already lifted.
      if (event) attempt.current.releasedAt = event.nativeEvent.timestamp ?? event.timeStamp;
    }
    cancelAnimation(progress);
    progress.set(0);
    buttonScale.set(withTiming(1, { duration: 160, easing: Easing.out(Easing.cubic) }));
    setHolding(false);
  }

  function move(event: GestureResponderEvent) {
    const current = attempt.current;
    if (!current?.holding) return;
    const { pageX, pageY } = event.nativeEvent;
    if (Math.hypot(pageX - current.centerX, pageY - current.centerY) > radius) {
      attempt.current = null;
      stop();
    }
  }

  return <View style={[styles.hold, { width: size, height: size }]}>
    <BreathingRing size={size * 0.72} color={CORAL} duration={3000} delay={0} maxScale={1.5} peakOpacity={0.2} active={!holding && !disabled} />
    <BreathingRing size={size * 0.72} color={CORAL} duration={3000} delay={1500} maxScale={1.5} peakOpacity={0.16} active={!holding && !disabled} />
    <Svg viewBox="0 0 240 240" width="100%" height="100%" style={StyleSheet.absoluteFill} aria-hidden>
      <Circle cx="120" cy="120" r="120" fill="#F9ECE8" />
      <Circle cx="120" cy="120" r="102" fill="#F8DFD9" />
      <Circle cx="120" cy="120" r="87" stroke="#F3BAB0" strokeWidth="6" fill="none" />
      <AnimatedCircle cx="120" cy="120" r="87" stroke={BRICK} strokeWidth="6" fill="none"
        strokeLinecap="round" strokeDasharray={HOLD_RING_LENGTH} animatedProps={ring} transform="rotate(-90 120 120)" />
    </Svg>
    <Pressable accessibilityRole="button" accessibilityLabel="Hold for 2 seconds to start SOS"
      accessibilityActions={[{ name: 'activate', label: 'Start the SOS countdown' }]}
      onAccessibilityAction={event => {
        if (!disabled && event.nativeEvent.actionName === 'activate') { attempt.current = null; onComplete(); }
      }}
      onPressIn={begin} onPressMove={move} onPressOut={stop} onPress={release} disabled={disabled}
      // Keep the responder until release so coming back inside cannot start another hold.
      cancelable={false} pressRetentionOffset={retentionOffset}
      style={[styles.holdTarget, { width: targetSize, height: targetSize }]}>
      <Animated.View pointerEvents="none" style={[styles.holdButton, holding && styles.holdPressed, compression]}>
        <Strong style={styles.holdTitle}>{holding ? 'Keep holding' : 'Hold'}</Strong>
        <Strong style={styles.holdDetail}>2 seconds</Strong>
      </Animated.View>
    </Pressable>
  </View>;
}

function RefreshGlyph({ tint }: { tint: string }) {
  return (
    <Svg width={s(15)} height={s(15)} viewBox="0 0 24 24" aria-hidden>
      <Path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" stroke={tint} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ShareGlyph({ tint }: { tint: string }) {
  return (
    <Svg width={s(15)} height={s(15)} viewBox="0 0 24 24" aria-hidden>
      <Path d="M12 15V3m0 0-4 4m4-4 4 4M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" stroke={tint} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function SOSPage({ dark = false, ready = false, compact = false, tone, scrollEnabled = true, onReadyLayout, footer, children }: {
  dark?: boolean; ready?: boolean; compact?: boolean; tone?: 'active' | 'safe'; scrollEnabled?: boolean; onReadyLayout?: (height: number) => void; footer?: ReactNode; children: ReactNode;
}) {
  const glow = ready
    ? { height: '75%' as const, top: '#F5D9D3', mid: '#F9E8E3', topOp: '0.75', midOp: '0.45' }
    : tone === 'active'
      ? { height: '34%' as const, top: '#F6DBD5', mid: '#FCEEEB', topOp: '0.72', midOp: '0.35' }
      : tone === 'safe'
        ? { height: '44%' as const, top: '#D8EFE2', mid: '#ECF7F1', topOp: '0.82', midOp: '0.4' }
        : null;
  return <SafeAreaView style={[styles.page, dark && styles.dark]} edges={['top', 'bottom']}>
    <StatusBar style={dark ? 'light' : 'dark'} />
    {glow && <Svg pointerEvents="none" width="100%" height={glow.height} style={StyleSheet.absoluteFill} aria-hidden>
      <Defs><LinearGradient id={`sosGlow-${tone ?? 'ready'}`} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={glow.top} stopOpacity={glow.topOp} />
        <Stop offset="0.55" stopColor={glow.mid} stopOpacity={glow.midOp} />
        <Stop offset="1" stopColor={PAPER} stopOpacity="0" />
      </LinearGradient></Defs>
      <Rect width="100%" height="100%" fill={`url(#sosGlow-${tone ?? 'ready'})`} />
    </Svg>}
    <ScrollView
      scrollEnabled={scrollEnabled}
      onLayout={ready ? event => onReadyLayout?.(event.nativeEvent.layout.height) : undefined}
      contentContainerStyle={[styles.content, compact && styles.compactContent, ready && styles.readyContent, footer ? styles.contentWithFooter : null]}
      keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
    {footer}
  </SafeAreaView>;
}

function Close({ onPress, dark }: { onPress: () => void; dark?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onPress}
    style={[styles.close, dark && styles.closeDark]}><Text maxFontSizeMultiplier={1.2} style={dark ? styles.white : styles.closeText}>×</Text></Pressable>;
}

function Tool({ label, icon, onPress, red, disabled }: {
  label: string; icon: IconName; onPress: () => void; red?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) =>
    [styles.tool, (pressed || disabled) && styles.dim]}>
    <Icon name={icon} size={17} tint={red ? BRICK : INK} /><Strong style={styles.toolText}>{label}</Strong>
  </Pressable>;
}

function SafeCelebration({ size }: { size: number }) {
  const scale = useSharedValue(0.86);
  const ringProgress = useSharedValue(0);
  const checkProgress = useSharedValue(0);

  useEffect(() => {
    scale.set(withSpring(1, { damping: 14, stiffness: 180, reduceMotion: ReduceMotion.System }));
    ringProgress.set(withTiming(1, { duration: 680, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
    checkProgress.set(withDelay(220, withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System })));
  }, [checkProgress, ringProgress, scale]);

  const wrapStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const ringProps = useAnimatedProps(() => ({ strokeDashoffset: SAFE_RING_LENGTH * (1 - ringProgress.get()) }));
  const checkProps = useAnimatedProps(() => ({ strokeDashoffset: SAFE_CHECK_LENGTH * (1 - checkProgress.get()) }));

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center', marginBottom: s(6) }, wrapStyle]}
    >
      <BreathingRing size={size * 0.68} color="#167262" duration={3400} delay={0} maxScale={1.58} peakOpacity={0.2} active />
      <BreathingRing size={size * 0.68} color="#167262" duration={3400} delay={1700} maxScale={1.58} peakOpacity={0.13} active />
      <Svg width={size} height={size} viewBox="0 0 256 256" aria-hidden>
        <Circle cx={128} cy={128} r={128} fill="#ECF7F1" />
        <AnimatedCircle
          cx={128}
          cy={128}
          r={99}
          fill="none"
          stroke="#167262"
          strokeWidth={5}
          strokeDasharray={SAFE_RING_LENGTH}
          animatedProps={ringProps}
          strokeLinecap="round"
          transform="rotate(-90 128 128)"
        />
        <Circle cx={128} cy={128} r={84} fill="#D5ECE0" />
        <Circle cx={128} cy={128} r={55} fill="#167262" />
        <AnimatedPath
          d="m102 130 18 18 34-38"
          fill="none"
          stroke="white"
          strokeWidth={8}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={SAFE_CHECK_LENGTH}
          animatedProps={checkProps}
        />
      </Svg>
    </Animated.View>
  );
}

function SafeSlideIn({ delay = 0, offset = 20, children }: { delay?: number; offset?: number; children: ReactNode }) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(0);
    const id = setTimeout(() => {
      progress.set(
        withTiming(1, {
          duration: 520,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        }),
      );
    }, delay);
    return () => {
      clearTimeout(id);
      cancelAnimation(progress);
    };
  }, [delay, progress]);

  const animatedStyle = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: p,
      transform: [{ translateY: offset * (1 - p) }],
    };
  });

  return <Animated.View style={animatedStyle}>{children}</Animated.View>;
}

function ActivatingBreathView({ sent, title, subtitle }: { sent: boolean; title: string; subtitle: string }) {
  const sealScale = useSharedValue(0.92);
  const textFade = useSharedValue(0);

  useEffect(() => {
    textFade.set(0);
    textFade.set(withTiming(1, { duration: 400, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
    sealScale.set(withTiming(sent ? 1.07 : 0.96, { duration: 380, easing: Easing.out(Easing.back(1.6)), reduceMotion: ReduceMotion.System }));
  }, [sent, sealScale, textFade]);

  const sealStyle = useAnimatedStyle(() => ({
    transform: [{ scale: sealScale.get() }],
  }));
  const textStyle = useAnimatedStyle(() => ({
    opacity: textFade.get(),
    transform: [{ translateY: 8 * (1 - textFade.get()) }],
  }));

  return (
    <View style={styles.closingCanvas}>
      <View style={styles.closingSealStage}>
        <BreathingRing size={s(104)} color={CORAL} duration={1900} delay={0} maxScale={1.6} peakOpacity={0.3} active />
        <BreathingRing size={s(104)} color={CORAL} duration={1900} delay={950} maxScale={1.6} peakOpacity={0.2} active />
        <Animated.View style={[styles.activatingSealOuter, sealStyle]}>
          <View style={styles.activatingSealInner}>
            {sent ? (
              <Icon name="radio-wave" size={34} tint={color.white} />
            ) : (
              <ActivityIndicator size="large" color={color.white} />
            )}
          </View>
        </Animated.View>
      </View>

      <Animated.View style={[styles.closingCopyWrap, textStyle]}>
        <Text maxFontSizeMultiplier={1.1} style={styles.closingTitle}>{title}</Text>
        <Copy style={styles.activatingSub}>{subtitle}</Copy>
      </Animated.View>
    </View>
  );
}

function ClosingBreathView({ notified, title, subtitle }: { notified: boolean; title: string; subtitle: string }) {
  const sealScale = useSharedValue(0.9);
  const textFade = useSharedValue(0);

  useEffect(() => {
    textFade.set(0);
    textFade.set(withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
    sealScale.set(withTiming(notified ? 1.06 : 0.96, { duration: 380, easing: Easing.out(Easing.back(1.6)), reduceMotion: ReduceMotion.System }));
  }, [notified, sealScale, textFade]);

  const sealStyle = useAnimatedStyle(() => ({
    transform: [{ scale: sealScale.get() }],
  }));
  const textStyle = useAnimatedStyle(() => ({
    opacity: textFade.get(),
    transform: [{ translateY: 8 * (1 - textFade.get()) }],
  }));

  return (
    <View style={styles.closingCanvas}>
      <View style={styles.closingSealStage}>
        <BreathingRing size={s(104)} color="#48C9A9" duration={2200} delay={0} maxScale={1.55} peakOpacity={0.28} active />
        <BreathingRing size={s(104)} color="#48C9A9" duration={2200} delay={1100} maxScale={1.55} peakOpacity={0.18} active />
        <Animated.View style={[styles.closingSealOuter, sealStyle]}>
          <View style={styles.closingSealInner}>
            {notified ? (
              <Icon name="checkmark" size={38} tint={color.white} />
            ) : (
              <ActivityIndicator size="large" color={color.white} />
            )}
          </View>
        </Animated.View>
      </View>

      <Animated.View style={[styles.closingCopyWrap, textStyle]}>
        <Text maxFontSizeMultiplier={1.1} style={styles.closingTitle}>{title}</Text>
        <Copy style={styles.closingSub}>{subtitle}</Copy>
      </Animated.View>
    </View>
  );
}

function Countdown({ remaining, fraction, busy, failed }: { remaining: number; fraction: number; busy: boolean; failed: boolean }) {
  const circumference = 2 * Math.PI * 60;
  return <View style={styles.countdown} accessibilityLabel={busy ? 'Sending SOS' : failed ? 'SOS could not be sent' : `${remaining} seconds`}>
    <BreathingRing size={s(164)} color={CORAL} duration={2400} delay={0} maxScale={1.34} peakOpacity={0.14} active={!busy && !failed} />
    <BreathingRing size={s(164)} color={CORAL} duration={2400} delay={1200} maxScale={1.34} peakOpacity={0.09} active={!busy && !failed} />
    <Svg viewBox="0 0 132 132" width="100%" height="100%" style={StyleSheet.absoluteFill} aria-hidden>
      <Circle cx="66" cy="66" r="60" stroke="rgba(255,140,124,0.14)" strokeWidth="10" fill="none" />
      <Circle cx="66" cy="66" r="60" stroke="#413B59" strokeWidth="6" fill="none" />
      <Circle cx="66" cy="66" r="60" stroke={CORAL} strokeWidth="6" fill="none" strokeLinecap="round"
        strokeDasharray={circumference} strokeDashoffset={circumference * (1 - Math.max(0, Math.min(1, fraction)))}
        transform="rotate(-90 66 66)" />
    </Svg>
    {busy ? <ActivityIndicator color={CORAL} /> : <Text maxFontSizeMultiplier={1.1} style={styles.countNumber}>{failed ? '!' : remaining}</Text>}
    <Quiet style={styles.darkCopy}>{busy ? 'Sending' : failed ? 'Try again' : 'seconds'}</Quiet>
  </View>;
}

const KEYPAD_KEYS: readonly { key: string; sub?: string }[] = [
  { key: '1' }, { key: '2', sub: 'ABC' }, { key: '3', sub: 'DEF' },
  { key: '4', sub: 'GHI' }, { key: '5', sub: 'JKL' }, { key: '6', sub: 'MNO' },
  { key: '7', sub: 'PQRS' }, { key: '8', sub: 'TUV' }, { key: '9', sub: 'WXYZ' },
  { key: '' }, { key: '0', sub: '+' }, { key: 'delete' },
];

function Keypad({ digits, error, onDigit, prompt }: { digits: string; error: string; onDigit: (key: string) => void; prompt: string }) {
  const { width, height } = useWindowDimensions();
  const compact = width < 360 || height < 700;
  const keySize = compact ? 60 : 70;
  const gap = compact ? 12 : 16;
  const gridWidth = keySize * 3 + gap * 2;
  const tap = (key: string) => {
    if (Platform.OS !== 'web') Vibration.vibrate(12);
    onDigit(key);
  };
  return <View style={styles.pin}>
    <Strong style={styles.pinTitle}>{prompt}</Strong>
    <View style={styles.dots} accessibilityLabel={`${digits.length} of 4 digits entered`}>
      {Array.from({ length: 4 }, (_, index) => (
        <View
          key={index}
          style={[
            styles.dot,
            error && styles.dotError,
            index < digits.length && (error ? styles.dotErrorOn : styles.dotOn),
          ]}
        />
      ))}
    </View>
    {error ? <Quiet style={styles.pinError}>{error}</Quiet> : <View style={styles.pinErrorSpacer} />}
    <View style={[styles.keys, { width: gridWidth, gap }]}>
      {KEYPAD_KEYS.map(({ key, sub }) => key ? (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityLabel={key === 'delete' ? 'Delete digit' : key}
          onPress={() => tap(key)}
          style={({ pressed }) => [
            styles.key,
            { width: keySize, height: keySize, borderRadius: keySize / 2 },
            key === 'delete' && styles.keyClear,
            pressed && (key === 'delete' ? styles.dim : styles.keyPressed),
          ]}
        >
          {key === 'delete' ? (
            <Svg width={24} height={24} viewBox="0 0 24 24" aria-hidden>
              <Path
                d="M9 6h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-6-6 6-6Zm3.5 3.5 5 5m0-5-5 5"
                stroke="#EAE3F7"
                strokeWidth={1.8}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          ) : (
            <>
              <Text maxFontSizeMultiplier={1.12} style={[styles.keyText, compact && { fontSize: 24, lineHeight: 28 }]}>{key}</Text>
              {sub ? <Text maxFontSizeMultiplier={1.12} style={styles.keySub}>{sub}</Text> : null}
            </>
          )}
        </Pressable>
      ) : <View key="spacer" style={{ width: keySize, height: keySize }} />)}
    </View>
  </View>;
}

function LocationPanel({ label }: { label: string }) {
  return <View style={styles.map}>
    <Svg viewBox="0 0 320 136" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" style={StyleSheet.absoluteFill} aria-hidden>
      <Rect width="320" height="136" fill="#F0EAF7" />
      <Rect x="36" y="15" width="48" height="34" rx="8" fill="#DFE6D4" />
      <Rect x="219" y="80" width="56" height="44" rx="8" fill="#DFE6D4" />
      <Path d="M-12 105 C62 71 101 124 162 106S259 112 332 81" stroke="#DAD1ED" strokeWidth="11" fill="none" />
      <Path d="M50 0v136M100 0v136M156 0v136M216 0v136M275 0v136M0 26h320M0 60h320M0 94h320M0 120h320"
        stroke="#FFFDFD" strokeWidth="5" fill="none" />
    </Svg>
    <View style={styles.mapPill}><Icon name="locate-outline" size={15} /><Strong style={styles.small}>{label}</Strong></View>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: PAPER },
  dark: { backgroundColor: INK },
  content: { flexGrow: 1, justifyContent: 'space-between', gap: s(12), paddingHorizontal: s(20), paddingTop: s(14), paddingBottom: s(16) },
  compactContent: { justifyContent: 'flex-start', gap: s(12) },
  contentWithFooter: { paddingBottom: s(18) },
  sosDock: { paddingHorizontal: s(20), paddingTop: s(10), paddingBottom: s(10), gap: s(8), borderTopWidth: 1, borderColor: color.line, backgroundColor: PAPER },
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

  closingCanvas: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: s(28), paddingHorizontal: s(24) },
  closingSealStage: { width: s(140), height: s(140), alignItems: 'center', justifyContent: 'center' },
  closingSealOuter: { width: s(104), height: s(104), borderRadius: s(52), backgroundColor: 'rgba(22, 114, 98, 0.28)', borderWidth: 1, borderColor: 'rgba(108, 212, 185, 0.42)', alignItems: 'center', justifyContent: 'center' },
  closingSealInner: { width: s(74), height: s(74), borderRadius: s(37), backgroundColor: '#167262', alignItems: 'center', justifyContent: 'center' },
  closingCopyWrap: { alignItems: 'center', gap: s(8) },
  closingTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(30), lineHeight: sf(36), letterSpacing: -0.7, color: color.white, textAlign: 'center' },
  closingSub: { color: '#C8E4DC', fontSize: sf(14.5), lineHeight: sf(21), textAlign: 'center' },
  activatingSealOuter: { width: s(104), height: s(104), borderRadius: s(52), backgroundColor: 'rgba(174, 48, 29, 0.3)', borderWidth: 1, borderColor: 'rgba(255, 140, 124, 0.45)', alignItems: 'center', justifyContent: 'center' },
  activatingSealInner: { width: s(74), height: s(74), borderRadius: s(37), backgroundColor: BRICK, alignItems: 'center', justifyContent: 'center' },
  activatingSub: { color: '#F5D5CE', fontSize: sf(14.5), lineHeight: sf(21), textAlign: 'center' },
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
  readyContent: { justifyContent: 'flex-start', paddingTop: s(12), paddingBottom: s(12), gap: s(8) },
  readyBand: { flexGrow: 1, flexBasis: 0 },
  readyIntro: { marginTop: s(8) },
  readyBottom: { justifyContent: 'flex-end' },
  readyHeader: { minHeight: s(44), flexDirection: 'row', alignItems: 'center' },
  activeHeader: { minHeight: s(44), flexDirection: 'row', alignItems: 'center', gap: s(8), justifyContent: 'space-between' },
  lightLabel: { position: 'absolute', left: 50, right: 50, color: BRICK, textAlign: 'center', letterSpacing: 2, fontSize: sf(12) },
  darkLabel: { color: CORAL, textAlign: 'center', letterSpacing: 2, fontSize: sf(12) },
  badge: { color: color.white, backgroundColor: BRICK, fontSize: sf(10), borderRadius: s(16), overflow: 'hidden', paddingHorizontal: s(11), paddingVertical: s(5), letterSpacing: 0.7 },
  close: { width: s(44), height: s(44), borderRadius: s(22), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFEFE', alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center' },
  closeDark: { backgroundColor: '#2C2549', borderColor: '#45395F' },
  closeText: { color: INK, fontSize: sf(26), lineHeight: sf(28) },
  white: { color: color.white, fontSize: sf(26), lineHeight: sf(28) },
  intro: { gap: s(4) },
  center: { alignItems: 'center', paddingHorizontal: s(8) },
  centerText: { textAlign: 'center' },
  hold: { flexShrink: 0, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  holdTarget: { alignSelf: 'center', borderRadius: 1000 },
  holdButton: { flex: 1, borderRadius: 1000, borderWidth: 5, borderColor: '#D6614C', backgroundColor: BRICK, alignItems: 'center', justifyContent: 'center' },
  holdPressed: { backgroundColor: '#8D2315', borderColor: '#F4A192' },
  holdTitle: { color: color.white, fontSize: sf(23), lineHeight: sf(30), textAlign: 'center' },
  holdDetail: { color: color.white, fontSize: sf(13), lineHeight: sf(17) },
  actions: { gap: s(10) },
  card: { backgroundColor: '#FFFEFE', borderColor: color.line, borderWidth: 1, borderRadius: s(17), padding: s(12) },
  audience: { flexDirection: 'row', alignItems: 'center', gap: s(8), paddingVertical: s(4) },
  fill: { flex: 1, minWidth: 0 },
  cardHeading: { fontSize: sf(14), lineHeight: sf(19) },
  small: { fontSize: sf(12), lineHeight: sf(16) },
  tools: { flexDirection: 'row', gap: s(6) },
  tool: { flex: 1, minHeight: s(58), alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2, gap: s(4), backgroundColor: '#FFFEFE', borderWidth: 1, borderColor: color.line, borderRadius: s(12) },
  toolText: { textAlign: 'center', fontSize: sf(12), lineHeight: sf(16) },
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
  countdown: { width: s(188), height: s(188), alignItems: 'center', justifyContent: 'center' },
  countNumber: { fontFamily: 'PlayfairDisplay_800ExtraBold', color: color.white, fontSize: sf(66), lineHeight: sf(70), fontVariant: ['tabular-nums'] },
  darkCopy: { color: '#F2E8F9', textAlign: 'center', fontSize: sf(14), lineHeight: sf(19) },
  darkTitle: { fontFamily: 'PlayfairDisplay_800ExtraBold', color: color.white, fontSize: sf(38), textAlign: 'center' },
  pin: { alignItems: 'center', gap: s(10) },
  pinTitle: { color: '#EAE3F7', textAlign: 'center', fontSize: sf(14), lineHeight: sf(20) },
  pinError: { color: CORAL, textAlign: 'center', fontSize: sf(13), lineHeight: sf(18), minHeight: s(18) },
  pinErrorSpacer: { minHeight: s(18) },
  dots: { flexDirection: 'row', gap: s(18), paddingVertical: s(4) },
  dot: { width: s(14), height: s(14), borderRadius: s(7), borderWidth: 1.5, borderColor: '#9E93BD', backgroundColor: 'transparent' },
  dotOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  dotError: { borderColor: CORAL },
  dotErrorOn: { backgroundColor: CORAL, borderColor: CORAL },
  keys: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  key: {
    backgroundColor: '#262047',
    borderWidth: 1,
    borderColor: '#3A3264',
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyPressed: { backgroundColor: '#3B326B', borderColor: '#6759A8', transform: [{ scale: 0.96 }] },
  keyClear: { backgroundColor: 'transparent', borderWidth: 0 },
  keyText: { fontFamily: 'DMSans_400Regular', color: color.white, fontSize: sf(28), lineHeight: sf(32) },
  keySub: { fontFamily: 'DMSans_700Bold', color: '#9E93BD', fontSize: sf(9), lineHeight: sf(11), letterSpacing: 1.4, marginTop: 1 },
  lightButton: { backgroundColor: '#F5EAF9' },
  map: { minHeight: s(132), borderRadius: s(18), overflow: 'hidden', justifyContent: 'flex-end', padding: s(10) },
  mapPill: { flexDirection: 'row', alignItems: 'center', gap: s(6), alignSelf: 'flex-start', paddingHorizontal: s(10), paddingVertical: s(6), borderRadius: s(20), backgroundColor: '#FFFEFE' },
  contactRow: { flexDirection: 'row', minHeight: s(48), alignItems: 'center', gap: s(10), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  contactBadge: { color: '#5A336C', fontSize: sf(11), lineHeight: sf(16), backgroundColor: '#F0E7F6', paddingHorizontal: s(8), paddingVertical: s(3), borderRadius: s(12), overflow: 'hidden' },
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
  fake: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: s(25), minHeight: s(375) },
  fakeTitle: { color: color.white, fontFamily: 'PlayfairDisplay_800ExtraBold', fontSize: sf(55) },
  fakeActions: { flexDirection: 'row', gap: s(12) },
  secondaryLinks: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', columnGap: s(18), rowGap: s(4) },
});
