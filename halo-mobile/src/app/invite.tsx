import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { InvitePreview } from '../api';
import { expiryLabel, extractInviteCode } from '../components/InviteSheets';
import { Avatar, Button, color, Copy, Loading, Notice, Page, Quiet, Strong, Title } from '../components/ui';
import { errorMessage, useAction, useSession } from '../session';

import { s } from '../layout';
export default function InviteLink() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const { api, account, ready, refresh } = useSession();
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

  const join = () => {
    if (!api || !resolvedCode) return;
    void action.run(async () => {
      await api.acceptInvite(resolvedCode);
      await refresh();
      router.replace('/circles');
    });
  };

  return (
    <Page onBack={() => router.canGoBack() ? router.back() : router.replace('/circles')}>
      <Title compact>Circle invitation</Title>
      {loading ? <Loading /> : !account ? (
        <View style={styles.card}>
          <Copy>Sign in to Halo to preview and accept this invitation.</Copy>
          <Button label="Go to sign in" onPress={() => router.replace('/welcome')} />
        </View>
      ) : error ? (
        <View style={styles.card}>
          <Notice text={error} />
          <Button label="Open Circles" variant="secondary" onPress={() => router.replace('/circles')} />
        </View>
      ) : preview ? (
        <View style={styles.card}>
          <View style={styles.row}>
            <Avatar name={preview.inviter_name} size={48} />
            <View style={{ flex: 1, gap: 3 }}>
              <Strong style={{ fontSize: 19 }}>{preview.circle_name}</Strong>
              <Quiet>Invited by {preview.inviter_name} · {preview.member_count} {preview.member_count === 1 ? 'member' : 'members'}</Quiet>
            </View>
          </View>
          <Quiet>{expiryLabel(preview.expires_at)}</Quiet>
          <Button label={`Join ${preview.circle_name}`} icon="checkmark" busy={action.busy} onPress={join} />
          <Notice text={action.error} />
          <Button label="Not now" variant="link" disabled={action.busy} onPress={() => router.replace('/circles')} />
        </View>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: color.lilac, borderRadius: s(20), padding: s(18), gap: s(14) },
  row: { flexDirection: 'row', alignItems: 'center', gap: s(12) },
});
