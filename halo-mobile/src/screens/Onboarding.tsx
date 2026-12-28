import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { Circle, InvitePreview } from '../api';
import { expiryLabel, extractInviteCode } from '../components/InviteSheets';
import { Avatar, Button, color, Copy, Field, Icon, Notice, Quiet, Strong, Title, type IconName } from '../components/ui';
import { useAction, useSession } from '../session';
import { USER_COUNTRY_OPTIONS, saveUserCountry, type UserCountryCode } from '../user-country';

const templates = [
  [{ name: 'Family', detail: 'Keep family in the loop', icon: 'people-outline' }, { name: 'Flatmates', detail: 'For housemates & roommates', icon: 'home-outline' }],
  [{ name: 'Friends', detail: 'For plans with friends', icon: 'message-outline' }, { name: 'Your own', detail: 'Give your circle a name', icon: 'add' }],
] as const satisfies readonly (readonly { name: string; detail: string; icon: IconName }[])[];

export default function Onboarding() {
  const { api, data, refresh, completeOnboarding } = useSession();
  const action = useAction();
  const [step, setStep] = useState<'circle' | 'profile'>('circle');
  const [mode, setMode] = useState<'join' | 'create' | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [circleName, setCircleName] = useState('');
  const [circle, setCircle] = useState<Circle | null>(null);
  const [firstName, setFirstName] = useState(() => data?.me.first_name ?? '');
  const [country, setCountry] = useState<UserCountryCode>('IN');
  const [nameFocused, setNameFocused] = useState(false);
  const [sharePhone, setSharePhone] = useState(false);

  const checkInvite = () => {
    const code = extractInviteCode(codeInput);
    if (!api || !code) return;
    void action.run(async () => {
      const result = await api.previewInvite(code);
      setPreview(result);
    });
  };

  const acceptInvite = () => {
    const code = extractInviteCode(codeInput);
    if (!api || !code) return;
    void action.run(async () => {
      const joined = await api.acceptInvite(code);
      setCircle(joined);
      await refresh();
      setStep('profile');
    });
  };

  const createCircle = (name: string) => {
    const trimmed = name.trim();
    if (!api || !trimmed) return;
    void action.run(async () => {
      const created = await api.createCircle(trimmed);
      setCircle(created);
      await refresh();
      setStep('profile');
    });
  };

  const finishProfile = () => {
    if (!api) return;
    void action.run(async () => {
      const trimmed = firstName.trim();
      if (trimmed) {
        await api.updateMe({ first_name: trimmed });
      }
      if (circle && sharePhone && data?.me.phone_number) {
        await api.sharePhone(circle.id, true);
      }
      if (data?.me.id !== undefined) {
        await saveUserCountry(data.me.id, country).catch(() => undefined);
      }
      await refresh();
      await completeOnboarding();
    });
  };

  const skipAll = () => {
    void action.run(async () => {
      await completeOnboarding();
    });
  };

  return (
    <SafeAreaView style={styles.page}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.header}>
            <Text maxFontSizeMultiplier={1.1} accessibilityLabel="Halo" style={styles.wordmark}>halo<Text maxFontSizeMultiplier={1.2} style={{ color: color.violet }}>.</Text></Text>
            <View style={styles.stepPill}>
              <Strong style={styles.stepText}>{step === 'circle' ? 'Step 1 of 2' : 'Step 2 of 2'}</Strong>
            </View>
          </View>

          {step === 'circle' ? (
            <>
              <View style={styles.intro}>
                <Title compact>Start with a Circle.</Title>
                <Copy>Choose who gets your trip updates and safety check-ins.</Copy>
              </View>

              <View style={styles.choiceCard}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: mode === 'join' }}
                  onPress={() => { setMode(mode === 'join' ? null : 'join'); action.clear(); }}
                  style={({ pressed }) => [styles.choiceHeader, pressed && styles.pressed]}
                >
                  <View style={styles.glyph}><Icon name="person-add-outline" size={20} tint={color.violet} /></View>
                  <View style={styles.choiceCopy}>
                    <Strong style={styles.choiceTitle}>Join a Circle of Care</Strong>
                    <Quiet>Enter an invitation code or paste a link</Quiet>
                  </View>
                  <Icon name={mode === 'join' ? 'chevron-down' : 'chevron-forward'} size={18} tint={color.muted} />
                </Pressable>

                {mode === 'join' ? (
                  <View style={styles.choiceBody}>
                    {preview ? (
                      <View style={styles.previewCard}>
                        <View style={styles.previewRow}>
                          <Avatar name={preview.inviter_name} size={46} />
                          <View style={{ flex: 1, gap: 2 }}>
                            <Strong style={{ fontSize: 17 }}>{preview.circle_name}</Strong>
                            <Quiet>Invited by {preview.inviter_name} · {preview.member_count} {preview.member_count === 1 ? 'member' : 'members'}</Quiet>
                          </View>
                        </View>
                        <Quiet>{expiryLabel(preview.expires_at)}</Quiet>
                        <Button label={`Join ${preview.circle_name}`} icon="checkmark" busy={action.busy} onPress={acceptInvite} />
                        <Button label="Use a different code" variant="link" disabled={action.busy} onPress={() => { setPreview(null); action.clear(); }} />
                      </View>
                    ) : (
                      <>
                        <Field
                          label="Invitation code or link"
                          placeholder="ABCD-1234"
                          autoCapitalize="characters"
                          autoCorrect={false}
                          value={codeInput}
                          onChangeText={value => { setCodeInput(value); action.clear(); }}
                        />
                        <Button label="Check invitation" icon="arrow-forward" busy={action.busy} disabled={!codeInput.trim()} onPress={checkInvite} />
                      </>
                    )}
                  </View>
                ) : null}
              </View>

              <View style={styles.choiceCard}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: mode === 'create' }}
                  onPress={() => { setMode(mode === 'create' ? null : 'create'); action.clear(); }}
                  style={({ pressed }) => [styles.choiceHeader, pressed && styles.pressed]}
                >
                  <View style={styles.glyph}><Icon name="people-outline" size={20} tint={color.violet} /></View>
                  <View style={styles.choiceCopy}>
                    <Strong style={styles.choiceTitle}>Create your first Circle</Strong>
                    <Quiet>Start your own and invite people anytime</Quiet>
                  </View>
                  <Icon name={mode === 'create' ? 'chevron-down' : 'chevron-forward'} size={18} tint={color.muted} />
                </Pressable>

                {mode === 'create' ? (
                  <View style={styles.choiceBody}>
                    {templates.map(row => (
                      <View key={row[0].name} style={styles.tileRow}>
                        {row.map(tile => (
                          <Pressable
                            key={tile.name}
                            accessibilityRole="button"
                            accessibilityLabel={`Create circle: ${tile.name}`}
                            disabled={action.busy}
                            onPress={() => {
                              action.clear();
                              if (tile.icon === 'add') {
                                setCustomOpen(true);
                              } else {
                                setCustomOpen(false);
                                createCircle(tile.name);
                              }
                            }}
                            style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
                          >
                            <View style={[styles.tileIcon, tile.icon === 'add' && styles.customIcon]}>
                              <Icon name={tile.icon} size={17} tint={tile.icon === 'add' ? color.white : color.violet} />
                            </View>
                            <Strong style={styles.tileName}>{tile.name}</Strong>
                            <Quiet style={styles.tileDetail}>{tile.detail}</Quiet>
                          </Pressable>
                        ))}
                      </View>
                    ))}
                    {customOpen ? (
                      <View style={styles.customBox}>
                        <Field
                          label="Circle name"
                          placeholder="e.g. Evening Walk"
                          autoCapitalize="sentences"
                          value={circleName}
                          onChangeText={setCircleName}
                        />
                        <Button label="Create circle" icon="arrow-forward" busy={action.busy} disabled={!circleName.trim()} onPress={() => createCircle(circleName)} />
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>

              <Notice text={action.error} />
              <Button label="Skip for now" variant="link" disabled={action.busy} onPress={() => setStep('profile')} />
            </>
          ) : (
            <View style={styles.profileStep}>
              <View style={styles.intro}>
                <Title compact>{circle ? `How ${circle.name} sees you.` : 'How your Circle sees you.'}</Title>
                <Copy style={styles.subtitle}>Pick a name for your check-ins.</Copy>
              </View>

              <View style={[styles.nameBox, nameFocused && styles.nameBoxFocused]}>
                <Text maxFontSizeMultiplier={1.12} style={[styles.nameLabel, nameFocused && styles.nameLabelFocused]}>First name</Text>
                <TextInput
                  accessibilityLabel="First name"
                  autoCapitalize="words"
                  maxLength={40}
                  returnKeyType="done"
                  underlineColorAndroid="transparent"
                  style={styles.nameInput}
                  value={firstName}
                  onFocus={() => setNameFocused(true)}
                  onBlur={() => setNameFocused(false)}
                  onChangeText={value => { setFirstName(value); action.clear(); }}
                />
              </View>

              <View style={styles.livePreviewSection}>
                <Quiet style={styles.livePreviewLabel}>How they’ll see you</Quiet>
                <View style={styles.livePreviewCard}>
                  <View style={styles.previewInitial}>
                    <Strong style={styles.previewInitialText}>
                      {(firstName.trim()[0] || 'Y').toUpperCase()}
                    </Strong>
                  </View>
                  <View style={styles.previewCenter}>
                    <Text maxFontSizeMultiplier={1.1} style={styles.previewTitle} numberOfLines={1}>
                      {firstName.trim() ? `${firstName.trim()} is` : 'You are'} 12 min away
                    </Text>
                    <View style={styles.previewMeta}>
                      <View style={styles.liveDot} />
                      <Text maxFontSizeMultiplier={1.2} style={styles.previewCircle} numberOfLines={1}>
                        {circle ? circle.name : 'Your Circle'} · Live
                      </Text>
                    </View>
                  </View>
                  <View style={styles.previewEta}>
                    <Quiet style={styles.etaTag}>ETA</Quiet>
                    <Strong style={styles.etaClock}>7:40 pm</Strong>
                  </View>
                </View>
              </View>

              <View style={{ gap: 8 }}>
                <Quiet style={styles.livePreviewLabel}>Your home region</Quiet>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {USER_COUNTRY_OPTIONS.map(opt => {
                    const active = country === opt.code;
                    return (
                      <Pressable
                        key={opt.code}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        onPress={() => setCountry(opt.code)}
                        style={{
                          flex: 1,
                          paddingVertical: 10,
                          paddingHorizontal: 8,
                          borderRadius: 13,
                          borderWidth: 1,
                          borderColor: active ? color.violet : color.line,
                          backgroundColor: active ? '#EEE6FA' : '#FFFCFA',
                          alignItems: 'center',
                          gap: 2,
                        }}
                      >
                        <Strong style={{ fontSize: 13.5, color: active ? color.violet : color.ink }}>
                          {opt.name}
                        </Strong>
                        <Quiet style={{ fontSize: 11 }}>{opt.emergency}</Quiet>
                      </Pressable>
                    );
                  })}
                </View>
                <Quiet style={{ fontSize: 11.5 }}>
                  Sets your local emergency numbers and metro companion automatically.
                </Quiet>
              </View>

              {circle && data?.me.phone_number ? (
                <Pressable
                  accessibilityRole="switch"
                  accessibilityLabel={`Share my phone number with ${circle.name}`}
                  accessibilityState={{ checked: sharePhone }}
                  onPress={() => setSharePhone(value => !value)}
                  style={({ pressed }) => [styles.toggleCard, pressed && styles.pressed]}
                >
                  <View style={styles.toggleCopy}>
                    <Strong style={styles.toggleTitle}>Share my phone number with {circle.name}</Strong>
                    <Quiet style={styles.toggleDetail}>Lets them call you if a check-in is missed.</Quiet>
                  </View>
                  <View style={[styles.switchTrack, sharePhone && styles.switchTrackOn]}>
                    <View style={styles.switchThumb} />
                  </View>
                </Pressable>
              ) : null}

              <Notice text={action.error} />
              <View style={styles.footerActions}>
                <Button
                  label="Continue"
                  icon="arrow-forward"
                  busy={action.busy}
                  disabled={!firstName.trim()}
                  onPress={finishProfile}
                />
                <Button label="Skip for now" variant="link" disabled={action.busy} onPress={skipAll} />
              </View>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  flex: { flex: 1 },
  body: { paddingHorizontal: 22, paddingTop: 14, paddingBottom: 32, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
  wordmark: { fontFamily: 'PlayfairDisplay_800ExtraBold', fontSize: 38, lineHeight: 46, color: color.ink, letterSpacing: -2 },
  stepPill: { backgroundColor: color.lilac, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 },
  stepText: { fontSize: 12, color: color.lilacText },
  intro: { gap: 8, marginBottom: 4 },
  subtitle: { color: color.muted, lineHeight: 22 },
  profileStep: { gap: 18 },
  nameBox: {
    backgroundColor: color.white,
    borderWidth: 1.5,
    borderColor: '#D8CCE3',
    borderRadius: 15,
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 1,
  },
  nameBoxFocused: {
    borderColor: color.violet,
    boxShadow: '0 0 0 4px rgba(71, 32, 234, 0.12)',
  },
  nameLabel: { fontFamily: 'DMSans_700Bold', fontSize: 12, lineHeight: 16, color: color.muted },
  nameLabelFocused: { color: color.violet },
  nameInput: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 18,
    lineHeight: 24,
    color: color.ink,
    paddingVertical: 1,
    paddingHorizontal: 0,
    minHeight: 26,
  },
  livePreviewSection: { gap: 8 },
  livePreviewLabel: { fontSize: 13, lineHeight: 18, paddingLeft: 2 },
  livePreviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: color.white,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#EDE6F2',
    paddingHorizontal: 15,
    paddingVertical: 14,
    boxShadow: '0 6px 20px rgba(48, 19, 51, 0.06)',
  },
  previewInitial: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#D7E9DE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewInitialText: { fontSize: 17, lineHeight: 22, color: '#1F4E3D' },
  previewCenter: { flex: 1, minWidth: 0, gap: 4 },
  previewTitle: { fontFamily: 'DMSans_700Bold', fontSize: 15, lineHeight: 20, color: color.ink },
  previewMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#168475' },
  previewCircle: { fontFamily: 'DMSans_400Regular', fontSize: 13, lineHeight: 18, color: color.muted, flexShrink: 1 },
  previewEta: { alignItems: 'flex-end', gap: 2 },
  etaTag: { fontSize: 11, lineHeight: 14, letterSpacing: 0.5 },
  etaClock: { fontSize: 16, lineHeight: 21, color: color.ink },
  choiceCard: {
    backgroundColor: '#FFFEFE',
    borderWidth: 1,
    borderColor: '#EBE3F2',
    borderRadius: 20,
    overflow: 'hidden',
  },
  choiceHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 15, minHeight: 72 },
  glyph: { width: 42, height: 42, borderRadius: 21, backgroundColor: color.lilac, alignItems: 'center', justifyContent: 'center' },
  choiceCopy: { flex: 1, minWidth: 0, gap: 2 },
  choiceTitle: { fontSize: 16, lineHeight: 21 },
  choiceBody: { paddingHorizontal: 15, paddingBottom: 15, paddingTop: 4, gap: 12, borderTopWidth: 1, borderColor: color.line },
  previewCard: { backgroundColor: color.lilac, borderRadius: 16, padding: 14, gap: 10 },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tileRow: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, minWidth: 0, borderWidth: 1, borderStyle: 'dashed', borderColor: '#DCCFED', borderRadius: 16, padding: 11, minHeight: 98 },
  tileIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#EEE8FE', alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  customIcon: { backgroundColor: color.violet },
  tileName: { fontSize: 14, lineHeight: 19 },
  tileDetail: { fontSize: 12, lineHeight: 16 },
  customBox: { gap: 10, paddingTop: 4 },
  toggleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
  },
  toggleCopy: { flex: 1, gap: 5 },
  toggleTitle: { fontSize: 15, lineHeight: 20 },
  toggleDetail: { fontSize: 13, lineHeight: 19 },
  switchTrack: { width: 52, height: 32, borderRadius: 16, backgroundColor: '#DDD3EC', padding: 3, justifyContent: 'center' },
  switchTrackOn: { backgroundColor: color.violet, alignItems: 'flex-end' },
  switchThumb: { width: 26, height: 26, borderRadius: 13, backgroundColor: color.white },
  footerActions: { gap: 8, marginTop: 4 },
  pressed: { opacity: 0.7 },
});
