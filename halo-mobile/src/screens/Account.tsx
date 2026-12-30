import { requireOptionalNativeModule } from 'expo';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, Image, Linking, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { demoAccounts, useSampleData, type EmergencyContact } from '../api';
import { biometricsAvailable, promptBiometricAuth, readBiometricLockEnabled, saveBiometricLockEnabled } from '../biometrics';
import { ProfileSettings } from '../components/ProfileSettings';
import { SessionNotice } from '../components/SessionNotice';
import {
  DuressPinSettings,
  JourneyDefaultsSettings,
  PhoneVisibilitySettings,
  PinSettings,
  QuickMessagesSettings,
  TravelColorSettings,
} from '../components/SettingsSubscreens';
import { Avatar, Button, color, Copy, Icon, Notice, Page, Quiet, Row, Section, Strong, Title } from '../components/ui';
import { useSeasonalTheme, type SeasonalThemeMode } from '../seasonal-theme';
import { useAction, useSession, type ActiveSosStyle } from '../session';
import { readPersonalDocs } from '../personal-docs';
import { readDuressPin, readSOSPin } from '../sos-pin';
import { useTravelMode } from '../travel-mode';
import {
  DEFAULT_JOURNEY_PREFS,
  DEFAULT_MEDICAL_ID,
  DEFAULT_SOS_QUICK_MESSAGES,
  readAvatarChoice,
  readJourneyPrefs,
  readMedicalId,
  readQuickMessages,
  type JourneyPrefs,
  type MedicalId,
} from '../user-preferences';
import { useWorkMode } from '../work-mode';
import { SOSContacts } from './SOSContacts';

import { s, sf } from '../layout';
type Subscreen = 'profile' | 'contacts' | 'pin' | 'duress-pin' | 'quick-messages' | 'phone-visibility' | 'journey-defaults' | 'travel-color' | null;
type SectionKey = 'safety' | 'privacy' | 'journeys' | 'travel' | 'app';

function sectionsKey(userId: number) {
  return `halo.account_sections.v1.${userId}`;
}

function CollapsibleSection({
  title,
  summary,
  collapsed,
  onToggle,
  children,
}: {
  title: string;
  summary: string;
  collapsed: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const seasonal = useSeasonalTheme();
  return (
    <Animated.View
      layout={LinearTransition.duration(220).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System)}
      style={styles.collapsibleBlock}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: !collapsed }}
        onPress={onToggle}
        style={({ pressed }) => [
          collapsed ? styles.collapsibleCardCollapsed : styles.collapsibleHeaderExpanded,
          pressed && { opacity: 0.78 },
        ]}
      >
        <View style={styles.collapsibleTitleWrap}>
          <Strong style={styles.collapsibleTitle}>{title}</Strong>
          {collapsed ? <Quiet style={styles.collapsibleSummary}>{summary}</Quiet> : null}
        </View>
        <View style={[styles.chevronPill, !collapsed && { backgroundColor: seasonal.accentSoft }]}>
          <View style={collapsed ? styles.chevronCollapsed : styles.chevronExpanded}>
            <Icon name="chevron-down" size={14} tint={collapsed ? color.muted : seasonal.accent} />
          </View>
        </View>
      </Pressable>
      {!collapsed ? (
        <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)} style={styles.collapsiblePanel}>
          {children}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

export default function Account() {
  const { account } = useSession();
  return <AccountContent key={account ?? 'local'} />;
}

