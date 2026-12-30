import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, AppState, BackHandler, Linking, PermissionsAndroid, Platform, Pressable, ScrollView, StyleSheet, Text,
  useWindowDimensions, Vibration, View, type GestureResponderEvent,
} from 'react-native';
import Animated, {
  cancelAnimation, Easing, ReduceMotion, useAnimatedProps, useAnimatedStyle, useSharedValue, withSequence, withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { ApiError, type EmergencyContact, type SOSIncident, type SOSLocation } from '../api';
import { FakeCallFlow } from '../components/FakeCallFlow';
import { MedicalIDCard } from '../components/MedicalIDCard';
import { PersonalConversation } from '../components/PersonalConversation';
import { PreviewMap } from '../components/RealJourneyMap';
import { SOSLocationDetails } from '../components/SOSLocationDetails';
import { Avatar, AvatarStack, Button, color, Copy, Icon, Notice, Quiet, Strong, Title, type IconName } from '../components/ui';
import { readSOSLocation } from '../foreground-place';
import { errorMessage, formatTime, useAction, useSession } from '../session';
import { readDuressPin, readSOSPin } from '../sos-pin';
import { trackEvent } from '../analytics';
import { BreathingRing } from '../components/Motion';
import { hapticWarning } from '../haptics';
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

export default function SOS() {
  const { api, data, isDemo, employee, account, refresh, activeSos, displaySosActive, setActiveSos, hideSosForDuress } = useSession();
  const action = useAction();
  const run = action.run;
  const initialActiveSos = displaySosActive && activeSos ? activeSos : null;
  const [contacts, setContacts] = useState<EmergencyContact[]>(() => data?.emergencyContacts ?? []);
  const [incident, setIncident] = useState<SOSIncident | null>(initialActiveSos);
  const [mode, setMode] = useState<'ready' | 'sending' | 'active'>(initialActiveSos ? 'active' : 'ready');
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

  useEffect(() => {
    let current = true;
    if (api) {
      void api.emergencyContacts().then(value => { if (current) setContacts(value); })
        .catch(() => { if (current) setNotice('Emergency contacts couldn’t be loaded.'); });
      void api.sosIncidents().then(items => {
        if (!current) return;
        const active = items.find(item => item.status === 'active');
        const hiddenInSession = Boolean(active && activeSos && !displaySosActive && active.id === activeSos.id);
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
  }, [api, activeSos, displaySosActive, setActiveSos]);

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
    await run(async () => {
      let active;
      try {
        active = await api.startSOS(journeyId,shiftId).catch(error => {
          if (journeyId && error instanceof ApiError && error.status === 404) return api.startSOS(undefined,shiftId);
          throw error;
        });
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 409) throw error;
        active = (await api.sosIncidents()).find(item => item.status === 'active');
        if (!active) throw error;
      }
      trackEvent('sos_triggered', { has_journey: Boolean(journeyId) });
      hapticWarning();
      setIncident(active);
      setActiveSos(active);
      setMode('active');
      const reading = locationAttempt.current;
      locationAttempt.current = null;
      if (reading && !active.location) {
        const id = active.id;
        void reading.then(async location => {
          if (!location) return;
          const updated = await api.attachSOSLocation(id, location);
          setIncident(current => current?.id === id && current.status === 'active' ? updated : current);
        }).catch(() => {}).finally(() => setLocationPending(false));
      } else {
        setLocationPending(false);
      }
    });
  }, [api, journeyId, run, setActiveSos, shiftId]);

  useEffect(() => {
    if (mode !== 'sending' && panel !== 'safe') return;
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
    if (Platform.OS !== 'android' || (mode !== 'sending' && !panel)) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (panel && !action.busy) setPanel(null);
      return true;
    });
    return () => subscription.remove();
  }, [mode, panel, action.busy]);

  function start(silent = false) {
    if (!api) return;
    const now = Date.now();
    setClock(now);
    setDeadline(now + SECONDS * 1000);
    sent.current = false;
    locationAttempt.current = readSOSLocation().catch(() => null);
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

  function resolve() {
    if (!api || !incident) return;
    void action.run(async () => {
      await api.resolveSOS(incident.id);
      setLocationPending(false);
      setIncident(null);
      setActiveSos(null);
      setPanel(null);
      setMode('ready');
      setNotice('SOS closed. You’re marked safe.');
    });
  }

  function triggerSilentDuress() {
    duressHiddenRef.current = true;
    const wasSending = mode === 'sending';
    const pendingReading = locationAttempt.current;
    locationAttempt.current = null;
    setLocationPending(false);
    setPanel(null);
    setMode('ready');
    setDigits('');
    setPinError('');
    setNotice(wasSending ? 'SOS cancelled.' : 'SOS closed. You’re marked safe.');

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
        .then(loc => api.attachSOSLocation(incident.id, loc))
        .catch(() => undefined);
    }
  }

  function pressDigit(value: string) {
    if (action.busy || (mode === 'sending' && (sent.current || Date.now() >= deadline))) return;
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
    return <SOSPage compact>
      <View style={styles.activeHeader}>
        <Close onPress={() => { setPanel(null); setNotice(''); }} />
        <Strong style={styles.badge}>●  SOS ACTIVE</Strong>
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
              <Pressable accessibilityRole="button" accessibilityLabel={`Call ${contact.name}`}
                onPress={() => openPhone(`tel:${contact.phone_number}`)}
                style={({ pressed }) => [styles.reachAction, styles.reachCall, pressed && styles.dim]}>
                <Icon name="call-outline" size={18} tint={BRICK} />
                <Strong style={styles.reachCallText}>Call</Strong>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={isLinked ? `Message ${contact.name} on Halo` : `Text ${contact.name}`}
                onPress={() => {
                  if (isLinked && contact.halo_user_id) {
                    setChatTarget({
                      thread: `dm:${contact.halo_user_id}`,
                      title: contact.name,
                      subtitle: contact.relationship || 'Emergency contact',
                      avatarName: contact.name,
                    });
                  } else {
                    openPhone(`sms:${contact.phone_number}`);
                  }
                }}
                style={({ pressed }) => [styles.reachAction, isLinked && styles.reachHalo, pressed && styles.dim]}>
                <Icon name="message-outline" size={18} tint={isLinked ? color.violet : color.ink} />
                <Strong style={isLinked ? styles.reachHaloText : styles.reachSmsText}>
                  {isLinked ? 'Message' : 'Text'}
                </Strong>
              </Pressable>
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
        <Strong style={closing ? { ...styles.darkLabel, ...styles.safeLabel } : styles.darkLabel}>{closing ? 'CLOSE SOS' : 'SENDING SOS'}</Strong>
        {closing ? (
          <View style={styles.safeHero}>
            <View style={styles.safeShieldOuter}>
              <View style={styles.safeShieldInner}>
                <Icon name="checkmark" size={38} tint="#FFFFFF" />
              </View>
            </View>
            <Text maxFontSizeMultiplier={1.1} accessibilityRole="header" style={styles.darkTitle}>Are you safe?</Text>
          </View>
        ) : (
          <Countdown remaining={remaining} fraction={(deadline - clock) / (SECONDS * 1000)} busy={action.busy} failed={failed} />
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

  if (mode === 'active' && incident) {
    const count = incident.recipient_count ?? 0;
    return <SOSPage>
      <View style={styles.activeHeader}>
        <Strong style={styles.badge}>●  SOS ACTIVE</Strong>
        <Quiet style={styles.small}>Started {formatTime(incident.started_at)}</Quiet>
        <Close onPress={leave} />
      </View>
      <View style={styles.intro}>
        <Title compact>{count ? 'Emergency contacts alerted' : 'Your SOS is active'}</Title>
        <Copy>{count ? `Halo posted an alert for ${count} ${count === 1 ? 'contact' : 'contacts'}.` :
          `No emergency contacts received an in-app alert. You can still call ${emergencyNumber}.`}</Copy>
      </View>
      {incident.location ? <>
        <PreviewMap points={[[incident.location.longitude, incident.location.latitude]]} accent="sos" />
        <SOSLocationDetails location={incident.location} />
      </> :
        <LocationPanel label={locationPending ? 'Getting last known location…' : 'Location unavailable'} />}
      <View style={styles.card}>
        <Strong style={styles.cardHeading}>Emergency contacts</Strong>
        {manager && <Strong>{manager} · {acknowledged?'Responding':'Shift manager'}</Strong>}
        {contacts.length ? contacts.slice(0, 2).map(contact => <View key={contact.id} style={styles.contactRow}>
          <Avatar name={contact.name} size={34} />
          <Strong style={styles.fill}>{contact.name}</Strong>
          <Quiet style={styles.contactBadge}>{contact.halo_user_id ? 'Linked to Halo' : 'Phone only'}</Quiet>
        </View>) : !manager && <Quiet>No contacts saved.</Quiet>}
        {contacts.length > 2 ? <Quiet style={styles.small}>+{contacts.length - 2} more</Quiet> : null}
      </View>
      {contacts.length ? <Button label="Alert my contacts" variant="secondary" icon="people-outline"
        onPress={() => { setPanel('reach-contacts'); setNotice(''); }} /> : null}
      <View style={styles.secondaryLinks}>
        <Button label="Medical ID" variant="link" icon="person-circle-outline" onPress={() => setPanel('medical-id')} />
        <Button label="Nearby help" variant="link" icon="locate-outline" onPress={() => setPanel('nearby')} />
        <Button label="Helping hands" variant="link" icon="people-outline" onPress={() => setPanel('helping-hands')} />
      </View>
      <Notice text={notice} />
      <View style={styles.actions}>
        <Button label={`Call ${emergencyNumber}`} icon="call-outline" variant="danger" style={styles.danger} onPress={() => openPhone(`tel:${emergencyNumber}`)} />
        <Pressable accessibilityRole="button" style={styles.safeButton} onPress={() => {
          action.clear(); setPinError(''); setDigits(''); setClock(Date.now()); setPanel('safe');
        }}><Strong style={styles.safeText}>{pin ? 'I’m safe, cancel with PIN' : 'I’m safe'}</Strong></Pressable>
      </View>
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
          <Button label="Medical ID" variant="link" icon="person-circle-outline" onPress={() => setPanel('medical-id')} />
          <Button label="Nearby help" variant="link" icon="locate-outline" onPress={() => setPanel('nearby')} />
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

function SOSPage({ dark = false, ready = false, compact = false, onReadyLayout, children }: {
  dark?: boolean; ready?: boolean; compact?: boolean; onReadyLayout?: (height: number) => void; children: ReactNode;
}) {
  return <SafeAreaView style={[styles.page, dark && styles.dark]} edges={['top', 'bottom']}>
    <StatusBar style={dark ? 'light' : 'dark'} />
    {ready && <Svg pointerEvents="none" width="100%" height="75%" style={StyleSheet.absoluteFill} aria-hidden>
      <Defs><LinearGradient id="sosReadyGlow" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor="#F5D9D3" stopOpacity="0.75" />
        <Stop offset="0.55" stopColor="#F9E8E3" stopOpacity="0.45" />
        <Stop offset="1" stopColor={PAPER} stopOpacity="0" />
      </LinearGradient></Defs>
      <Rect width="100%" height="100%" fill="url(#sosReadyGlow)" />
    </Svg>}
    <ScrollView
      onLayout={ready ? event => onReadyLayout?.(event.nativeEvent.layout.height) : undefined}
      contentContainerStyle={[styles.content, compact && styles.compactContent, ready && styles.readyContent]}
      keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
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

function Countdown({ remaining, fraction, busy, failed }: { remaining: number; fraction: number; busy: boolean; failed: boolean }) {
  const circumference = 2 * Math.PI * 60;
  return <View style={styles.countdown} accessibilityLabel={busy ? 'Sending SOS' : failed ? 'SOS could not be sent' : `${remaining} seconds`}>
    <BreathingRing size={s(146)} color={CORAL} duration={2400} delay={0} maxScale={1.34} peakOpacity={0.22} active={!busy && !failed} />
    <BreathingRing size={s(146)} color={CORAL} duration={2400} delay={1200} maxScale={1.34} peakOpacity={0.14} active={!busy && !failed} />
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
  actions: { gap: s(8) },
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
  sending: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: s(22), paddingVertical: s(12) },
  darkTopBar: { minHeight: s(44), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  locStatusPill: { flexDirection: 'row', alignItems: 'center', gap: s(7), paddingHorizontal: s(12), paddingVertical: s(7), borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  locDot: { width: 7, height: 7, borderRadius: 3.5 },
  locDotReady: { backgroundColor: '#48C9A9' },
  locDotFinding: { backgroundColor: '#F5C46B' },
  locDotOff: { backgroundColor: '#9E93BD' },
  locStatusText: { color: '#EAE3F7', fontSize: sf(12), lineHeight: sf(15) },
  safeLabel: { color: '#6CD4B9' },
  safeHero: { alignItems: 'center', gap: s(18) },
  safeShieldOuter: { width: s(108), height: s(108), borderRadius: s(54), backgroundColor: 'rgba(22, 114, 98, 0.24)', borderWidth: 1, borderColor: 'rgba(108, 212, 185, 0.35)', alignItems: 'center', justifyContent: 'center' },
  safeShieldInner: { width: s(76), height: s(76), borderRadius: s(38), backgroundColor: '#167262', alignItems: 'center', justifyContent: 'center' },
  darkSummaryCard: { width: '100%', borderRadius: s(18), borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: 'rgba(255,255,255,0.06)', paddingHorizontal: s(16), paddingVertical: s(14), gap: s(10) },
  darkSummaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  darkSummaryKey: { color: '#BEB5D6', fontSize: sf(13) },
  darkSummaryVal: { color: color.white, fontSize: sf(16), fontVariant: ['tabular-nums'] },
  darkSummaryDivider: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.12)' },
  darkSummaryNote: { color: '#EAE3F7', fontSize: sf(13.5), lineHeight: sf(19) },
  darkAudience: { alignItems: 'center', gap: s(10), paddingHorizontal: s(12) },
  darkAvatarRow: { flexDirection: 'row', alignItems: 'center' },
  darkAvatarRing: { borderWidth: 2, borderColor: INK, borderRadius: 999 },
  safeConfirmBtn: { backgroundColor: '#167262', minHeight: s(54), borderRadius: s(14) },
  darkGhostBtn: { width: '100%', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.24)', minHeight: s(50), borderRadius: s(14), alignItems: 'center', justifyContent: 'center', paddingHorizontal: s(16) },
  darkGhostText: { color: '#F2E8F9', fontSize: sf(15.5) },
  countdown: { width: s(168), height: s(168), alignItems: 'center', justifyContent: 'center' },
  countNumber: { fontFamily: 'PlayfairDisplay_800ExtraBold', color: color.white, fontSize: sf(66), lineHeight: sf(75) },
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
