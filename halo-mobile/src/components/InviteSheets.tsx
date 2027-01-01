import { trackEvent } from '../analytics';
import { requireOptionalNativeModule } from 'expo';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import type { Circle, InvitePreview } from '../api';
import { useAction, useSession } from '../session';
import { QRCode } from './QRCode';
import { Avatar, Button, color, Copy, Field, Icon, Notice, Quiet, Strong, Title } from './ui';

import { s, sf } from '../layout';
export function formatInviteCode(code?: string | null) {
  if (!code) return '';
  const clean = code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

export function extractInviteCode(input: string) {
  const trimmed = input.trim();
  const match = trimmed.match(/[?&]code=([^&\s]+)/i);
  if (match) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }
  return trimmed;
}

export function buildInviteLink(codeOrToken: string) {
  return Linking.createURL('invite', { queryParams: { code: codeOrToken } });
}

export function expiryLabel(expiresAt: string) {
  const hours = Math.max(1, Math.round((Date.parse(expiresAt) - Date.now()) / 3_600_000));
  if (hours >= 24) {
    const days = Math.round(hours / 24);
    return `Expires in ${days} ${days === 1 ? 'day' : 'days'}`;
  }
  return `Expires in ${hours}h`;
}

export type ActiveInviteShare = {
  token?: string;
  shortCode: string;
  email?: string;
  expiresAt: string;
};