function AccountContent() {
  const { mode } = useWorkMode();
  const { travelActive, prepared, activeTrip, colorTheme, palette, setTravelActive } = useTravelMode();
  const { account, data, api, employee, profileAvatar, setProfileAvatar, sosPreviewActive, setSosPreviewActive, sosPreviewStyle, setSosPreviewStyle, switchPerspective, switchAccount, refresh, resetDemoSignIn, isDemo, signOutCognito } = useSession();
  const seasonal = useSeasonalTheme();
  const switchAction = useAction();
  const navigation = useNavigation();
  const [subscreen, setSubscreen] = useState<Subscreen>(null);

  useEffect(() => {
    const unsub = (navigation as { addListener?: (e: string, cb: () => void) => () => void }).addListener?.(
      'tabPress',
      () => setSubscreen(null),
    );
    return () => { unsub?.(); };
  }, [navigation]);

  useEffect(() => {
    if (Platform.OS !== 'android' || !subscreen) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSubscreen(null);
      return true;
    });
    return () => sub.remove();
  }, [subscreen]);
  const [contacts, setContacts] = useState<EmergencyContact[]>(() => data?.emergencyContacts ?? []);
  const [pin, setPin] = useState<string | null>(null);
  const [duressPin, setDuressPin] = useState<string | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Partial<Record<SectionKey, boolean>>>({});
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [quickMessages, setQuickMessages] = useState<string[]>(DEFAULT_SOS_QUICK_MESSAGES);
  const bioUserId = data?.me.id;

  useEffect(() => {
    if (bioUserId === undefined) return;
    let active = true;
    const key = sectionsKey(bioUserId);
    const load = Platform.OS === 'web'
      ? Promise.resolve(globalThis.localStorage?.getItem(key) ?? null)
      : SecureStore.getItemAsync(key).catch(() => null);
    void load.then(raw => {
      if (!active || !raw) return;
      try {
        const parsed = JSON.parse(raw) as Partial<Record<SectionKey, boolean>>;
        if (parsed && typeof parsed === 'object') setCollapsedSections(parsed);
      } catch {
        // Ignore corrupt preference
      }
    });
    return () => { active = false; };
  }, [bioUserId]);

  const toggleSection = (section: SectionKey) => {
    setCollapsedSections(prev => {
      const next = { ...prev, [section]: !prev[section] };
      if (bioUserId !== undefined) {
        const key = sectionsKey(bioUserId);
        const raw = JSON.stringify(next);
        if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, raw);
        else void SecureStore.setItemAsync(key, raw).catch(() => undefined);
      }
      return next;
    });
  };

  useEffect(() => {
    let active = true;
    void biometricsAvailable().then(ok => {
      if (active) setBiometricSupported(ok);
    });
    if (bioUserId !== undefined) {
      void readBiometricLockEnabled(bioUserId).then(enabled => {
        if (active) setBiometricEnabled(enabled);
      });
    }
    return () => { active = false; };
  }, [bioUserId]);
  const [journeyPrefs, setJourneyPrefs] = useState<JourneyPrefs>(DEFAULT_JOURNEY_PREFS);
  const [medicalId, setMedicalId] = useState<MedicalId>(DEFAULT_MEDICAL_ID);
  const [avatarChoice, setAvatarChoice] = useState<string | null>(null);
  const [savedDocsCount, setSavedDocsCount] = useState(0);
  const [myArrivedCount, setMyArrivedCount] = useState(0);

  const me = data?.me;
  const userId = me?.id;

  useFocusEffect(useCallback(() => {
    let active = true;
    if (userId === undefined) return;
    const timer = setTimeout(() => {
      void Promise.all([
        readSOSPin(userId).catch(() => null),
        readDuressPin(userId).catch(() => null),
        readQuickMessages(userId).catch(() => DEFAULT_SOS_QUICK_MESSAGES),
        readJourneyPrefs(userId).catch(() => DEFAULT_JOURNEY_PREFS),
        readMedicalId(userId, account === 'Maya').catch(() => DEFAULT_MEDICAL_ID),
        readAvatarChoice(userId).catch(() => null),
        readPersonalDocs(userId).catch(() => []),
      ]).then(([storedPin, storedDuressPin, msgs, prefs, med, choice, personalDocs]) => {
        if (!active) return;
        setPin(storedPin);
        setDuressPin(storedDuressPin);
        setQuickMessages(msgs);
        setJourneyPrefs(prefs);
        setMedicalId(med);
        setAvatarChoice(choice);
        setSavedDocsCount(personalDocs.length);
      });
      if (api) {
        void api.emergencyContacts().then(items => { if (active) setContacts(items); }).catch(() => undefined);
        void api.journeyHistory(true).then(history => {
          if (active) setMyArrivedCount(history.journeys.filter(j => j.status === 'arrived').length);
        }).catch(() => undefined);
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [account, api, userId]));

  if (subscreen === 'profile' && me) {
    return (
      <ProfileSettings
        me={me}
        isCognito={!isDemo}
        avatarChoice={profileAvatar ?? avatarChoice}
        medicalId={medicalId}
        onAvatarSaved={choice => { setAvatarChoice(choice); setProfileAvatar(choice); }}
        onMedicalSaved={setMedicalId}
        onBack={() => setSubscreen(null)}
      />
    );
  }

  if (subscreen === 'contacts' && me) {
    return (
      <SOSContacts
        contacts={contacts}
        circles={data?.circles ?? []}
        onChange={next => { setContacts(next); void refresh(); }}
        onBack={() => setSubscreen(null)}
      />
    );
  }

  if (subscreen === 'pin' && userId !== undefined) {
    return (
      <PinSettings
        userId={userId}
        pin={pin}
        duressPin={duressPin}
        onSaved={setPin}
        onBack={() => setSubscreen(null)}
      />
    );
  }

  if (subscreen === 'duress-pin' && userId !== undefined) {
    return (
      <DuressPinSettings
        userId={userId}
        pin={pin}
        duressPin={duressPin}
        onSaved={setDuressPin}
        onBack={() => setSubscreen(null)}
      />
    );
  }

  if (subscreen === 'quick-messages' && userId !== undefined) {
    return <QuickMessagesSettings userId={userId} initial={quickMessages} onSaved={setQuickMessages} onBack={() => setSubscreen(null)} />;
  }

  if (subscreen === 'phone-visibility' && userId !== undefined) {
    return (
      <PhoneVisibilitySettings
        circles={data?.circles ?? []}
        userId={userId}
        hasPhone={Boolean(me?.phone_number)}
        onBack={() => setSubscreen(null)}
      />
    );
  }

  if (subscreen === 'journey-defaults' && userId !== undefined) {
    return <JourneyDefaultsSettings userId={userId} initial={journeyPrefs} onSaved={setJourneyPrefs} onBack={() => setSubscreen(null)} />;
  }

  if (subscreen === 'travel-color') {
    return <TravelColorSettings onBack={() => setSubscreen(null)} />;
  }

  const sharedPhoneCount = data?.circles.filter(c => c.members.some(m => m.user_id === userId && m.share_phone)).length ?? 0;
  const totalCircles = data?.circles.length ?? 0;
  const modeLabel = journeyPrefs.defaultMode[0].toUpperCase() + journeyPrefs.defaultMode.slice(1);

  return (
    <Page headerTitle="You.">
      <SessionNotice />
      {me && api ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit profile and Medical ID"
            onPress={() => setSubscreen('profile')}
            style={({ pressed }) => [
              styles.identityCard,
              seasonal.isChristmas && { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder },
              pressed && { opacity: 0.85 },
            ]}
          >
            <View style={[styles.avatarRing, seasonal.isChristmas && { backgroundColor: seasonal.accentSoft }]}>
              <Avatar name={me.first_name} size={52} portrait={(profileAvatar ?? avatarChoice) ?? undefined} />
            </View>
            <View style={styles.identityCopy}>
              <Strong style={styles.identityName}>
                {[me.first_name, me.last_name].filter(Boolean).join(' ') || 'Your account'}
              </Strong>
              <Quiet style={styles.identitySub}>
                {me.phone_number || (me.email && !me.email.endsWith('@demo.halo.local') ? me.email : 'Profile & Medical ID')}
              </Quiet>
              <Quiet style={seasonal.isChristmas ? { fontSize: 11.5, color: seasonal.accent, marginTop: 1 } : styles.identityMeta}>Profile &amp; Medical ID</Quiet>
            </View>
            <View style={[styles.identityArrowCircle, seasonal.isChristmas && { borderColor: seasonal.accentBorder }]}>
              <Icon name="chevron-forward" size={17} tint={seasonal.accent} />
            </View>
          </Pressable>

          {/* TEMP: Active SOS indicator style preview — remove after choosing winner */}
          <View style={styles.sosPreviewCard}>
            <View style={styles.sosPreviewHeader}>
              <View style={{ flex: 1, gap: 2 }}>
                <Strong style={{ fontSize: 13.5, color: color.ink }}>Preview active SOS (temp)</Strong>
                <Quiet style={{ fontSize: 12 }}>Compare all 3 styles across tabs &amp; subscreens. No alert is sent.</Quiet>
              </View>
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: sosPreviewActive }}
                onPress={() => setSosPreviewActive(!sosPreviewActive)}
                style={[styles.sosPreviewToggle, sosPreviewActive && styles.sosPreviewToggleOn]}
              >
                <Strong style={{ fontSize: 12, color: sosPreviewActive ? color.white : color.ink }}>
                  {sosPreviewActive ? 'On' : 'Off'}
                </Strong>
              </Pressable>
            </View>
            <View style={styles.sosPreviewOptions}>
              {([
                { id: 'pill', label: '1 · Pill' },
                { id: 'dock', label: '2 · Dock' },
                { id: 'badge', label: '3 · Badge' },
              ] as { id: ActiveSosStyle; label: string }[]).map(option => {
                const selected = sosPreviewStyle === option.id;
                return (
                  <Pressable
                    key={option.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => {
                      setSosPreviewStyle(option.id);
                      if (!sosPreviewActive) setSosPreviewActive(true);
                    }}
                    style={[styles.sosPreviewChip, selected && styles.sosPreviewChipOn]}
                  >
                    <Strong style={{ fontSize: 12.5, color: selected ? color.white : color.ink }}>
                      {option.label}
                    </Strong>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {mode === 'personal' ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Your Halo log"
                onPress={() => router.push('/halo-log')}
                style={({ pressed }) => [
                  styles.logSpotlight,
                  seasonal.isChristmas && { backgroundColor: seasonal.logNight },
                  pressed && { opacity: 0.9 },
                ]}
              >
                <View style={[styles.logGlow, seasonal.isChristmas && { backgroundColor: 'rgba(230, 196, 114, 0.28)' }]} />
                <View style={styles.logCopy}>
                  <Strong style={seasonal.isChristmas ? styles.logEyebrowChristmas : styles.logEyebrow}>
                    {useSampleData ? '2026 RECAP · PERSONAL' : 'PERSONAL LOG'}
                  </Strong>
                  <Strong style={styles.logTitle}>Your Halo log</Strong>
                  <Quiet style={styles.logSub}>
                    {useSampleData
                      ? '31 journeys safely home · Zero emergencies'
                      : myArrivedCount > 0
                        ? `${myArrivedCount} ${myArrivedCount === 1 ? 'journey' : 'journeys'} safely home`
                        : 'Your safe arrivals appear here'}
                  </Quiet>
                </View>
                <View style={[styles.logPill, seasonal.isChristmas && { backgroundColor: '#FBF3E1' }]}>
                  <Strong style={seasonal.isChristmas ? { fontSize: 12.5, color: seasonal.logNight } : styles.logPillText}>View</Strong>
                  <Icon name="arrow-forward" size={14} tint={seasonal.isChristmas ? seasonal.logNight : '#231340'} />
                </View>
              </Pressable>

              <CollapsibleSection
                title="Safety & SOS"
                summary={`${contacts.length} ${contacts.length === 1 ? 'contact' : 'contacts'} · PIN ${pin ? 'on' : 'off'} · ${savedDocsCount} ${savedDocsCount === 1 ? 'doc' : 'docs'}`}
                collapsed={Boolean(collapsedSections.safety)}
                onToggle={() => toggleSection('safety')}
              >
                <Row
                  title="SOS PIN"
                  detail={pin ? 'On · 4-digit PIN required to cancel' : 'Off · Optional PIN to cancel SOS'}
                  leading={<Icon name="lock-closed-outline" tint={seasonal.accent} />}
                  onPress={() => setSubscreen('pin')}
                />
                <Row
                  title="Duress PIN"
                  detail={duressPin ? 'Enabled · Silently keeps alert active' : 'Optional · Looks like a cancel'}
                  leading={<Icon name="warning-outline" tint={seasonal.accent} />}
                  onPress={() => setSubscreen('duress-pin')}
                />
                <Row
                  title="Emergency contacts"
                  detail={contacts.length ? `${contacts.length} ${contacts.length === 1 ? 'contact' : 'contacts'} saved` : 'Add or import from phone'}
                  leading={<Icon name="people-outline" tint={seasonal.accent} />}
                  onPress={() => setSubscreen('contacts')}
                />
                <Row
                  title="Saved docs"
                  detail={savedDocsCount > 0 ? `${savedDocsCount} saved · On this phone only` : 'IDs & cards · On this phone only'}
                  leading={<Icon name="document-text-outline" tint={seasonal.accent} />}
                  onPress={() => router.push('/saved-docs')}
                />
                <Row
                  title="SOS quick messages"
                  detail={`${quickMessages.length} pre-drafted`}
                  leading={<Icon name="message-outline" tint={seasonal.accent} />}
                  onPress={() => setSubscreen('quick-messages')}
                />
              </CollapsibleSection>

              <CollapsibleSection
                title="Privacy & sharing"
                summary={totalCircles ? `Phone shared with ${sharedPhoneCount}/${totalCircles} circles` : 'No circles yet'}
                collapsed={Boolean(collapsedSections.privacy)}
                onToggle={() => toggleSection('privacy')}
              >
                <Row
                  title="Phone number visibility"
                  detail={totalCircles ? `Shared with ${sharedPhoneCount} of ${totalCircles} ${totalCircles === 1 ? 'circle' : 'circles'}` : 'No circles yet'}
                  leading={<Icon name="call-outline" tint={seasonal.accent} />}
                  onPress={() => setSubscreen('phone-visibility')}
                />
                {Platform.OS !== 'web' ? (
                  <Row
                    title="Device permissions"
                    detail="Notifications, location, and contacts"
                    leading={<Icon name="locate-outline" tint={seasonal.accent} />}
                    onPress={() => void Linking.openSettings().catch(() => undefined)}
                  />
                ) : null}
              </CollapsibleSection>

              <CollapsibleSection
                title="Journeys & check-ins"
                summary={`${modeLabel} · ${journeyPrefs.defaultGraceMinutes} min grace · Pocket check`}
                collapsed={Boolean(collapsedSections.journeys)}
                onToggle={() => toggleSection('journeys')}
              >
                <Row
                  title="Travel defaults"
                  detail={`${modeLabel} · ${journeyPrefs.defaultGraceMinutes} min grace`}
                  leading={<Icon name="route-outline" tint={seasonal.accent} />}
                  onPress={() => setSubscreen('journey-defaults')}
                />
                <Row
                  title="Saved journeys"
                  detail="Manage pinned routes"
                  leading={<Icon name="pin-outline" tint={seasonal.accent} />}
                  onPress={() => router.push('/saved-journeys')}
                />
                <Row
                  title="Commute reminder"
                  detail="Daily nudge before you leave"
                  leading={<Icon name="time-outline" tint={seasonal.accent} />}
                  onPress={() => router.push('/commute-reminders')}
                />
                <Row
                  title="Pocket check"
                  detail="Keys, ID, charger & meds checklist"
                  leading={<Icon name="checkmark-circle-outline" tint={seasonal.accent} />}
                  onPress={() => router.push({ pathname: '/travel-pocket-check', params: { mode: 'daily' } })}
                />
                <Row
                  title="All journeys"
                  detail="View your trip history"
                  leading={<Icon name="route-outline" tint={seasonal.accent} />}
                  onPress={() => router.push('/all-journeys')}
                />
              </CollapsibleSection>

              <CollapsibleSection
                title="Travel mode"
                summary={travelActive ? `${activeTrip?.title || 'Trip'} active` : colorTheme === 'dusk_indigo' ? 'Plan a trip · Dusk Indigo' : 'Plan a trip · Halo Violet'}
                collapsed={Boolean(collapsedSections.travel)}
                onToggle={() => toggleSection('travel')}
              >
                <Row
                  title={travelActive ? 'Open Travel Daybook' : prepared && activeTrip ? `Resume ${activeTrip.destination_label} trip` : 'Plan a trip'}
                  detail={
                    travelActive
                      ? `${activeTrip?.title || 'Trip'} is active · View map & stops`
                      : activeTrip
                        ? `${activeTrip.title} · View or edit trip plan`
                        : 'Set route, stops, stay & who gets updates'
                  }
                  leading={<Icon name="route-outline" tint={palette.accent} />}
                  onPress={() => {
                    if (travelActive || (prepared && activeTrip)) {
                      void setTravelActive(true).then(() => router.navigate('/'));
                    } else {
                      router.push('/travel-prepare');
                    }
                  }}
                />
                {travelActive ? (
                  <>
                    <Row
                      title="Trip setup"
                      detail="Edit trip, offline pack & who gets updates"
                      leading={<Icon name="pencil-outline" tint={palette.accent} />}
                      onPress={() => router.push('/travel-prepare')}
                    />
                    <Row
                      title="Back to Home Daybook"
                      detail="Turn off Travel Mode and restore daily view"
                      leading={<Icon name="home-outline" tint={color.muted} />}
                      onPress={() => {
                        void setTravelActive(false).then(() => router.navigate('/'));
                      }}
                    />
                  </>
                ) : null}
                <Row
                  title="Travel colour"
                  detail={
                    colorTheme === 'dusk_indigo'
                      ? 'Dusk Indigo (#2B3A67) preview'
                      : 'Halo Violet (#4720EA · Default)'
                  }
                  leading={
                    <View
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 11,
                        backgroundColor: palette.accent,
                        borderWidth: 1.5,
                        borderColor: color.line,
                      }}
                    />
                  }
                  onPress={() => setSubscreen('travel-color')}
                />
              </CollapsibleSection>
            </>
          ) : null}
        </>
      ) : null}

      {mode === 'work' && <Section title="Work perspective" panel>
        <Row title={employee ? 'Return to manager view' : 'Use employee view'}
          detail={isDemo ? (employee ? 'Switch back to Prathmesh' : 'Try a shift as Maya Rao') :
            (employee ? 'Open the manager dashboard' : 'Your shift, commute and manager')}
          leading={<Icon name={employee ? 'briefcase-outline' : 'route-outline'} tint={seasonal.accent} />}
          onPress={switchAction.busy ? undefined : () => void switchAction.run(async () => {
            await switchPerspective();
            if (employee && isDemo && data?.shift) {
              router.replace({ pathname: '/inbox', params: { workShift: data.shift.id } });
            } else router.replace('/');
          })} />
      </Section>}

      <CollapsibleSection
        title="App"
        summary={biometricEnabled ? 'Biometric lock on · Check for updates' : 'Biometric lock · Check for updates'}
        collapsed={Boolean(collapsedSections.app)}
        onToggle={() => toggleSection('app')}
      >
        <Row
          title="Biometric lock"
          detail={
            !biometricSupported
              ? 'Available after rebuilding with fingerprint/Face ID enabled'
              : biometricEnabled
                ? 'On · Require fingerprint or passcode for sensitive controls'
                : 'Off · Tap to protect sensitive safety settings'
          }
          leading={<Icon name="lock-closed-outline" tint={seasonal.accent} />}
          onPress={biometricSupported && bioUserId !== undefined ? () => {
            void (async () => {
              const next = !biometricEnabled;
              const ok = await promptBiometricAuth(
                next ? 'Confirm to turn on Biometric lock' : 'Confirm to turn off Biometric lock',
              );
              if (!ok) return;
              await saveBiometricLockEnabled(bioUserId, next);
              setBiometricEnabled(next);
            })();
          } : undefined}
        />
        <Row
          title="Check for updates"
          detail={updateStatus ?? 'Pull the latest Halo Beta update and reload'}
          leading={<Icon name="checkmark-circle-outline" tint={seasonal.accent} />}
          trailing={updateChecking ? <ActivityIndicator size="small" color={seasonal.accent} /> : undefined}
          onPress={updateChecking ? undefined : () => {
            if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoUpdates')) {
              setUpdateStatus('Running a local build — updates apply on Halo Beta.');
              return;
            }
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const Updates: typeof import('expo-updates') = require('expo-updates');
            if (!Updates.isEnabled) {
              setUpdateStatus('Running a local build — updates apply on Halo Beta.');
              return;
            }
            setUpdateChecking(true);
            setUpdateStatus('Checking for updates…');
            void (async () => {
              try {
                const check = await Updates.checkForUpdateAsync();
                if (!check.isAvailable) {
                  setUpdateStatus('You’re on the latest version.');
                  return;
                }
                setUpdateStatus('Downloading update…');
                await Updates.fetchUpdateAsync();
                setUpdateStatus('Restarting Halo…');
                await Updates.reloadAsync();
              } catch {
                setUpdateStatus('Couldn’t check right now. Try again shortly.');
              } finally {
                setUpdateChecking(false);
              }
            })();
          }}
        />
        <View style={styles.ambientWrap}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
            <Image
              source={seasonal.isChristmas ? require('../../assets/icon-christmas.png') : require('../../assets/icon.png')}
              style={{ width: 42, height: 42, borderRadius: 11, borderWidth: 1, borderColor: color.line }}
              accessibilityLabel={seasonal.isChristmas ? 'Christmas Halo app icon preview' : 'Classic Halo app icon preview'}
            />
            <View style={{ flex: 1, gap: 1 }}>
              <Strong style={styles.ambientTitle}>App theme</Strong>
              <Quiet style={styles.ambientSub}>
                {seasonal.mode === 'auto'
                  ? seasonal.isChristmas
                    ? 'Auto (Seasonal) · Christmas active'
                    : 'Auto (Seasonal) · Classic active'
                  : seasonal.mode === 'christmas_violet'
                    ? 'Christmas (Violet) locked on'
                    : seasonal.isChristmas
                      ? 'Christmas locked on'
                      : 'Classic Halo locked on'}
              </Quiet>
            </View>
          </View>
          <View style={styles.ambientRow}>
            {([
              { id: 'auto', label: 'Auto (Seasonal)' },
              { id: 'christmas', label: 'Christmas' },
              { id: 'christmas_violet', label: 'Christmas (Violet)' },
              { id: 'classic', label: 'Classic' },
            ] as { id: SeasonalThemeMode; label: string }[]).map(opt => {
              const active = seasonal.mode === opt.id;
              const isViolet = opt.id === 'classic' || opt.id === 'christmas_violet';
              return (
                <Pressable
                  key={opt.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => seasonal.setMode(opt.id)}
                  style={[
                    styles.ambientChip,
                    active && {
                      borderColor: isViolet ? '#C9B7F1' : seasonal.accentBorder,
                      backgroundColor: isViolet ? color.lilac : seasonal.accentSoft,
                    },
                  ]}
                >
                  <Strong
                    style={
                      active
                        ? { fontSize: 12, color: isViolet ? color.violet : seasonal.accent }
                        : styles.ambientChipText
                    }
                  >
                    {opt.label}
                  </Strong>
                </Pressable>
              );
            })}
          </View>
        </View>
      </CollapsibleSection>

      {isDemo && mode === 'work' ? <View style={styles.signOut}>
        <Notice text={switchAction.error} />
        <Button label="Sign out" variant="secondary" busy={switchAction.busy} onPress={() => setConfirmSignOut(true)} />
      </View> : isDemo ? (
        <Section title="Local demo accounts" panel>
          <Copy style={styles.accountIntro}>Switch roles to see the other side of a trip.</Copy>
          {demoAccounts.filter(person => !['Prathmesh', 'WorkMaya'].includes(person.name)).map(person => (
            <Row key={person.name} title={person.name} detail={person.name === account ? 'Current account' : undefined}
              leading={<Avatar name={person.name} />}
              trailing={person.name === account ? <Icon name="checkmark-circle" tint={seasonal.accent} /> : undefined}
              onPress={!account || person.name === account || switchAction.busy
                ? undefined
                : () => void switchAction.run(() => switchAccount(person.name))} />
          ))}
          <Notice text={switchAction.error} />
          <Button label="Sign out" variant="link" disabled={switchAction.busy}
            onPress={() => setConfirmSignOut(true)} />
        </Section>
      ) : (
        <View style={styles.signOut}>
          <Notice text={switchAction.error} />
          <Button
            label="Sign out"
            variant="secondary"
            busy={switchAction.busy}
            onPress={() => setConfirmSignOut(true)}
          />
        </View>
      )}

      {confirmSignOut ? (
        <Modal transparent animationType="fade" onRequestClose={() => !switchAction.busy && setConfirmSignOut(false)}>
          <View style={styles.modalBackdrop}>
            <Pressable style={styles.modalFlex} disabled={switchAction.busy} onPress={() => setConfirmSignOut(false)} />
            <View style={styles.confirmSheet}>
              <Title compact>Sign out of Halo?</Title>
              <Quiet>You’ll need to sign back in to receive trip updates or trigger alerts from this account.</Quiet>
              <Notice text={switchAction.error} />
              <Button
                label="Sign out"
                variant="danger"
                busy={switchAction.busy}
                onPress={() => {
                  const action = isDemo || account?.startsWith('email:') ? resetDemoSignIn : signOutCognito;
                  void switchAction.run(async () => {
                    await action();
                    setConfirmSignOut(false);
                  });
                }}
              />
              <Button label="Cancel" variant="link" disabled={switchAction.busy} onPress={() => setConfirmSignOut(false)} />
            </View>
          </View>
        </Modal>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  // TEMP: Active SOS indicator style preview
  sosPreviewCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#E0B5AE',
    backgroundColor: '#FFF7F5',
    padding: 12,
    gap: 10,
  },
  sosPreviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sosPreviewToggle: {
    minWidth: 52,
    minHeight: 34,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#D6C4C1',
    backgroundColor: color.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  sosPreviewToggleOn: {
    backgroundColor: '#B52E1C',
    borderColor: '#B52E1C',
  },
  sosPreviewOptions: {
    flexDirection: 'row',
    gap: 8,
  },
  sosPreviewChip: {
    flex: 1,
    minHeight: 36,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sosPreviewChipOn: {
    backgroundColor: '#301333',
    borderColor: '#301333',
  },
  identityCard: {
    flexDirection: 'row',
    gap: s(13),
    alignItems: 'center',
    padding: s(15),
    borderRadius: s(18),
    backgroundColor: color.lilac,
    borderWidth: 1,
    borderColor: '#D8C8F2',
  },
  avatarRing: {
    padding: 2,
    borderRadius: s(30),
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    backgroundColor: color.lilac,
  },
  identityCopy: { flex: 1, minWidth: 0, gap: 1 },
  identityName: { fontSize: sf(18.5), lineHeight: sf(22), color: color.ink },
  identitySub: { fontSize: sf(13), color: '#5E536E' },
  identityMeta: { fontSize: sf(11.5), color: color.violet, marginTop: 1 },
  identityMetaChristmas: { fontSize: sf(11.5), color: '#7B265B', marginTop: 1 },
  identityArrowCircle: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DED1F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logSpotlight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    backgroundColor: '#231340',
    borderRadius: s(20),
    paddingHorizontal: s(16),
    paddingVertical: s(15),
    overflow: 'hidden',
  },
  logGlow: {
    position: 'absolute',
    top: -30,
    right: -18,
    width: s(118),
    height: s(118),
    borderRadius: s(59),
    backgroundColor: 'rgba(130, 95, 240, 0.30)',
  },
  logCopy: { flex: 1, gap: 2 },
  logEyebrow: {
    fontSize: sf(10),
    letterSpacing: 1.2,
    color: '#C8B8F2',
  },
  logEyebrowChristmas: {
    fontSize: sf(10),
    letterSpacing: 1.2,
    color: '#F6D78E',
  },
  logTitle: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(21),
    lineHeight: sf(26),
    color: '#FFF9F7',
  },
  logSub: {
    fontSize: sf(12.5),
    color: 'rgba(255, 249, 247, 0.78)',
  },
  logPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
    paddingHorizontal: s(11),
    paddingVertical: s(7),
    borderRadius: 999,
    backgroundColor: '#FFF9F7',
  },
  logPillText: {
    fontSize: sf(12.5),
    color: '#231340',
  },
  logPillTextChristmas: {
    fontSize: sf(12.5),
    color: '#2C1532',
  },
  accountIntro: { paddingTop: s(12), paddingBottom: s(3) },
  collapsibleBlock: { gap: s(7) },
  collapsibleHeaderExpanded: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    paddingHorizontal: 2,
    paddingVertical: s(3),
  },
  collapsibleCardCollapsed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(11),
    borderRadius: s(17),
    borderWidth: 1,
    borderColor: '#E5DAEE',
    backgroundColor: '#FFFCFA',
    paddingHorizontal: s(14),
    paddingVertical: s(13),
  },
  collapsibleTitleWrap: { flex: 1, minWidth: 0, gap: 1 },
  collapsibleTitle: { fontSize: sf(15), color: color.ink },
  collapsibleSummary: { fontSize: sf(12), color: color.muted },
  chevronPill: {
    width: s(28),
    height: s(28),
    borderRadius: s(14),
    backgroundColor: '#F4EEF7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevronPillOpen: {
    backgroundColor: '#EEE6FA',
  },
  chevronExpanded: { transform: [{ rotate: '180deg' }] },
  chevronCollapsed: { transform: [{ rotate: '0deg' }] },
  collapsiblePanel: {
    borderRadius: s(17),
    borderWidth: 1,
    borderColor: '#E5DAEE',
    backgroundColor: '#FFFCFA',
    paddingHorizontal: s(13),
    overflow: 'hidden',
  },
  signOut: { gap: s(8), marginTop: s(12) },
  ambientWrap: { paddingVertical: s(10), paddingHorizontal: s(4), gap: s(6), borderTopWidth: 1, borderColor: '#EFE7F2', marginTop: s(4) },
  ambientTitle: { fontSize: sf(14), color: color.ink },
  ambientSub: { fontSize: sf(12), color: color.muted },
  ambientRow: { flexDirection: 'row', flexWrap: 'wrap', gap: s(6), paddingTop: 2 },
  ambientChip: { paddingHorizontal: s(10), paddingVertical: s(6), borderRadius: 999, borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFFFF' },
  ambientChipActive: { borderColor: '#C9B7F1', backgroundColor: color.lilac },
  ambientChipText: { fontSize: sf(12), color: color.ink },
  ambientChipTextActive: { fontSize: sf(12), color: color.violet },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#1C153A66' },
  modalFlex: { flex: 1 },
  confirmSheet: {
    padding: s(24),
    paddingBottom: s(38),
    gap: s(12),
    backgroundColor: '#FFFCFA',
    borderTopLeftRadius: s(28),
    borderTopRightRadius: s(28),
  },
});
