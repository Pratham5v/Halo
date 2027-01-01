import { trackEvent } from '../analytics';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, color, Icon, Notice, Quiet, Strong, Title } from '../components/ui';
import { useAction, useSession } from '../session';

import { s, sf } from '../layout';
export function EmailAuthScreen() {
  const { signInEmail, registerEmail } = useSession();
  const action = useAction();
  const [creating, setCreating] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const trimmedEmail = email.trim().toLowerCase();
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);
  const rules = [
    { label: 'At least 8 characters', ok: password.length >= 8 },
    { label: 'One uppercase letter', ok: /[A-Z]/.test(password) },
    { label: 'One lowercase letter', ok: /[a-z]/.test(password) },
    { label: 'One number', ok: /\d/.test(password) },
  ];
  const passwordStrong = rules.every(r => r.ok);
  const passwordValid = creating ? passwordStrong : password.length >= 1;
  const canSubmit = emailValid && passwordValid && !action.busy;

  const submit = () => {
    if (!canSubmit) return;
    trackEvent('auth_started', { method: 'email', mode: creating ? 'signup' : 'signin' });
    void action.run(async () => {
      if (creating) {
        await registerEmail(trimmedEmail, password, firstName.trim());
      } else {
        await signInEmail(trimmedEmail, password);
      }
    });
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <View style={styles.header}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={styles.backBtn}
          >
            <Icon name="chevron-back" size={20} tint={color.ink} />
          </Pressable>
          <Text maxFontSizeMultiplier={1.1} style={styles.brand}>halo<Text maxFontSizeMultiplier={1.2} style={{ color: color.violet }}>.</Text></Text>
          <View style={{ width: 38 }} />
        </View>

        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.heading}>
            <Title compact>{creating ? 'Create your account' : 'Welcome back'}</Title>
            <Quiet style={styles.lede}>
              {creating
                ? 'Start using Halo with your email and a password.'
                : 'Sign in with your Halo email and password.'}
            </Quiet>
          </View>

          <View style={styles.segmented} accessibilityRole="tablist">
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: !creating }}
              onPress={() => { setCreating(false); action.clear(); }}
              style={[styles.segBtn, !creating && styles.segBtnActive]}
            >
              <Strong style={!creating ? { fontSize: 14, color: color.violet } : { fontSize: 14, color: color.muted }}>
                Sign in
              </Strong>
            </Pressable>
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: creating }}
              onPress={() => { setCreating(true); action.clear(); }}
              style={[styles.segBtn, creating && styles.segBtnActive]}
            >
              <Strong style={creating ? { fontSize: 14, color: color.violet } : { fontSize: 14, color: color.muted }}>
                Create account
              </Strong>
            </Pressable>
          </View>

          <View style={styles.form}>
            {creating ? (
              <View style={styles.fieldGroup}>
                <Strong>First name</Strong>
                <TextInput
                  accessibilityLabel="First name"
                  placeholder="e.g. Riya"
                  placeholderTextColor={color.muted}
                  value={firstName}
                  onChangeText={val => { setFirstName(val); action.clear(); }}
                  autoCapitalize="words"
                  autoCorrect={false}
                  style={styles.input}
                />
              </View>
            ) : null}

            <View style={styles.fieldGroup}>
              <Strong>Email</Strong>
              <TextInput
                accessibilityLabel="Email"
                placeholder="you@example.com"
                placeholderTextColor={color.muted}
                value={email}
                onChangeText={val => { setEmail(val); action.clear(); }}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                autoComplete="email"
                style={styles.input}
              />
            </View>

            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Strong>Password</Strong>
                <Pressable onPress={() => setShowPassword(v => !v)} accessibilityRole="button">
                  <Strong style={{ fontSize: 13, color: color.violet }}>
                    {showPassword ? 'Hide' : 'Show'}
                  </Strong>
                </Pressable>
              </View>
              <TextInput
                accessibilityLabel="Password"
                placeholder={creating ? 'Strong password (8+ chars)' : 'Enter your password'}
                placeholderTextColor={color.muted}
                value={password}
                onChangeText={val => { setPassword(val); action.clear(); }}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete={creating ? 'new-password' : 'current-password'}
                style={styles.input}
                onSubmitEditing={submit}
              />
              {creating ? (
                <View style={styles.rulesWrap}>
                  {rules.map(rule => (
                    <View key={rule.label} style={styles.ruleRow}>
                      <Icon
                        name={rule.ok ? 'checkmark-circle' : 'radio-button-off'}
                        size={14}
                        tint={rule.ok ? '#16745D' : color.muted}
                      />
                      <Quiet style={rule.ok ? { fontSize: 12, color: '#16745D' } : { fontSize: 12 }}>
                        {rule.label}
                      </Quiet>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>

            <Notice text={action.error} />

            <Button
              label={creating ? 'Create account' : 'Sign in'}
              icon="arrow-forward"
              busy={action.busy}
              disabled={!canSubmit}
              onPress={submit}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(20),
    paddingVertical: s(10),
  },
  backBtn: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: {
    fontFamily: 'PlayfairDisplay_800ExtraBold',
    fontSize: sf(22),
    color: color.ink,
  },
  body: {
    paddingHorizontal: s(22),
    paddingTop: s(18),
    paddingBottom: s(32),
    gap: s(20),
  },
  heading: { gap: s(5) },
  lede: { fontSize: sf(14.5), lineHeight: sf(20) },
  segmented: {
    flexDirection: 'row',
    backgroundColor: '#F2EBF6',
    borderRadius: s(14),
    padding: s(4),
    gap: s(4),
  },
  segBtn: {
    flex: 1,
    minHeight: s(42),
    borderRadius: s(11),
    alignItems: 'center',
    justifyContent: 'center',
  },
  segBtnActive: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E1D5EF',
  },
  form: { gap: s(14) },
  fieldGroup: { gap: s(6) },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  input: {
    minHeight: s(50),
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(14),
    paddingHorizontal: s(14),
    backgroundColor: '#FFFCFA',
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(15.5),
    color: color.ink,
  },
  rulesWrap: { gap: s(5), paddingTop: s(4), paddingLeft: 2 },
  ruleRow: { flexDirection: 'row', alignItems: 'center', gap: s(6) },
});
