import { requireOptionalNativeModule } from 'expo';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  AppState,
  Modal,
  NativeModules,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TurboModuleRegistry,
  View,
} from 'react-native';

import {
  type Circle,
  type ConnectProfile,
  type ConnectRequestItem,
  isDirectCircle,
} from '../api';
import { buildInviteLink, expiryLabel, formatInviteCode, type ActiveInviteShare } from '../components/InviteSheets';
import { QRCode } from '../components/QRCode';
import { Avatar, Button, color, Copy, Dock, Icon, Loading, Notice, Page, Quiet, Strong } from '../components/ui';
import { hapticSuccess, hapticTap, hapticTick } from '../haptics';
import { s, sf } from '../layout';
import { useSeasonalTheme } from '../seasonal-theme';
import { useAction, useSession } from '../session';

function hasViewShot(): boolean {
  if (Platform.OS === 'web') return false;
  try {
    return Boolean(TurboModuleRegistry.get('RNViewShot') || NativeModules.RNViewShot);
  } catch {
    return Boolean(NativeModules.RNViewShot);
  }
}

function hasBrightness(): boolean {
  return Platform.OS !== 'web' && Boolean(requireOptionalNativeModule('ExpoBrightness'));
}

function hasSharing(): boolean {
  return Platform.OS !== 'web' && Boolean(requireOptionalNativeModule('ExpoSharing'));
}

function hasMediaLibraryNext(): boolean {
  return Platform.OS !== 'web' && Boolean(requireOptionalNativeModule('ExpoMediaLibraryNext'));
}

