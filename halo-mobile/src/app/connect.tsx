import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';

import type { ConnectPreview } from '../api';
import { Avatar, Button, color, Copy, Dock, Icon, Loading, Notice, Page, Quiet, Strong } from '../components/ui';
import { hapticSuccess } from '../haptics';
import { s, sf } from '../layout';
import { useSeasonalTheme } from '../seasonal-theme';
import { errorMessage, useAction, useSession } from '../session';

export default function ConnectLinkScreen() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const { api, account, data, ready, refresh } = useSession();
  const seasonal = useSeasonalTheme();
  const action = useAction();
  const resolvedCode = (code ?? '').trim();
  const [result, setResult] = useState<{ code: string; preview?: ConnectPreview; error?: string } | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [connectedCircleId, setConnectedCircleId] = useState<string | null>(null);
  const [addingSos, setAddingSos] = useState(false);
  const [sosError, setSosError] = useState('');
  const [sosAddedLocal, setSosAddedLocal] = useState(false);

  useEffect(() => {
    let active = true;
    if (!ready || !api || !account || !resolvedCode) return;
    void api.previewConnect(resolvedCode)
      .then(preview => {
        if (!active) return;
        setResult({ code: resolvedCode, preview });
        if (preview.already_connected && preview.circle_id) {
          setConnectedCircleId(preview.circle_id);
        } else if (preview.pending_direction === 'outgoing') {
          setWaiting(true);
        }
      })
      .catch(err => {
        if (active) setResult({ code: resolvedCode, error: errorMessage(err) });
      });
    return () => { active = false; };
  }, [api, account, ready, resolvedCode]);

  // While waiting for the other person to accept on their My QR screen, poll smoothly so this flips live!
  useEffect(() => {
    if (!waiting || !api || !resolvedCode || connectedCircleId) return;
    let alive = true;
    const check = () => {
      if (!alive || AppState.currentState !== 'active') return;
      void api.previewConnect(resolvedCode).then(preview => {
        if (!alive) return;
        setResult({ code: resolvedCode, preview });
        if (preview.already_connected && preview.circle_id) {
          hapticSuccess();
          setWaiting(false);
          setConnectedCircleId(preview.circle_id);
          void refresh();
        }
      }).catch(() => undefined);
    };
    const timer = setInterval(check, 2500);
    const sub = AppState.addEventListener('change', state => { if (state === 'active') check(); });
    return () => {
      alive = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [api, connectedCircleId, refresh, resolvedCode, waiting]);

  const current = result?.code === resolvedCode ? result : null;
  const loading = !ready || Boolean(api && account && resolvedCode && !current);
  const error = ready && api && account && !resolvedCode
    ? 'No connection code was found in this link.'
    : current?.error ?? '';
  const preview = current?.preview ?? null;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/circles'));
  const isSosContact = Boolean(
    sosAddedLocal || (preview && (data?.emergencyContacts ?? []).some(c => c.halo_user_id === preview.user_id)),
  );

  const addAsSosContact = () => {
    if (!api || !preview || addingSos || isSosContact) return;
    setAddingSos(true);
    setSosError('');
    void api.saveEmergencyContact(undefined, {
      name: preview.name,
      phone_number: '',
      relationship: 'Trusted contact',
      halo_user_id: preview.user_id,
    })
      .then(() => {
        hapticSuccess();
        setSosAddedLocal(true);
        void refresh();
      })
      .catch(err => setSosError(errorMessage(err)))
      .finally(() => setAddingSos(false));
  };

  const sendRequest = () => {
    if (!api || !resolvedCode) return;
    void action.run(async () => {
      const res = await api.sendConnectRequest(resolvedCode);
      if (res.status === 'connected') {
        hapticSuccess();
        setConnectedCircleId(res.circle.id);
        setWaiting(false);
        await refresh();
      } else {
        setWaiting(true);
      }
    });
  };

  const acceptReverse = () => {
    if (!api || !preview?.request_id) return;
    void action.run(async () => {
      const circle = await api.acceptConnectionRequest(preview.request_id!);
      hapticSuccess();
      setConnectedCircleId(circle.id);
      setWaiting(false);
      await refresh();
    });
  };

  const footer = loading ? undefined : !account ? (
    <Dock><Button label="Sign in to Halo" icon="arrow-forward" onPress={() => router.replace('/welcome')} /></Dock>
  ) : error || preview?.is_self ? (
    <Dock><Button label="Back to Circles" variant="secondary" onPress={() => router.replace('/circles')} /></Dock>
  ) : connectedCircleId && preview ? (
    <Dock>
      <Button
        label={`Message ${preview.name}`}
        icon="message-outline"
        onPress={() => router.replace({
          pathname: '/conversation',
          params: { thread: `dm:${preview.user_id}`, title: preview.name, subtitle: 'Direct connection', avatarName: preview.name },
        })}
      />
      <Button
        label="Plan a journey"
        variant="secondary"
        icon="route-outline"
        onPress={() => router.replace({ pathname: '/plan-journey', params: { circleId: connectedCircleId } })}
      />
    </Dock>
  ) : preview?.pending_direction === 'incoming' && preview.request_id ? (
    <Dock>
      <Notice text={action.error} />
      <Button label={`Accept ${preview.name}`} icon="checkmark" style={styles.emeraldBtn} busy={action.busy} onPress={acceptReverse} />
      <Button label="Not now" variant="link" onPress={back} />
    </Dock>
  ) : waiting ? (
    <Dock>
      <Button label="Done" variant="secondary" onPress={() => router.replace('/circles')} />
    </Dock>
  ) : preview ? (
    <Dock>
      <Notice text={action.error} />
      <Button label={`Connect with ${preview.name}`} icon="person-add-outline" busy={action.busy} onPress={sendRequest} />
      <Button label="Cancel" variant="link" disabled={action.busy} onPress={back} />
    </Dock>
  ) : undefined;

  return (
    <Page onBack={back} headerTitle="Connect" contentStyle={styles.body} footer={footer}>
      {loading ? (
        <View style={styles.stateCard}>
          <Loading />
          <Quiet style={styles.center}>Checking Halo connection…</Quiet>
        </View>
      ) : !account ? (
        <View style={[styles.heroCard, { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder }]}>
          <Text maxFontSizeMultiplier={1.15} style={styles.name}>Connect on Halo</Text>
          <Copy style={styles.center}>Sign in to connect 1-to-1, then scan this QR code again.</Copy>
        </View>
      ) : error ? (
        <View style={styles.errorCard}>
          <Icon name="warning-outline" size={24} tint={color.red} />
          <Text maxFontSizeMultiplier={1.15} style={styles.name}>Can’t connect</Text>
          <Copy style={styles.center}>{error}</Copy>
        </View>
      ) : preview?.is_self ? (
        <View style={styles.stateCard}>
          <Avatar name={preview.name} portrait={preview.avatar || undefined} size={58} />
          <Text maxFontSizeMultiplier={1.15} style={styles.name}>That’s your QR code</Text>
          <Copy style={styles.center}>Share it with someone else so they can connect with you.</Copy>
        </View>
      ) : connectedCircleId && preview ? (
        <View style={styles.stack}>
          <View style={styles.connectedCard}>
            <Avatar name={preview.name} portrait={preview.avatar || undefined} size={62} />
            <View style={styles.emeraldPill}>
              <Strong style={styles.emeraldPillText}>CONNECTED</Strong>
            </View>
            <Text maxFontSizeMultiplier={1.15} style={styles.name}>{preview.name}</Text>
            {preview.context_label ? (
              <Quiet style={styles.contextLine}>{preview.context_label}</Quiet>
            ) : null}
            <Quiet style={styles.center}>You can now chat or share journeys anytime. Live location stays off until you turn it on.</Quiet>
          </View>
          <View style={styles.sosCard}>
            <View style={styles.sosRow}>
              <View style={[styles.sosIconWrap, isSosContact && styles.sosIconWrapOn]}>
                <Icon
                  name={isSosContact ? 'checkmark-circle-outline' : 'warning-outline'}
                  size={18}
                  tint={isSosContact ? '#167262' : color.ink}
                />
              </View>
              <View style={styles.sosCopyWrap}>
                <Strong style={styles.sosTitle}>
                  {isSosContact ? `${preview.name} is an SOS contact` : 'Add as emergency contact'}
                </Strong>
                <Quiet style={styles.sosSub}>
                  {isSosContact ? 'Will be alerted when you trigger SOS' : 'Optional · alerted when you trigger SOS'}
                </Quiet>
              </View>
              {!isSosContact ? (
                <Button
                  label="Add"
                  variant="secondary"
                  busy={addingSos}
                  style={styles.sosAddBtn}
                  onPress={addAsSosContact}
                />
              ) : null}
            </View>
            <Notice text={sosError} />
          </View>
        </View>
      ) : waiting && preview ? (
        <View style={[styles.heroCard, { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder }]}>
          <Avatar name={preview.name} portrait={preview.avatar || undefined} size={62} />
          <Text maxFontSizeMultiplier={1.15} style={styles.name}>Request sent</Text>
          {preview.context_label ? (
            <View style={styles.contextPill}>
              <Icon name="people-outline" size={14} tint={seasonal.accentText} />
              <Strong style={{ fontSize: sf(12.5), color: seasonal.accentText }}>{preview.context_label}</Strong>
            </View>
          ) : null}
          <Copy style={styles.center}>Waiting for {preview.name} to tap Accept on their phone. This screen updates automatically.</Copy>
        </View>
      ) : preview ? (
        <View style={styles.stack}>
          <View style={[styles.heroCard, { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder }]}>
            <Avatar name={preview.name} portrait={preview.avatar || undefined} size={64} />
            <Text maxFontSizeMultiplier={1.15} style={styles.name}>{preview.name}</Text>
            {preview.context_label ? (
              <View style={styles.contextPill}>
                <Icon name="people-outline" size={14} tint={seasonal.accentText} />
                <Strong style={{ fontSize: sf(12.5), color: seasonal.accentText }}>{preview.context_label}</Strong>
              </View>
            ) : (
              <Quiet style={styles.center}>1-to-1 connection on Halo</Quiet>
            )}
          </View>
          <View style={styles.trustCard}>
            <View style={styles.trustRow}>
              <Icon name="lock-closed-outline" size={18} tint={seasonal.accent} />
              <Quiet style={styles.trustCopy}>No live location is shared by connecting.</Quiet>
            </View>
            <View style={styles.trustDivider} />
            <View style={styles.trustRow}>
              <Icon name="checkmark-circle-outline" size={18} tint="#167262" />
              <Quiet style={styles.trustCopy}>You can message, share trips, or disconnect anytime.</Quiet>
            </View>
          </View>
        </View>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  body: { gap: s(14), paddingBottom: s(20) },
  stack: { gap: s(14) },
  center: { textAlign: 'center' },
  stateCard: {
    borderRadius: s(22),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    padding: s(26),
    alignItems: 'center',
    gap: s(10),
  },
  heroCard: {
    borderRadius: s(24),
    borderWidth: 1,
    paddingHorizontal: s(20),
    paddingVertical: s(24),
    alignItems: 'center',
    gap: s(10),
  },
  connectedCard: {
    borderRadius: s(24),
    borderWidth: 1,
    borderColor: '#C5E0D0',
    backgroundColor: '#ECF7F1',
    paddingHorizontal: s(20),
    paddingVertical: s(26),
    alignItems: 'center',
    gap: s(10),
  },
  emeraldPill: {
    backgroundColor: '#167262',
    borderRadius: 999,
    paddingHorizontal: s(12),
    paddingVertical: s(4),
  },
  emeraldPillText: { color: color.white, fontSize: sf(11), letterSpacing: 0.8 },
  emeraldBtn: { backgroundColor: '#167262' },
  name: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(28),
    lineHeight: sf(34),
    color: color.ink,
    textAlign: 'center',
  },
  contextPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    backgroundColor: 'rgba(255,255,255,0.78)',
    borderRadius: 999,
    paddingHorizontal: s(12),
    paddingVertical: s(5),
  },
  contextLine: { fontSize: sf(13.5), color: '#146353', textAlign: 'center' },
  sosCard: {
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    padding: s(14),
    gap: s(8),
  },
  sosRow: { flexDirection: 'row', alignItems: 'center', gap: s(11) },
  sosIconWrap: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    backgroundColor: '#F3EDF8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sosIconWrapOn: { backgroundColor: '#E1F2E9' },
  sosCopyWrap: { flex: 1, minWidth: 0, gap: 1 },
  sosTitle: { fontSize: sf(14.5), color: color.ink },
  sosSub: { fontSize: sf(12.5), lineHeight: sf(17), color: color.muted },
  sosAddBtn: { minHeight: s(36), paddingHorizontal: s(14), paddingVertical: s(6) },
  trustCard: {
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    padding: s(16),
    gap: s(12),
  },
  trustRow: { flexDirection: 'row', alignItems: 'center', gap: s(10) },
  trustCopy: { flex: 1, fontSize: sf(13.5), lineHeight: sf(19), color: color.muted },
  trustDivider: { height: StyleSheet.hairlineWidth, backgroundColor: color.line },
  errorCard: {
    borderRadius: s(22),
    borderWidth: 1,
    borderColor: '#EBC8C0',
    backgroundColor: '#FFF7F5',
    padding: s(24),
    alignItems: 'center',
    gap: s(10),
  },
});
