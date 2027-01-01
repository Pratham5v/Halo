import { trackEvent } from '../analytics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { InvitePreview } from '../api';
import { expiryLabel, extractInviteCode } from '../components/InviteSheets';
import { Avatar, Button, color, Copy, Dock, Icon, Loading, Notice, Page, Quiet, Strong } from '../components/ui';
import { s, sf } from '../layout';
import { useSeasonalTheme } from '../seasonal-theme';
import { errorMessage, useAction, useSession } from '../session';

export default function InviteLink() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const { api, account, ready, refresh } = useSession();
  const seasonal = useSeasonalTheme();
  const action = useAction();
  const resolvedCode = code ? extractInviteCode(code) : '';
  const [result, setResult] = useState<{ code: string; preview?: InvitePreview; error?: string } | null>(null);

  useEffect(() => {
    let active = true;
    if (!ready || !api || !account || !resolvedCode) return;
    void api.previewInvite(resolvedCode)
      .then(preview => {
        if (active) setResult({ code: resolvedCode, preview });
      })
      .catch(err => {
        if (active) setResult({ code: resolvedCode, error: errorMessage(err) });
      });
    return () => { active = false; };
  }, [api, account, ready, resolvedCode]);

  const current = result?.code === resolvedCode ? result : null;
  const loading = !ready || Boolean(api && account && resolvedCode && !current);
  const error = ready && api && account && !resolvedCode
    ? 'No invitation code was found in this link.'
    : current?.error ?? '';
  const preview = current?.preview ?? null;

  const back = () => (router.canGoBack() ? router.back() : router.replace('/circles'));

  const join = () => {
    if (!api || !resolvedCode) return;
    void action.run(async () => {
      await api.acceptInvite(resolvedCode);
      trackEvent('invite_accepted', { source: 'invite_link' });
      await refresh();
      router.replace('/circles');
    });
  };

  const footer = loading ? undefined : !account ? (
    <Dock>
      <Button label="Sign in to Halo" icon="arrow-forward" onPress={() => router.replace('/welcome')} />
    </Dock>
  ) : error ? (
    <Dock>
      <Button label="Open Circles" variant="secondary" onPress={() => router.replace('/circles')} />
    </Dock>
  ) : preview ? (
    <Dock>
      <Notice text={action.error} />
      <Button label={`Join ${preview.circle_name}`} icon="checkmark" busy={action.busy} onPress={join} />
      <Button label="Not now" variant="link" disabled={action.busy} onPress={() => router.replace('/circles')} />
    </Dock>
  ) : undefined;

  return (
    <Page onBack={back} headerTitle="Circle invitation" contentStyle={styles.body} footer={footer}>
      {loading ? (
        <View style={styles.stateCard}>
          <Loading />
          <Quiet style={styles.center}>Checking invitation details…</Quiet>
        </View>
      ) : !account ? (
        <View style={styles.stack}>
          <View style={[styles.heroCard, { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder }]}>
            <View style={styles.brandMark}>
              <Text maxFontSizeMultiplier={1.1} style={styles.brandText}>
                halo<Text style={{ color: seasonal.accent }}>.</Text>
              </Text>
            </View>
            <Text maxFontSizeMultiplier={1.15} style={styles.circleTitle}>You’re invited to a Circle</Text>
            <Copy style={styles.center}>
              Sign in or create your Halo account to preview this Circle, then open the invite link again to join.
            </Copy>
          </View>
          <View style={styles.trustCard}>
            <Strong style={styles.trustHeading}>What Circles are for</Strong>
            <View style={styles.trustRow}>
              <View style={[styles.trustIcon, { backgroundColor: seasonal.accentSoft }]}>
                <Icon name="lock-closed-outline" size={16} tint={seasonal.accent} />
              </View>
              <Quiet style={styles.trustCopy}>Trip updates only by default — live location stays off unless someone turns it on.</Quiet>
            </View>
            <View style={styles.trustRow}>
              <View style={[styles.trustIcon, { backgroundColor: seasonal.accentSoft }]}>
                <Icon name="people-outline" size={16} tint={seasonal.accent} />
              </View>
              <Quiet style={styles.trustCopy}>Share departure, arrival, and quick check-in updates with people you trust.</Quiet>
            </View>
          </View>
        </View>
      ) : error ? (
        <View style={styles.errorCard}>
          <View style={styles.errorIcon}>
            <Icon name="warning-outline" size={24} tint={color.red} />
          </View>
          <Text maxFontSizeMultiplier={1.15} style={styles.errorTitle}>Can’t open this invite</Text>
          <Copy style={styles.center}>{error}</Copy>
          <Quiet style={styles.center}>Ask the person who invited you to send a fresh invite link or code.</Quiet>
        </View>
      ) : preview ? (
        <View style={styles.stack}>
          <View style={[styles.heroCard, { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder }]}>
            <View style={[styles.avatarRing, { borderColor: color.white }]}>
              <Avatar name={preview.inviter_name} size={62} />
            </View>
            <View style={styles.eyebrowPill}>
              <Strong style={{ fontSize: sf(11), letterSpacing: 0.7, color: seasonal.accentText }}>
                CIRCLE INVITE
              </Strong>
            </View>
            <Text maxFontSizeMultiplier={1.15} style={styles.circleTitle}>{preview.circle_name}</Text>
            <Quiet style={styles.center}>
              Invited by <Strong style={{ color: color.ink }}>{preview.inviter_name}</Strong>
            </Quiet>
            <View style={styles.metaRow}>
              <View style={styles.metaChip}>
                <Icon name="people-outline" size={14} tint={seasonal.accentText} />
                <Strong style={{ fontSize: sf(12.5), color: seasonal.accentText }}>
                  {preview.member_count} {preview.member_count === 1 ? 'member' : 'members'}
                </Strong>
              </View>
              <View style={styles.metaChip}>
                <Icon name="time-outline" size={14} tint={color.muted} />
                <Quiet style={{ fontSize: sf(12.5), color: color.muted }}>
                  {expiryLabel(preview.expires_at)}
                </Quiet>
              </View>
            </View>
          </View>

          <View style={styles.trustCard}>
            <Strong style={styles.trustHeading}>What joining shares</Strong>
            <View style={styles.trustRow}>
              <View style={[styles.trustIcon, { backgroundColor: seasonal.accentSoft }]}>
                <Icon name="lock-closed-outline" size={16} tint={seasonal.accent} />
              </View>
              <View style={styles.trustTextCol}>
                <Strong style={styles.trustTitle}>Live location stays off</Strong>
                <Quiet style={styles.trustCopy}>Joining doesn’t share your GPS. You choose when to share any trip.</Quiet>
              </View>
            </View>
            <View style={styles.trustDivider} />
            <View style={styles.trustRow}>
              <View style={[styles.trustIcon, { backgroundColor: seasonal.accentSoft }]}>
                <Icon name="route-outline" size={16} tint={seasonal.accent} />
              </View>
              <View style={styles.trustTextCol}>
                <Strong style={styles.trustTitle}>Trip & check-in updates</Strong>
                <Quiet style={styles.trustCopy}>Get departure, arrival, and overdue check-in alerts in Halo.</Quiet>
              </View>
            </View>
            <View style={styles.trustDivider} />
            <View style={styles.trustRow}>
              <View style={[styles.trustIcon, { backgroundColor: seasonal.accentSoft }]}>
                <Icon name="checkmark-circle-outline" size={16} tint="#167262" />
              </View>
              <View style={styles.trustTextCol}>
                <Strong style={styles.trustTitle}>Leave anytime</Strong>
                <Quiet style={styles.trustCopy}>You’re always in control from Circle settings.</Quiet>
              </View>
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
  stateCard: {
    borderRadius: s(22),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    padding: s(28),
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
  brandMark: {
    paddingHorizontal: s(14),
    paddingVertical: s(6),
    borderRadius: 999,
    backgroundColor: color.white,
    marginBottom: s(2),
  },
  brandText: {
    fontFamily: 'PlayfairDisplay_800ExtraBold',
    fontSize: sf(22),
    lineHeight: sf(26),
    color: color.ink,
    letterSpacing: -0.9,
  },
  avatarRing: {
    borderWidth: 3,
    borderRadius: 999,
    padding: 2,
    backgroundColor: color.white,
  },
  eyebrowPill: {
    backgroundColor: color.white,
    paddingHorizontal: s(11),
    paddingVertical: s(4),
    borderRadius: 999,
  },
  circleTitle: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(30),
    lineHeight: sf(36),
    letterSpacing: -0.8,
    color: color.ink,
    textAlign: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: s(8),
    marginTop: s(4),
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    backgroundColor: color.white,
    borderRadius: 999,
    paddingHorizontal: s(11),
    paddingVertical: s(6),
  },
  trustCard: {
    borderRadius: s(20),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    padding: s(16),
    gap: s(12),
  },
  trustHeading: {
    fontSize: sf(14),
    color: color.ink,
  },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: s(11),
  },
  trustIcon: {
    width: s(32),
    height: s(32),
    borderRadius: s(16),
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  trustTextCol: {
    flex: 1,
    gap: 2,
  },
  trustTitle: {
    fontSize: sf(14),
    lineHeight: sf(19),
    color: color.ink,
  },
  trustCopy: {
    flex: 1,
    fontSize: sf(12.5),
    lineHeight: sf(18),
    color: color.muted,
  },
  trustDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: color.line,
  },
  errorCard: {
    borderRadius: s(22),
    borderWidth: 1,
    borderColor: '#EBC8C0',
    backgroundColor: '#FFF7F5',
    paddingHorizontal: s(20),
    paddingVertical: s(24),
    alignItems: 'center',
    gap: s(10),
  },
  errorIcon: {
    width: s(48),
    height: s(48),
    borderRadius: s(24),
    backgroundColor: color.rose,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorTitle: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(24),
    lineHeight: sf(30),
    color: color.ink,
    textAlign: 'center',
  },
  center: {
    textAlign: 'center',
  },
});