export default function MyQRScreen() {
  const { api, data, profileName, profileAvatar, refresh } = useSession();
  const seasonal = useSeasonalTheme();
  const action = useAction();

  const [tab, setTab] = useState<'personal' | 'circle'>('personal');
  const [profile, setProfile] = useState<ConnectProfile | null>(null);
  const [loadError, setLoadError] = useState('');
  const [copied, setCopied] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [justConnected, setJustConnected] = useState<{ name: string; userId: number; circleId: string; avatar?: string } | null>(null);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [addingSos, setAddingSos] = useState(false);
  const [sosAddedIds, setSosAddedIds] = useState<Record<number, boolean>>({});
  const [savingCard, setSavingCard] = useState(false);
  const [sharingCard, setSharingCard] = useState(false);
  const [cardSaved, setCardSaved] = useState(false);

  const ownedGroups = (data?.circles ?? []).filter(c => !isDirectCircle(c) && c.owner_id === data?.me.id);
  const [selectedCircleId, setSelectedCircleId] = useState<string>('');
  const activeCircle: Circle | undefined = ownedGroups.find(c => c.id === selectedCircleId) ?? ownedGroups[0];
  const [circleInvites, setCircleInvites] = useState<Record<string, ActiveInviteShare>>({});
  const [creatingInvite, setCreatingInvite] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cardShotRef = useRef<View | null>(null);

  const loadProfile = useCallback(async (quiet = false) => {
    if (!api) return;
    try {
      const next = await api.connectMe();
      setProfile(next);
      if (!quiet) setLoadError('');
    } catch {
      if (!quiet) setLoadError('Couldn’t load your QR code. Pull to retry.');
    }
  }, [api]);

  useFocusEffect(useCallback(() => {
    let alive = true;
    let originalBrightness: number | null = null;
    const boostBrightness = async () => {
      if (!hasBrightness()) return;
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const Brightness = require('expo-brightness') as typeof import('expo-brightness');
        if (originalBrightness === null) {
          originalBrightness = await Brightness.getBrightnessAsync().catch(() => null);
        }
        if (alive && AppState.currentState === 'active') {
          await Brightness.setBrightnessAsync(1);
        }
      } catch {
        // Ignore on devices that disallow brightness override.
      }
    };
    const restoreBrightness = () => {
      if (!hasBrightness()) return;
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const Brightness = require('expo-brightness') as typeof import('expo-brightness');
        if (Platform.OS === 'android') {
          void Brightness.restoreSystemBrightnessAsync().catch(() => undefined);
        } else if (originalBrightness !== null) {
          void Brightness.setBrightnessAsync(originalBrightness).catch(() => undefined);
        }
      } catch {
        // Ignore restore failures.
      }
    };

    void boostBrightness();
    if (!api) {
      return () => {
        alive = false;
        restoreBrightness();
      };
    }
    void loadProfile();
    const timer = setInterval(() => {
      if (alive && tab === 'personal' && AppState.currentState === 'active') {
        void loadProfile(true);
      }
    }, 2500);
    const sub = AppState.addEventListener('change', state => {
      if (!alive) return;
      if (state === 'active') {
        void boostBrightness();
        if (tab === 'personal') void loadProfile(true);
      } else {
        restoreBrightness();
      }
    });
    return () => {
      alive = false;
      clearInterval(timer);
      sub.remove();
      restoreBrightness();
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      if (savedTimer.current) clearTimeout(savedTimer.current);
    };
  }, [api, loadProfile, tab]));

  const currentInvite = activeCircle ? circleInvites[activeCircle.id] : undefined;
  const qrValue = tab === 'personal'
    ? (profile?.link_url ?? '')
    : (currentInvite ? buildInviteLink(currentInvite.token ?? currentInvite.shortCode) : '');
  const rawShortCode = tab === 'personal' ? profile?.short_code : currentInvite?.shortCode;
  const displayCode = rawShortCode ? formatInviteCode(rawShortCode) : '';

  const copyCode = async () => {
    if (!displayCode) return;
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(displayCode);
      } else if (requireOptionalNativeModule('ExpoClipboard')) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const Clipboard = require('expo-clipboard') as typeof import('expo-clipboard');
        await Clipboard.setStringAsync(displayCode);
      } else {
        setLoadError('Copy isn’t available on this build.');
        return;
      }
      hapticTick();
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      setLoadError('Couldn’t copy code.');
    }
  };

  const captureCardUri = async (): Promise<string | null> => {
    if (!hasViewShot() || !cardShotRef.current) return null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ViewShot = require('react-native-view-shot') as typeof import('react-native-view-shot');
      const uri = await ViewShot.captureRef(cardShotRef, {
        format: 'png',
        quality: 1,
        result: 'tmpfile',
      });
      return uri || null;
    } catch {
      return null;
    }
  };

  const shareCurrent = async () => {
    if (!qrValue || sharingCard) return;
    const message = tab === 'personal'
      ? `Connect with me on Halo: ${qrValue}\n\nOr enter code ${displayCode} inside Halo → Scan QR.`
      : `Join my ${activeCircle?.name ?? 'Halo'} circle: ${qrValue}\n\nOr enter code ${displayCode}.`;
    setSharingCard(true);
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(qrValue);
        setCopied(true);
        return;
      }
      if (hasViewShot() && hasSharing()) {
        const uri = await captureCardUri();
        if (uri) {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const Sharing = require('expo-sharing') as typeof import('expo-sharing');
          const available = await Sharing.isAvailableAsync();
          if (available) {
            await Sharing.shareAsync(uri, {
              mimeType: 'image/png',
              dialogTitle: tab === 'personal' ? 'Share my Halo QR card' : `Share ${activeCircle?.name ?? 'Circle'} QR card`,
            });
            return;
          }
        }
      }
      await Share.share({ message });
    } catch {
      // Cancelled share sheet.
    } finally {
      setSharingCard(false);
    }
  };

  const saveCardImage = async () => {
    if (!qrValue || savingCard) return;
    setLoadError('');
    if (!hasViewShot() || !hasMediaLibraryNext()) {
      setLoadError('Install the latest Halo build to save QR cards to Photos.');
      return;
    }
    setSavingCard(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const MediaLibrary = require('expo-media-library') as typeof import('expo-media-library');
      const perm = await MediaLibrary.requestPermissionsAsync(true, ['photo']);
      if (!perm.granted) {
        setLoadError('Allow photo access to save your QR card.');
        return;
      }
      const uri = await captureCardUri();
      if (!uri) {
        setLoadError('Couldn’t render your QR card. Try again.');
        return;
      }
      await MediaLibrary.Asset.create(uri);
      hapticSuccess();
      setCardSaved(true);
      if (savedTimer.current) clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setCardSaved(false), 2200);
    } catch {
      setLoadError('Couldn’t save your QR card right now.');
    } finally {
      setSavingCard(false);
    }
  };

  const isSosContact = (userId: number) => Boolean(
    sosAddedIds[userId] || (data?.emergencyContacts ?? []).some(c => c.halo_user_id === userId),
  );

  const addConnectedAsSos = () => {
    if (!api || !justConnected || addingSos || isSosContact(justConnected.userId)) return;
    const target = justConnected;
    setAddingSos(true);
    setLoadError('');
    void api.saveEmergencyContact(undefined, {
      name: target.name,
      phone_number: '',
      relationship: 'Trusted contact',
      halo_user_id: target.userId,
    })
      .then(() => {
        hapticSuccess();
        setSosAddedIds(prev => ({ ...prev, [target.userId]: true }));
        void refresh();
      })
      .catch(() => setLoadError('Couldn’t add emergency contact right now.'))
      .finally(() => setAddingSos(false));
  };

  const createCircleQR = async (circle: Circle) => {
    if (!api || creatingInvite) return;
    setCreatingInvite(true);
    setLoadError('');
    try {
      const created = await api.invite(circle.id);
      setCircleInvites(prev => ({
        ...prev,
        [circle.id]: {
          token: created.token,
          shortCode: created.short_code,
          email: created.email || undefined,
          expiresAt: created.expires_at,
        },
      }));
    } catch {
      setLoadError('Couldn’t create a Circle QR right now.');
    } finally {
      setCreatingInvite(false);
    }
  };

  const togglePaused = () => {
    if (!api || !profile) return;
    void action.run(async () => {
      const updated = await api.updateConnectSettings(!profile.paused);
      setProfile(updated);
      setMenuOpen(false);
    });
  };

  const performReset = () => {
    if (!api) return;
    void action.run(async () => {
      const updated = await api.resetConnectCode();
      setProfile(updated);
      setConfirmReset(false);
      setMenuOpen(false);
      hapticSuccess();
    });
  };

  const acceptIncoming = (req: ConnectRequestItem) => {
    if (!api || busyRequestId) return;
    setBusyRequestId(req.id);
    setLoadError('');
    void api.acceptConnectionRequest(req.id)
      .then(circle => {
        hapticSuccess();
        setProfile(prev => prev ? {
          ...prev,
          pending_requests: prev.pending_requests.filter(item => item.id !== req.id),
        } : prev);
        setJustConnected({ name: req.name, userId: req.user_id, circleId: circle.id, avatar: req.avatar });
        void refresh();
      })
      .catch(() => setLoadError('Couldn’t accept that request. Try again.'))
      .finally(() => setBusyRequestId(null));
  };

  const declineIncoming = (req: ConnectRequestItem) => {
    if (!api || busyRequestId) return;
    setBusyRequestId(req.id);
    setLoadError('');
    void api.declineConnectionRequest(req.id)
      .then(() => {
        setProfile(prev => prev ? {
          ...prev,
          pending_requests: prev.pending_requests.filter(item => item.id !== req.id),
        } : prev);
        void refresh();
      })
      .catch(() => setLoadError('Couldn’t decline that request.'))
      .finally(() => setBusyRequestId(null));
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace('/circles'));
  const pending = profile?.pending_requests ?? [];

  return (
    <Page
      onBack={back}
      headerTitle="My QR"
      contentStyle={styles.body}
      headerAccessory={tab === 'personal' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="QR options"
          hitSlop={10}
          onPress={() => { setConfirmReset(false); setMenuOpen(true); }}
          style={({ pressed }) => [styles.headerIconBtn, pressed && styles.dim]}
        >
          <Icon name="more-outline" size={22} tint={color.ink} />
        </Pressable>
      ) : undefined}
      footer={
        <Dock>
          <View style={styles.dockRow}>
            <Pressable
              accessibilityRole="button"
              disabled={!qrValue || sharingCard}
              onPress={() => void shareCurrent()}
              style={({ pressed }) => [
                styles.dockBtn,
                { backgroundColor: seasonal.accent, borderColor: seasonal.accent },
                (!qrValue || sharingCard) && styles.disabled,
                pressed && styles.dim,
              ]}
            >
              <Icon name="arrow-forward" size={17} tint={color.white} />
              <Strong style={styles.dockPrimaryText}>{sharingCard ? 'Preparing…' : 'Share card'}</Strong>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/scan-qr')}
              style={({ pressed }) => [styles.dockBtn, styles.dockSecondary, pressed && styles.dim]}
            >
              <Icon name="qr-code-outline" size={17} tint={color.ink} />
              <Strong style={styles.dockSecondaryText}>Scan QR</Strong>
            </Pressable>
          </View>
        </Dock>
      }
    >
      {/* Mode switch: Personal (1-to-1) vs Circle */}
      <View style={styles.segment} accessibilityRole="tablist">
        {([
          { id: 'personal', label: 'Personal · 1-to-1' },
          { id: 'circle', label: 'Circle invite' },
        ] as const).map(item => {
          const active = tab === item.id;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => {
                hapticTick();
                setTab(item.id);
                setCopied(false);
                if (item.id === 'circle' && activeCircle && !circleInvites[activeCircle.id]) {
                  void createCircleQR(activeCircle);
                }
              }}
              style={[styles.segmentBtn, active && styles.segmentBtnOn]}
            >
              <Strong style={active ? { ...styles.segmentTextOn, color: seasonal.accentText } : styles.segmentText}>
                {item.label}
              </Strong>
            </Pressable>
          );
        })}
      </View>

      <Notice text={loadError || action.error} />

      {/* Live in-place incoming request banner (no closing QR!) */}
      {tab === 'personal' && justConnected ? (
        <View style={styles.connectedCard}>
          <View style={styles.connectedTop}>
            <Avatar name={justConnected.name} portrait={justConnected.avatar || undefined} size={42} />
            <View style={styles.fill}>
              <Strong style={styles.connectedTitle}>Connected with {justConnected.name}</Strong>
              <Quiet style={styles.small}>1-to-1 · live location stays off</Quiet>
            </View>
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setJustConnected(null)}>
              <Icon name="close-circle-outline" size={20} tint="#146353" />
            </Pressable>
          </View>
          <View style={styles.connectedActions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({
                pathname: '/conversation',
                params: { thread: `dm:${justConnected.userId}`, title: justConnected.name, subtitle: 'Direct connection', avatarName: justConnected.name },
              })}
              style={({ pressed }) => [styles.inlineBtn, styles.inlineBtnEmerald, pressed && styles.dim]}
            >
              <Icon name="message-outline" size={15} tint={color.white} />
              <Strong style={styles.inlineBtnEmeraldText}>Message</Strong>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/plan-journey', params: { circleId: justConnected.circleId } })}
              style={({ pressed }) => [styles.inlineBtn, styles.inlineBtnOutline, pressed && styles.dim]}
            >
              <Icon name="route-outline" size={15} tint="#146353" />
              <Strong style={styles.inlineBtnOutlineText}>Plan journey</Strong>
            </Pressable>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={addingSos || isSosContact(justConnected.userId)}
            onPress={addConnectedAsSos}
            style={({ pressed }) => [
              styles.sosToggleRow,
              isSosContact(justConnected.userId) && styles.sosToggleRowOn,
              pressed && !isSosContact(justConnected.userId) && styles.dim,
            ]}
          >
            <Icon
              name={isSosContact(justConnected.userId) ? 'checkmark-circle-outline' : 'warning-outline'}
              size={16}
              tint={isSosContact(justConnected.userId) ? '#146353' : '#114B3F'}
            />
            <Strong style={styles.sosToggleText}>
              {isSosContact(justConnected.userId)
                ? 'Added to SOS emergency contacts'
                : addingSos
                  ? 'Adding to SOS contacts…'
                  : 'Add as SOS emergency contact'}
            </Strong>
            {!isSosContact(justConnected.userId) ? (
              <Quiet style={styles.sosOptionalHint}>Optional</Quiet>
            ) : null}
          </Pressable>
        </View>
      ) : null}

      {tab === 'personal' && pending.length > 0 ? pending.map(req => {
        const busy = busyRequestId === req.id;
        return (
          <View key={req.id} style={[styles.requestCard, { borderColor: seasonal.accentBorder, backgroundColor: seasonal.accentSoft }]}>
            <View style={styles.connectedTop}>
              <Avatar name={req.name} portrait={req.avatar || undefined} size={42} />
              <View style={styles.fill}>
                <Strong style={styles.requestTitle}>{req.name} wants to connect</Strong>
                <Quiet style={styles.small}>
                  {req.context_label ? `${req.context_label} · 1-to-1` : '1-to-1 · no live location shared'}
                </Quiet>
              </View>
            </View>
            <View style={styles.connectedActions}>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => acceptIncoming(req)}
                style={({ pressed }) => [styles.inlineBtn, styles.inlineBtnEmerald, busy && styles.disabled, pressed && styles.dim]}
              >
                <Icon name="checkmark" size={16} tint={color.white} />
                <Strong style={styles.inlineBtnEmeraldText}>Accept</Strong>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => declineIncoming(req)}
                style={({ pressed }) => [styles.inlineBtn, styles.inlineBtnWhite, busy && styles.disabled, pressed && styles.dim]}
              >
                <Strong style={styles.declineText}>Decline</Strong>
              </Pressable>
            </View>
          </View>
        );
      }) : null}

      {/* Circle selector pills when in Circle invite mode */}
      {tab === 'circle' ? (
        ownedGroups.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.circleChips}>
            {ownedGroups.map(circle => {
              const selected = activeCircle?.id === circle.id;
              return (
                <Pressable
                  key={circle.id}
                  accessibilityRole="button"
                  onPress={() => {
                    hapticTick();
                    setSelectedCircleId(circle.id);
                    setCopied(false);
                    if (!circleInvites[circle.id]) void createCircleQR(circle);
                  }}
                  style={[
                    styles.circleChip,
                    selected && { backgroundColor: seasonal.accent, borderColor: seasonal.accent },
                  ]}
                >
                  <Strong style={{ fontSize: sf(13.5), color: selected ? color.white : color.ink }}>
                    {circle.name}
                  </Strong>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : (
          <View style={styles.emptyCard}>
            <Copy style={styles.center}>Create a group Circle first to share a Circle invite QR.</Copy>
            <Button label="Go to Circles" variant="secondary" onPress={() => router.replace('/circles')} />
          </View>
        )
      ) : null}

      {/* Main Halo QR Card */}
      {tab === 'personal' && !profile ? (
        <View style={styles.qrCard}>
          <Loading />
          <Quiet style={styles.center}>Preparing your QR code…</Quiet>
        </View>
      ) : tab === 'circle' && (!activeCircle || creatingInvite) ? (
        activeCircle ? (
          <View style={styles.qrCard}>
            <Loading />
            <Quiet style={styles.center}>Creating QR for {activeCircle.name}…</Quiet>
          </View>
        ) : null
      ) : qrValue ? (
        <View style={styles.cardGroup}>
          <View ref={cardShotRef} collapsable={false} style={styles.qrCard}>
            <View style={styles.cardBrandRow}>
              <Text maxFontSizeMultiplier={1.1} style={styles.cardBrand}>
                halo<Text style={{ color: seasonal.accent }}>.</Text>
              </Text>
              <Quiet style={styles.cardKindTag}>
                {tab === 'personal' ? '1-to-1' : 'Circle invite'}
              </Quiet>
            </View>

            <View style={styles.cardIdentity}>
              <Avatar
                name={tab === 'personal' ? (profileName || 'You') : (activeCircle?.name || 'Circle')}
                portrait={tab === 'personal' ? (profileAvatar ?? undefined) : undefined}
                size={52}
              />
              <Text maxFontSizeMultiplier={1.12} style={styles.cardName}>
                {tab === 'personal' ? (profileName || 'Halo user') : activeCircle?.name}
              </Text>
              <Quiet style={styles.cardSubtitle}>
                {tab === 'personal'
                  ? (profile?.paused ? 'Paused · not accepting new scans' : 'Scan in Halo to connect')
                  : `Single-use invite · ${currentInvite ? expiryLabel(currentInvite.expiresAt) : '7 days'}`}
              </Quiet>
            </View>

            <View style={[styles.qrWrap, tab === 'personal' && profile?.paused && styles.qrPaused]}>
              <QRCode value={qrValue} size={196} />
            </View>

            <View style={[styles.codePill, { backgroundColor: seasonal.accentSoft }]}>
              <Strong style={{ ...styles.codeText, color: seasonal.accentText }}>{displayCode}</Strong>
            </View>

            <Quiet style={styles.cardFooter}>
              {tab === 'personal'
                ? 'Live location stays off by default'
                : 'Live location stays off when someone joins'}
            </Quiet>
          </View>

          <View style={styles.cardActionsRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => void copyCode()}
              style={({ pressed }) => [styles.utilityPill, pressed && styles.dim]}
            >
              <Icon name={copied ? 'checkmark' : 'copy-outline'} size={15} tint={copied ? '#167262' : color.ink} />
              <Strong style={{ ...styles.utilityPillText, color: copied ? '#167262' : color.ink }}>
                {copied ? 'Code copied' : 'Copy code'}
              </Strong>
            </Pressable>
            {Platform.OS !== 'web' ? (
              <Pressable
                accessibilityRole="button"
                disabled={savingCard}
                onPress={() => void saveCardImage()}
                style={({ pressed }) => [styles.utilityPill, savingCard && styles.disabled, pressed && styles.dim]}
              >
                <Icon
                  name={cardSaved ? 'checkmark' : 'download-outline'}
                  size={15}
                  tint={cardSaved ? '#167262' : color.ink}
                />
                <Strong style={{ ...styles.utilityPillText, color: cardSaved ? '#167262' : color.ink }}>
                  {cardSaved ? 'Saved' : savingCard ? 'Saving…' : 'Save image'}
                </Strong>
              </Pressable>
            ) : null}
          </View>

          <Quiet style={styles.privacyHint}>
            {tab === 'personal'
              ? 'Requests appear live right here — no need to leave this screen.'
              : 'Generate a new code anytime to invalidate the previous one.'}
          </Quiet>

          {tab === 'circle' && activeCircle ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => void createCircleQR(activeCircle)}
              style={({ pressed }) => [styles.newCodeLink, pressed && styles.dim]}
            >
              <Strong style={{ fontSize: sf(13), color: seasonal.accent }}>Generate new invite code</Strong>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Overflow options modal for personal QR */}
      <Modal transparent visible={menuOpen} animationType="fade" onRequestClose={() => !action.busy && setMenuOpen(false)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalScrim} disabled={action.busy} onPress={() => setMenuOpen(false)} />
          <View style={styles.modalSheet}>
            {confirmReset ? (
              <>
                <Text maxFontSizeMultiplier={1.12} style={styles.modalTitle}>Reset your QR code?</Text>
                <Copy>Any old screenshots or shared links will stop working immediately. Your existing connections stay active.</Copy>
                <Button label="Reset QR code" variant="danger" busy={action.busy} onPress={performReset} />
                <Button label="Cancel" variant="link" disabled={action.busy} onPress={() => setConfirmReset(false)} />
              </>
            ) : (
              <>
                <Text maxFontSizeMultiplier={1.12} style={styles.modalTitle}>QR privacy</Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={action.busy}
                  onPress={togglePaused}
                  style={({ pressed }) => [styles.menuRow, pressed && styles.dim]}
                >
                  <Icon name="lock-closed-outline" size={20} tint={color.ink} />
                  <View style={styles.fill}>
                    <Strong>{profile?.paused ? 'Resume QR requests' : 'Pause QR requests'}</Strong>
                    <Quiet style={styles.small}>
                      {profile?.paused ? 'Allow new scans again' : 'Temporarily block new scans'}
                    </Quiet>
                  </View>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={action.busy}
                  onPress={() => { hapticTap(); setConfirmReset(true); }}
                  style={({ pressed }) => [styles.menuRow, styles.menuRowLast, pressed && styles.dim]}
                >
                  <Icon name="refresh-outline" size={20} tint={color.red} />
                  <View style={styles.fill}>
                    <Strong style={{ color: color.red }}>Reset my QR code</Strong>
                    <Quiet style={styles.small}>Invalidate previous screenshots or links</Quiet>
                  </View>
                </Pressable>
                <Button label="Close" variant="link" onPress={() => setMenuOpen(false)} />
              </>
            )}
          </View>
        </View>
      </Modal>
    </Page>
  );
}

const styles = StyleSheet.create({
  body: { gap: s(14), paddingBottom: s(20) },
  fill: { flex: 1, minWidth: 0, gap: 1 },
  small: { fontSize: sf(12.5), lineHeight: sf(17) },
  center: { textAlign: 'center' },
  dim: { opacity: 0.72 },
  disabled: { opacity: 0.45 },
  headerIconBtn: {
    width: s(40),
    height: s(40),
    borderRadius: s(20),
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(-6),
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: '#F1EAF6',
    borderRadius: s(14),
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: s(40),
    borderRadius: s(11),
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnOn: {
    backgroundColor: color.white,
    boxShadow: '0 2px 6px rgba(48, 19, 51, 0.08)',
  },
  segmentText: { fontSize: sf(13.5), color: color.muted },
  segmentTextOn: { fontSize: sf(13.5) },
  requestCard: {
    borderRadius: s(20),
    borderWidth: 1,
    padding: s(14),
    gap: s(12),
  },
  requestTitle: { fontSize: sf(15.5), color: color.ink },
  connectedCard: {
    borderRadius: s(20),
    borderWidth: 1,
    borderColor: '#C5E0D0',
    backgroundColor: '#ECF7F1',
    padding: s(14),
    gap: s(12),
  },
  connectedTop: { flexDirection: 'row', alignItems: 'center', gap: s(11) },
  connectedTitle: { fontSize: sf(15.5), color: '#114B3F' },
  connectedActions: { flexDirection: 'row', gap: s(8) },
  inlineBtn: {
    flex: 1,
    minHeight: s(42),
    borderRadius: s(12),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(6),
  },
  inlineBtnEmerald: { backgroundColor: '#167262' },
  inlineBtnEmeraldText: { color: color.white, fontSize: sf(14) },
  inlineBtnOutline: { backgroundColor: color.white, borderWidth: 1, borderColor: '#B8DCC8' },
  inlineBtnOutlineText: { color: '#146353', fontSize: sf(14) },
  inlineBtnWhite: { backgroundColor: color.white, borderWidth: 1, borderColor: color.line },
  declineText: { color: color.ink, fontSize: sf(14) },
  sosToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    backgroundColor: 'rgba(255,255,255,0.72)',
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: '#C5E0D0',
    paddingHorizontal: s(12),
    paddingVertical: s(10),
  },
  sosToggleRowOn: { backgroundColor: '#DCF0E5', borderColor: '#B5D9C5' },
  sosToggleText: { flex: 1, fontSize: sf(13.5), color: '#114B3F' },
  sosOptionalHint: { fontSize: sf(11.5), color: '#3E6E61' },
  circleChips: { flexDirection: 'row', gap: s(8), paddingVertical: 2 },
  circleChip: {
    minHeight: s(38),
    paddingHorizontal: s(14),
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardGroup: { gap: s(12), alignItems: 'center' },
  qrCard: {
    width: '100%',
    backgroundColor: color.paper,
    borderRadius: s(24),
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: s(20),
    paddingVertical: s(20),
    alignItems: 'center',
    gap: s(12),
  },
  cardBrandRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardBrand: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(22),
    letterSpacing: -0.8,
    color: color.ink,
  },
  cardKindTag: {
    fontSize: sf(12),
    color: color.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.7,
  },
  cardIdentity: { alignItems: 'center', gap: s(4) },
  cardName: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(24),
    lineHeight: sf(30),
    color: color.ink,
    marginTop: s(2),
  },
  cardSubtitle: { fontSize: sf(13), color: color.muted, textAlign: 'center' },
  qrWrap: { paddingVertical: s(2) },
  qrPaused: { opacity: 0.25 },
  codePill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: s(18),
    paddingVertical: s(9),
    borderRadius: 999,
  },
  codeText: { fontSize: sf(15.5), letterSpacing: 1.8, fontVariant: ['tabular-nums'] },
  cardFooter: { fontSize: sf(12), color: color.muted, textAlign: 'center' },
  cardActionsRow: { flexDirection: 'row', gap: s(10), width: '100%' },
  utilityPill: {
    flex: 1,
    minHeight: s(42),
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(7),
  },
  utilityPillText: { fontSize: sf(13.5) },
  privacyHint: { fontSize: sf(12.5), lineHeight: sf(17), color: color.muted, textAlign: 'center' },
  newCodeLink: { paddingVertical: s(2) },
  emptyCard: {
    backgroundColor: '#FFFCFA',
    borderRadius: s(20),
    borderWidth: 1,
    borderColor: color.line,
    padding: s(22),
    alignItems: 'center',
    gap: s(12),
  },
  dockRow: { flexDirection: 'row', gap: s(9) },
  dockBtn: {
    flex: 1,
    minHeight: s(50),
    borderRadius: s(14),
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
  },
  dockPrimaryText: { color: color.white, fontSize: sf(15) },
  dockSecondary: { backgroundColor: '#FFFCFA', borderColor: color.line },
  dockSecondaryText: { color: color.ink, fontSize: sf(15) },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#1C153A66' },
  modalScrim: { flex: 1 },
  modalSheet: {
    backgroundColor: '#FFFCFA',
    borderTopLeftRadius: s(26),
    borderTopRightRadius: s(26),
    padding: s(22),
    paddingBottom: s(34),
    gap: s(12),
  },
  modalTitle: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(24),
    lineHeight: sf(30),
    color: color.ink,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    paddingVertical: s(12),
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  menuRowLast: { borderBottomWidth: 0 },
});
