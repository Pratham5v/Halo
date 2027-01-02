import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { betaAuthEnabled, demoAccounts } from '../api';
import { cognitoAvailable } from '../cognito';
import { Avatar, Button, Icon, Notice, color } from '../components/ui';
import { demoCode, demoPhone } from '../demo-sign-in';
import { useAction, useSession, type Mode } from '../session';

import { s, sf } from '../layout';
const ink = '#202138';
const muted = '#545368';

export function Welcome() {
  const [mode, setMode] = useState<Mode>('personal');
  const work = mode === 'work';
  const phoneSignIn = () => router.push({ pathname: '/sign-in', params: { mode } });
  const { signInCognito } = useSession();
  const action = useAction();
  const hasDemo = demoAccounts.some(account => account.name === 'Maya');
  const { width, height } = useWindowDimensions();
  const narrow = width < 360;
  const compact = height < 700;

  return (
    <SafeAreaView style={styles.page}>
      <ScrollView contentContainerStyle={styles.welcome} bounces={false} showsVerticalScrollIndicator={false}>
        <View style={styles.gutter}><Wordmark /></View>
        <View style={[styles.hero, compact && styles.heroCompact]}>
          <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={styles.mapBackground}>
            <WelcomeMap />
            <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" aria-hidden>
              <Defs>
                <LinearGradient id="welcome-viewport-fade" x1="0%" y1="0%" x2="0%" y2="100%">
                  <Stop offset="0%" stopColor={color.paper} stopOpacity={1} />
                  <Stop offset="28%" stopColor={color.paper} stopOpacity={0} />
                  <Stop offset="80%" stopColor={color.paper} stopOpacity={0} />
                  <Stop offset="100%" stopColor={color.paper} stopOpacity={1} />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill="url(#welcome-viewport-fade)" />
            </Svg>
          </View>
          <View style={[styles.gutter, styles.welcomeHeading]}>
            <Text maxFontSizeMultiplier={1.1} accessibilityRole="header" style={[styles.display, narrow && styles.displayNarrow]}>
              {work ? 'One team.\nEvery journey.' : 'Share the trip.\nGet home safe.'}
            </Text>
            <Text maxFontSizeMultiplier={1.1} style={styles.welcomeSubtitle}>{work ? 'Follow your team’s safe arrivals.' : 'No more "reached?" texts.'}</Text>
          </View>
          <View style={styles.mapSpace} />
          <View style={[styles.gutter, styles.welcomeCardWrap]}>
            <View style={styles.welcomeCard} >
              <Avatar name="Riya" size={48} />
              <View style={styles.welcomeCardCopy}>
                <Text maxFontSizeMultiplier={1.1} style={styles.cardTitle}>Riya is on her way</Text>
                <Text maxFontSizeMultiplier={1.1} style={styles.cardDetail}>{work ? 'Evening shift' : 'Flatmates · Live'}</Text>
              </View>
              <Text maxFontSizeMultiplier={1.12} style={styles.cardTime}>7:40 PM</Text>
            </View>
          </View>
        </View>
        <View style={styles.welcomeAction}>
          <View style={styles.modes} accessibilityRole="radiogroup" accessibilityLabel="How will you use Halo?">
            {(['personal','work'] as const).map(item => <Pressable key={item} accessibilityRole="radio"
              accessibilityState={{checked: item === mode}} disabled={action.busy}
              onPress={() => { setMode(item); action.clear(); }} style={[styles.mode, mode === item && styles.selected]}>
              <Icon name={item === 'work' ? 'briefcase-outline' : 'people-outline'} size={18} tint={mode === item ? color.violet : muted}/>
              <Text maxFontSizeMultiplier={1.1} style={[styles.cardTitle,{color: mode === item ? color.violet : muted}]}>{item === 'work' ? 'Work' : 'Personal'}</Text>
            </Pressable>)}
          </View>
          <Notice text={action.error} />
          {cognitoAvailable ? <>
            <Button label="Continue with email" icon="arrow-forward" busy={action.busy} onPress={() => void action.run(() => signInCognito(mode))} />
            {hasDemo ? <Button label="Use demo account" variant="link" disabled={action.busy} onPress={phoneSignIn} /> : null}
          </> : betaAuthEnabled ? (
            <Button label="Continue with email" icon="arrow-forward" onPress={() => router.push('/email-auth')} />
          ) : hasDemo ? (
            <Button label="Continue with phone" icon="arrow-forward" onPress={phoneSignIn} />
          ) : <Text maxFontSizeMultiplier={1.2} style={styles.intro}>Email sign-in is available in the configured Android app.</Text>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function useSignInMode(): Mode {
  return useLocalSearchParams<{mode?:string}>().mode === 'work' ? 'work' : 'personal';
}

export function PhoneSignIn() {
  const mode = useSignInMode();
  const [phone, setPhone] = useState('');
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastTap = useRef(0);

  function handleDoubleTap() {
    const now = Date.now();
    if (now - lastTap.current < 320) {
      setPhone(current => current || demoPhone);
      setError(null);
      lastTap.current = 0;
    } else {
      lastTap.current = now;
    }
  }

  function sendCode() {
    if (phone.length !== 10) {
      setError('Enter a 10-digit mobile number.');
      return;
    }
    Keyboard.dismiss();
    router.push({ pathname: '/verify-code', params: { mode, phone } });
  }

  return (
    <SignInScreen title="Phone number" subtitle={mode === 'work' ? 'Work demo · Sign in as Prathmesh.' : 'Enter your mobile number to get started.'}>
      <Text maxFontSizeMultiplier={1.12} style={styles.label}>Mobile number</Text>
      <View style={[styles.field, focused && styles.focusedField]}>
        <Text maxFontSizeMultiplier={1.12} style={styles.country}>+91</Text>
        <TextInput accessibilityLabel="Mobile number" accessibilityHint="Country code plus 91"
          style={styles.phoneInput} value={phone} placeholder="Enter 10-digit number" placeholderTextColor={muted}
          keyboardType="phone-pad" autoComplete="tel-national" maxLength={10} returnKeyType="go" underlineColorAndroid="transparent"
          onPressIn={handleDoubleTap}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChangeText={value => { setPhone(value.replace(/\D/g, '')); setError(null); }}
          onSubmitEditing={sendCode} />
      </View>
      <Notice text={error} />
      <View style={styles.formAction}>
        <Button label="Send code" icon="arrow-forward" onPress={sendCode} disabled={phone.length !== 10} />
      </View>
    </SignInScreen>
  );
}

export function VerifyCode() {
  const mode = useSignInMode();
  const params = useLocalSearchParams<{ phone?: string }>();
  const phone = params.phone?.replace(/\D/g, '') || demoPhone;
  const [code, setCode] = useState('');
  const [focused, setFocused] = useState(false);
  const { signInDemo } = useSession();
  const action = useAction();
  const lastTap = useRef(0);

  function handleDoubleTap() {
    const now = Date.now();
    if (now - lastTap.current < 320) {
      setCode(current => current || demoCode);
      action.clear();
      lastTap.current = 0;
    } else {
      lastTap.current = now;
    }
  }

  function verify() {
    if (code.length !== 6) return;
    Keyboard.dismiss();
    void action.run(() => signInDemo(code, mode, phone));
  }

  return (
    <SignInScreen title="Enter your code" subtitle={`Verify +91 ${phone} to continue.`} backTo="/sign-in">
      <Text maxFontSizeMultiplier={1.12} style={styles.label}>Verification code</Text>
      <View style={[styles.field, focused && styles.focusedField]}>
        <TextInput accessibilityLabel="Verification code" style={[styles.phoneInput, styles.codeInput]}
          value={code} placeholder="······" placeholderTextColor={muted} keyboardType="number-pad"
          autoComplete="one-time-code" maxLength={6} returnKeyType="go" underlineColorAndroid="transparent"
          onPressIn={handleDoubleTap}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          onChangeText={value => { setCode(value.replace(/\D/g, '')); action.clear(); }}
          onSubmitEditing={verify} />
      </View>
      <Text maxFontSizeMultiplier={1.2} style={styles.demoHint}>For this demo, enter <Text maxFontSizeMultiplier={1.12} style={styles.digits}>{demoCode}</Text>.</Text>
      <Notice text={action.error} />
      <View style={styles.formAction}>
        <Button label="Verify and continue" icon="arrow-forward" busy={action.busy} disabled={code.length !== 6} onPress={verify} />
        <Button label="Edit phone number" variant="link" onPress={() => goToPhone(mode)} />
      </View>
    </SignInScreen>
  );
}

function goToPhone(mode: Mode) {
  if (router.canGoBack()) router.back();
  else router.replace({ pathname: '/sign-in', params: { mode } });
}

function SignInScreen({ children, title, subtitle, backTo = '/welcome' }: {
  children: ReactNode; title: string; subtitle: string; backTo?: '/welcome' | '/sign-in';
}) {
  const { width, height } = useWindowDimensions();
  return (
    <SafeAreaView style={styles.page}>
      <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.formPage}>
        <View style={styles.formHeader}>
          <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={styles.back}
            onPress={() => { if (router.canGoBack()) router.back(); else router.replace(backTo); }}>
            <Icon name="chevron-back" tint={ink} />
          </Pressable>
          <Wordmark />
        </View>
        <View style={[styles.formIntro, height < 560 && styles.formIntroCompact]}>
          <Text maxFontSizeMultiplier={1.1} accessibilityRole="header" style={[styles.formTitle, width < 360 && styles.formTitleNarrow]}>{title}</Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.intro}>{subtitle}</Text>
        </View>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

function Wordmark() {
  return <Text maxFontSizeMultiplier={1.1} accessibilityLabel="Halo" style={styles.wordmark}>halo<Text maxFontSizeMultiplier={1.2} style={styles.accent}>.</Text></Text>;
}

function WelcomeMap() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 390 390" preserveAspectRatio="xMidYMid meet" aria-hidden>
      <Defs>
        <LinearGradient id="welcome-map-edges" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0" stopColor={color.paper} stopOpacity="1" />
          <Stop offset="0.30" stopColor={color.paper} stopOpacity="0" />
          <Stop offset="0.84" stopColor={color.paper} stopOpacity="0" />
          <Stop offset="1" stopColor={color.paper} stopOpacity="1" />
        </LinearGradient>
      </Defs>
      <Rect width="390" height="390" fill="#EEE8F8" />
      <G stroke="#FFFCFB" strokeWidth="7" fill="none">
        <Path d="M0 90 H390 M0 150 H390 M0 210 H390 M0 270 H390 M0 330 H390" />
        <Path d="M65 0 V390 M125 0 V390 M185 0 V390 M245 0 V390 M305 0 V390 M365 0 V390" />
      </G>
      <G fill="#DDEAD7">
        <Rect x="131" y="156" width="48" height="48" rx="10" />
        <Rect x="251" y="216" width="48" height="48" rx="10" />
        <Rect x="71" y="276" width="48" height="48" rx="10" />
      </G>
      <Path d="M-20 360 C65 330 109 383 208 360 S323 345 410 310" fill="none" stroke="#D8CEF0" strokeWidth="18" />
      <Rect width="390" height="390" fill="url(#welcome-map-edges)" />
      <Path d="M125 275 V236 Q125 224 137 224 H234 Q245 224 245 212 V170" fill="none" stroke="#FFFDFB" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M125 275 V236 Q125 224 137 224 H234 Q245 224 245 212 V170" fill="none" stroke={color.violet} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M245 170 V136 Q245 128 253 128 H302" fill="none" stroke="#A68DF8" strokeWidth="5" strokeDasharray="1 9" strokeLinecap="round" />
      <Circle cx="125" cy="275" r="6" fill={color.paper} stroke={color.violet} strokeWidth="3" />
      <Circle cx="245" cy="170" r="17" fill="#9F87F5" opacity="0.25" />
      <Circle cx="245" cy="170" r="9" fill={color.violet} stroke={color.paper} strokeWidth="3" />
      <Circle cx="307" cy="128" r="34" fill="#855DFC" opacity="0.12" />
      <Circle cx="307" cy="128" r="25" fill="#855DFC" opacity="0.22" />
      <Circle cx="307" cy="128" r="17" fill={color.violet} stroke="#FFFFFF" strokeWidth="2" />
      <Path d="M299 128 L307 121 L315 128 M301 127 V135 H313 V127 M306 135 V131 H308 V135"
        stroke="#FFFFFF" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  welcome: { flexGrow: 1, paddingTop: s(14), paddingBottom: s(24) },
  gutter: { paddingHorizontal: s(26) },
  wordmark: { fontFamily: 'PlayfairDisplay_800ExtraBold', fontSize: sf(37), lineHeight: sf(44), letterSpacing: -1.5, color: ink },
  accent: { color: color.violet },
  hero: { flexGrow: 1, paddingTop: s(32), position: 'relative', minHeight: s(450) },
  heroCompact: { minHeight: s(360), paddingTop: s(20) },
  mapBackground: { position: 'absolute', top: '20%', left: 0, right: 0, aspectRatio: 1 },
  welcomeHeading: { zIndex: 1 },
  mapSpace: { flexGrow: 1, minHeight: s(145) },
  welcomeCardWrap: { paddingBottom: 2 },
  welcomeCard: { flexDirection: 'row', alignItems: 'center', gap: s(10), padding: s(14), borderRadius: s(18), backgroundColor: '#FFFEFD', shadowColor: '#372342', shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: s(8) }, elevation: 5 },
  welcomeCardCopy: { flex: 1, minWidth: 0, gap: s(3) },
  cardTitle: { fontFamily: 'DMSans_700Bold', color: ink, fontSize: sf(14), lineHeight: sf(19) },
  cardDetail: { fontFamily: 'DMSans_400Regular', color: muted, fontSize: sf(12), lineHeight: sf(17) },
  cardTime: { fontFamily: 'DMSans_700Bold', color: ink, fontSize: sf(14) },
  display: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(51), lineHeight: sf(56), letterSpacing: -1.9, color: ink },
  displayNarrow: { fontSize: sf(42), lineHeight: sf(48), letterSpacing: -1.4 },
  welcomeSubtitle: { fontFamily: 'DMSans_400Regular', color: ink, fontSize: sf(18), lineHeight: sf(26), marginTop: s(12) },
  intro: { fontFamily: 'DMSans_400Regular', color: muted, fontSize: sf(16), lineHeight: sf(24), maxWidth: s(295), marginTop: s(13) },
  modes: { flexDirection: 'row', backgroundColor: '#EEE9F6', padding: s(3), borderRadius: s(17), marginBottom: s(13) },
  mode: { flex: 1, minHeight: s(45), borderRadius: s(14), flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(7) },
  selected: { backgroundColor: 'white', boxShadow: '0 1px 4px #29104D16' },
  welcomeAction: { paddingHorizontal: s(26), marginTop: s(12) },
  formPage: { paddingHorizontal: s(26), paddingTop: s(16), paddingBottom: s(24) },
  formHeader: { flexDirection: 'row', alignItems: 'center', gap: s(10) },
  back: { width: s(44), height: s(44), marginLeft: s(-11), alignItems: 'center', justifyContent: 'center' },
  formIntro: { marginTop: s(54), marginBottom: s(32) },
  formIntroCompact: { marginTop: s(26), marginBottom: s(24) },
  formTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(40), lineHeight: sf(46), letterSpacing: -1.3, color: ink },
  formTitleNarrow: { fontSize: sf(35), lineHeight: sf(41) },
  label: { fontFamily: 'DMSans_700Bold', fontSize: sf(14), color: ink, marginBottom: s(8) },
  field: { flexDirection: 'row', alignItems: 'center', minHeight: s(58), borderWidth: 1, borderColor: '#C8BECD', borderRadius: s(12), backgroundColor: '#FFFCFA' },
  focusedField: { borderColor: color.violet },
  country: { fontFamily: 'DMSans_700Bold', color: ink, fontSize: sf(16), paddingHorizontal: s(15), borderRightWidth: 1, borderRightColor: '#DCD2E2' },
  phoneInput: { flex: 1, minWidth: 0, minHeight: s(56), paddingHorizontal: s(15), color: ink, fontSize: sf(18), fontFamily: 'DMSans_400Regular', outlineWidth: 0 },
  codeInput: { fontVariant: ['tabular-nums'], letterSpacing: 8, fontSize: sf(23), fontFamily: 'DMSans_700Bold' },
  demoHint: { marginTop: s(11), fontFamily: 'DMSans_400Regular', fontSize: sf(14), color: muted },
  digits: { fontFamily: 'DMSans_700Bold', color: ink },
  formAction: { marginTop: s(24), gap: s(6) },
});