export function InviteSheet({
  circle,
  initialShare,
  onCreated,
  onClose,
}: {
  circle: Circle;
  initialShare?: ActiveInviteShare | null;
  onCreated: () => Promise<void>;
  onClose: () => void;
}) {
  const { api } = useSession();
  const action = useAction();
  const shareAction = useAction();
  const [email, setEmail] = useState('');
  const [creating, setCreating] = useState<'link' | 'email' | null>(null);
  const [share, setShare] = useState<ActiveInviteShare | null>(initialShare ?? null);
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const linkValue = share ? buildInviteLink(share.token ?? share.shortCode) : '';
  const displayCode = share ? formatInviteCode(share.shortCode) : '';

  const create = (targetEmail?: string) => {
    if (!api) return;
    setCreating(targetEmail ? 'email' : 'link');
    void action.run(async () => {
      try {
        const created = await api.invite(circle.id, targetEmail);
        setShare({
          token: created.token,
          shortCode: created.short_code,
          email: created.email || undefined,
          expiresAt: created.expires_at,
        });
        setEmail('');
        setCopied(false);
        await onCreated();
      } finally {
        setCreating(null);
      }
    });
  };

  const copyCode = () => {
    if (!displayCode) return;
    void shareAction.run(async () => {
      if (Platform.OS === 'web') {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(displayCode);
          setCopiedCode(true);
          return;
        }
        throw new Error('Clipboard is unavailable in this browser.');
      }
      if (!requireOptionalNativeModule('ExpoClipboard')) {
        throw new Error('Rebuild the Android app to enable direct clipboard copy.');
      }
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Clipboard: typeof import('expo-clipboard') = require('expo-clipboard');
      await Clipboard.setStringAsync(displayCode);
      setCopiedCode(true);
    });
  };

  const copyLink = () => {
    if (!linkValue) return;
    void shareAction.run(async () => {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(linkValue);
        trackEvent('invite_shared', { channel: 'copy' });
        setCopied(true);
        return;
      }
      await Share.share({
        message: `Join my ${circle.name} circle on Halo: ${linkValue}\n\nOr enter code ${displayCode} in Circles → Join with an invitation.`,
      });
      trackEvent('invite_shared', { channel: 'share_sheet' });
    });
  };

  return (
    <Modal transparent animationType="fade" onRequestClose={() => !action.busy && onClose()}>
      <KeyboardAvoidingView behavior="padding" enabled={Platform.OS === 'ios' || !share} style={styles.backdrop}>
        <Pressable style={styles.scrim} accessibilityLabel="Close" disabled={action.busy} onPress={onClose} />
        <View style={styles.sheet}>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Title compact>Invite to {circle.name}</Title>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.closeBtn}>
                <Icon name="close-circle-outline" size={24} tint={color.muted} />
              </Pressable>
            </View>

            {share ? (
              <View style={styles.shareCard}>
                <View style={styles.qrWrap}>
                  <QRCode value={linkValue} size={176} />
                </View>
                <View style={styles.codeBox}>
                  <Quiet style={styles.codeCaption}>Invitation code · {expiryLabel(share.expiresAt)}</Quiet>
                  <View style={styles.codeRow}>
                    <Text maxFontSizeMultiplier={1.1} selectable style={styles.codeText}>{displayCode}</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={copiedCode ? 'Invitation code copied' : 'Copy invitation code'}
                      onPress={copyCode}
                      style={({ pressed }) => [styles.copyIconBtn, pressed && { opacity: 0.65 }]}
                    >
                      <Icon name={copiedCode ? 'checkmark' : 'copy-outline'} size={18} tint={color.violet} />
                    </Pressable>
                  </View>
                  {share.email ? <Quiet>Sent for {share.email} — also appears in their Halo app</Quiet>
                    : <Quiet>Anyone with this QR code or link can join once</Quiet>}
                </View>
                <View style={styles.shareActions}>
                  <Button
                    label={copied ? 'Link copied' : Platform.OS === 'web' ? 'Copy invite link' : 'Share invite'}
                    icon={copied ? 'checkmark' : 'arrow-forward'}
                    busy={shareAction.busy}
                    onPress={copyLink}
                  />
                  <Button
                    label={Platform.OS === 'web' ? 'Invite someone else' : 'New invite'}
                    variant="secondary"
                    onPress={() => { setShare(null); setCopied(false); setCopiedCode(false); }}
                  />
                </View>
                <Notice text={shareAction.error} />
                <Button variant="link" label="Done" disabled={action.busy} onPress={onClose} />
              </View>
            ) : (
              <View style={styles.form}>
                <Copy>Share a QR code or link with someone you trust.</Copy>
                <Button
                  label="Create QR & invite link"
                  icon="person-add-outline"
                  busy={action.busy && creating === 'link'}
                  disabled={action.busy}
                  onPress={() => create()}
                />

                <View style={styles.dividerRow}>
                  <View style={styles.dividerLine} />
                  <Quiet style={styles.dividerText}>or invite by email</Quiet>
                  <View style={styles.dividerLine} />
                </View>

                <Field
                  label="Email address"
                  placeholder="friend@example.com"
                  autoCapitalize="none"
                  keyboardType="email-address"
                  autoCorrect={false}
                  returnKeyType="send"
                  value={email}
                  onChangeText={setEmail}
                  onSubmitEditing={() => {
                    if (email.trim() && !action.busy) create(email.trim());
                  }}
                />
                <Quiet>They’ll also see the invitation right inside Halo.</Quiet>
                <Button
                  label="Send email invite"
                  variant="secondary"
                  icon="mail-outline"
                  busy={action.busy && creating === 'email'}
                  disabled={!email.trim() || action.busy}
                  onPress={() => create(email.trim())}
                />
                <Notice text={action.error} />
                <Button variant="link" label="Cancel" disabled={action.busy} onPress={onClose} />
              </View>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function JoinSheet({
  onJoined,
  onClose,
}: {
  onJoined: (circle: Circle) => Promise<void>;
  onClose: () => void;
}) {
  const { api } = useSession();
  const action = useAction();
  const [input, setInput] = useState('');
  const [preview, setPreview] = useState<InvitePreview | null>(null);

  const checkCode = () => {
    Keyboard.dismiss();
    const code = extractInviteCode(input);
    if (!api || !code) return;
    void action.run(async () => {
      const result = await api.previewInvite(code);
      setPreview(result);
    });
  };

  const accept = () => {
    Keyboard.dismiss();
    const code = extractInviteCode(input);
    if (!api || !code) return;
    void action.run(async () => {
      const circle = await api.acceptInvite(code);
      trackEvent('invite_accepted', { source: 'invite_sheet' });
      await onJoined(circle);
    });
  };

  return (
    <Modal transparent animationType="fade" onRequestClose={() => !action.busy && onClose()}>
      <KeyboardAvoidingView behavior="padding" enabled={Platform.OS === 'ios' || !preview} style={styles.backdrop}>
        <Pressable style={styles.scrim} accessibilityLabel="Close" disabled={action.busy} onPress={onClose} />
        <View style={styles.sheet}>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Title compact>{preview ? 'Join circle?' : 'Join a circle'}</Title>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.closeBtn}>
                <Icon name="close-circle-outline" size={24} tint={color.muted} />
              </Pressable>
            </View>

            {preview ? (
              <View style={styles.previewCard}>
                <View style={styles.previewRow}>
                  <Avatar name={preview.inviter_name} size={46} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Strong style={{ fontSize: 18 }}>{preview.circle_name}</Strong>
                    <Quiet>Invited by {preview.inviter_name} · {preview.member_count} {preview.member_count === 1 ? 'member' : 'members'}</Quiet>
                  </View>
                </View>
                <Quiet>{expiryLabel(preview.expires_at)}</Quiet>
                <Button label={`Join ${preview.circle_name}`} icon="checkmark" busy={action.busy} onPress={accept} />
                <Button label="Use a different code" variant="link" disabled={action.busy} onPress={() => { setPreview(null); action.clear(); }} />
                <Notice text={action.error} />
              </View>
            ) : (
              <View style={styles.form}>
                <Copy>Enter an 8-character code (like ABCD-1234) or paste an invite link.</Copy>
                <Field
                  label="Invitation code or link"
                  placeholder="ABCD-1234"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  returnKeyType="go"
                  value={input}
                  onChangeText={setInput}
                  onSubmitEditing={() => {
                    if (input.trim() && !action.busy) checkCode();
                  }}
                />
                <Button label="Check invitation" icon="arrow-forward" busy={action.busy} disabled={!input.trim()} onPress={checkCode} />
                <Notice text={action.error} />
              </View>
            )}

            <Button variant="link" label="Cancel" disabled={action.busy} onPress={onClose} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#1C153A66' },
  scrim: { flex: 1 },
  sheet: {
    maxHeight: '88%',
    backgroundColor: '#FFFCFA',
    borderTopLeftRadius: s(28),
    borderTopRightRadius: s(28),
    borderTopWidth: 1,
    borderColor: color.line,
  },
  sheetBody: { padding: s(22), paddingBottom: s(34), gap: s(14) },
  sheetHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: s(12) },
  closeBtn: { minWidth: s(44), minHeight: s(44), alignItems: 'center', justifyContent: 'center', marginTop: s(-4), marginRight: s(-8) },
  form: { gap: s(12) },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: s(10), marginVertical: s(4) },
  dividerLine: { flex: 1, height: 1, backgroundColor: color.line },
  dividerText: { fontSize: sf(12) },
  shareCard: { gap: s(14) },
  qrWrap: { alignItems: 'center', paddingVertical: s(4) },
  codeBox: { backgroundColor: color.lilac, borderRadius: s(14), padding: s(14), alignItems: 'center', gap: s(4) },
  codeCaption: { fontSize: sf(12), color: color.lilacText },
  codeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(10) },
  codeText: { fontFamily: 'DMSans_700Bold', fontSize: sf(22), letterSpacing: 2.2, color: color.ink },
  copyIconBtn: {
    width: s(36),
    height: s(36),
    borderRadius: s(12),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.white,
    borderWidth: 1,
    borderColor: '#D6C6EC',
  },
  shareActions: { gap: s(8) },
  previewCard: { backgroundColor: color.lilac, borderRadius: s(18), padding: s(16), gap: s(12) },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: s(12) },
});
