import { router } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { Avatar, Button, color, Field, Icon, Quiet, Strong } from '../components/ui';
import { useSession } from '../session';
import { arrivals, mayaPhone } from '../work-roster';

type Member = { name: string; eta?: string; overdue?: boolean; phone?: string };
type Shift = { team: string; label: string; start: number; end: number; members: Member[] };
const shifts: Shift[] = [
  { team: 'Operations', label: 'Evening shift', start: 18, end: 22, members: [
    { name: 'Maya Rao', overdue: true, phone: mayaPhone },
    ...arrivals.map(([name, eta]) => ({ name, eta })),
  ] },
  { team: 'Operations', label: 'Night shift', start: 22, end: 30, members: [
    { name: 'Priya' }, { name: 'Sam' }, { name: 'Ira' },
  ] },
  { team: 'Field services', label: 'Evening shift', start: 16, end: 21, members: [
    { name: 'Nisha' }, { name: 'Arjun' }, { name: 'Karan' },
  ] },
];
type Directory = Record<string, Member[]>;
type Sheet = 'shift' | 'invite' | 'call' | 'message';
const shiftKey = (shift: Shift) => shift.team + ' · ' + shift.label;
const hour = (value: number) => (value % 12 || 12) + (value % 24 >= 12 ? ' PM' : ' AM');

// Use the same demo clock as the Work journey dashboard.
function Duty({ shift }: { shift: Shift }) {
  const now = 20 * 60 + 26;
  const upcoming = now < shift.start * 60;
  const minutes = (upcoming ? shift.start : shift.end) * 60 - now;
  const progress = Math.max(0, (now - shift.start * 60) / ((shift.end - shift.start) * 60));
  const x = 30 + 330 * progress;
  const y = (at: number) => 45 - 11 * Math.sin(at * Math.PI * 3);
  const wave = Array.from({ length: 101 }, (_, i) => `${i ? 'L' : 'M'}${30 + i * 3.3} ${y(i / 100)}`).join(' ');
  return <>
    <View style={styles.duty}>
      <Avatar name="Prathmesh" size={42} />
      <View style={styles.flex}>
        <Strong>{upcoming ? 'Your next shift' : 'You’re on duty'}</Strong>
        <Quiet style={styles.small}>Shift {upcoming ? 'starts' : 'ends'} in {minutes >= 60 ? Math.floor(minutes / 60) + ' hr ' : ''}{minutes % 60} min</Quiet>
      </View>
    </View>
    <View style={styles.graph}>
      <Svg width="100%" height="100%" viewBox="0 0 390 84" aria-hidden>
        <Path d="M-10 24 Q98 102 188 57T400 16" stroke="#E3D9FC" strokeWidth={2} fill="none" />
        <Path d="M-10 38 Q97 118 205 58T400 25" fill="none" stroke="#F8F3FF" strokeWidth={2} />
        <Path d={wave} stroke="white" strokeWidth={8} fill="none" />
        <Path d={wave} stroke="#A691EF" strokeDasharray="1 8" strokeLinecap="round" strokeWidth={4} fill="none" />
        {!upcoming && <Path d={wave} stroke={color.violet} strokeWidth={4} strokeDasharray={`${progress * 338} 400`} fill="none" />}
        {[30, 360].map(cx => <Circle key={cx} cx={cx} cy={45} r={5} fill="white" stroke="#9278E5" strokeWidth={3} />)}
        {!upcoming && <>
          <Circle cx={x} cy={y(progress)} r={15} fill="#5633ED22" />
          <Circle cx={x} cy={y(progress)} r={8} fill={color.violet} stroke="white" strokeWidth={3} />
        </>}
      </Svg>
      {!upcoming && <Strong style={{ ...styles.clock, left: `${Math.min(86, x / 3.9)}%` }}>8:26 PM</Strong>}
      <View style={styles.hours}><Quiet style={styles.small}>{hour(shift.start)}</Quiet><Quiet style={styles.small}>{hour(shift.end)}</Quiet></View>
    </View>
  </>;
}

export default function Teams() {
  const { account } = useSession();
  const storageKey = 'halo.teams.' + encodeURIComponent(account ?? 'local').replaceAll('%', '_');
  return <TeamDirectory key={storageKey} storageKey={storageKey} />;
}

function TeamDirectory({ storageKey }: { storageKey: string }) {
  const [directory, setDirectory] = useState<Directory>({});
  const [ready, setReady] = useState(false);
  const [shift, setShift] = useState(shifts[0]);
  const [query, setQuery] = useState('');
  const [byName, setByName] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const key = shiftKey(shift);
  const members = directory[key] ?? shift.members;
  const visible = members.filter(member => member.name.toLowerCase().includes(query.trim().toLowerCase()));
  if (byName) visible.sort((a, b) => a.name.localeCompare(b.name));

  useEffect(() => {
    async function restore() {
      const value = Platform.OS === 'web' ? localStorage.getItem(storageKey) : await SecureStore.getItemAsync(storageKey);
      if (value) setDirectory(JSON.parse(value));
      setReady(true);
    }
    void restore().catch(() => setNotice('Couldn’t load saved contacts. Reopen Teams to retry.'));
  }, [storageKey]);

  function open(type: Sheet, member?: Member) {
    setName(member?.name ?? '');
    setPhone(member?.phone ?? '');
    setError('');
    setSheet(type);
  }

  async function launch(type: 'call' | 'message' | 'invite', number: string, recipient: string) {
    const text = type === 'invite' ? `Hi ${recipient}, please join my ${key} team on Halo Work. Reply to confirm.` : '';
    const suffix = text ? (Platform.OS === 'ios' ? '&' : '?') + 'body=' + encodeURIComponent(text) : '';
    try {
      await Linking.openURL((type === 'call' ? 'tel:' : 'sms:') + number + suffix);
    } catch {
      setNotice('Couldn’t open the phone app. Contact ' + recipient + ' at ' + number + '.');
    }
  }

  async function save() {
    if (busy || !ready || !sheet || sheet === 'shift') return;
    const clean = phone.replace(/[\s()-]/g, '');
    const number = /^\d{10}$/.test(clean) ? '+91' + clean : clean;
    const recipient = name.trim();
    if (!recipient) return setError('Enter a name.');
    if (!/^\+[1-9]\d{7,14}$/.test(number)) return setError('Enter 10 digits or include the country code.');
    const invite = sheet === 'invite';
    if (members.some(m => (invite || m.name !== recipient) &&
      (m.name.toLowerCase() === recipient.toLowerCase() || m.phone === number))) {
      return setError('This name or number is already on the shift.');
    }
    const updated = invite ? [...members, { name: recipient, phone: number }]
      : members.map(m => m.name === recipient ? { ...m, phone: number } : m);
    const next = { ...directory, [key]: updated };
    setBusy(true);
    try {
      if (Platform.OS === 'web') localStorage.setItem(storageKey, JSON.stringify(next));
      else await SecureStore.setItemAsync(storageKey, JSON.stringify(next));
      setDirectory(next);
      setSheet(null);
      setQuery('');
      setNotice(invite ? recipient + ' added locally. Send the invitation in Messages.' : '');
      await launch(sheet, number, recipient);
    } catch {
      setError('Couldn’t save the contact. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function contact(member: Member, type: 'call' | 'message') {
    if (member.phone) void launch(type, member.phone, member.name);
    else open(type, member);
  }

  return <SafeAreaView edges={['top']} style={styles.page}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.flexGrow}>
      <View style={styles.hero}>
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" aria-hidden>
          <Defs><LinearGradient id="teamFade" x1="0%" x2="0%" y1="0%" y2="100%">
            <Stop offset="10%" stopColor={color.paper} /><Stop offset="100%" stopColor="#E6DEFC" />
          </LinearGradient></Defs>
          <Rect width="100%" height="100%" fill="url(#teamFade)" />
        </Svg>
        <View style={styles.bar}>
          <Text style={styles.brand}>halo<Text style={styles.violet}>.</Text></Text>
          <Pressable accessibilityRole="button" onPress={() => router.push('/account')} style={styles.mode}>
            <Icon name="briefcase-outline" size={16} tint={color.lilacText} /><Strong>Work</Strong><Icon name="chevron-down" size={14} />
          </Pressable>
        </View>
        <View style={styles.heading}>
          <Text style={styles.title}>Teams</Text>
          <Pressable accessibilityRole="button" onPress={() => open('invite')} style={styles.link}>
            <Icon name="add" size={18} tint={color.violet} /><Strong style={styles.violet}>Invite</Strong>
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" onPress={() => open('shift')} style={styles.selector}>
          <Strong>{shift.team}</Strong><Quiet>· {shift.label}</Quiet><Icon name="chevron-down" size={14} />
        </Pressable>
        <Duty shift={shift} />
      </View>
      <View style={styles.sheet}>
        <View style={styles.row}>
          <View style={styles.line}><Strong style={styles.section}>Team members</Strong><Quiet>{members.length}</Quiet></View>
          <Pressable accessibilityRole="button" onPress={() => setByName(!byName)} style={styles.link}>
            <Strong style={styles.sort}>{byName ? 'By name' : 'By arrival'}</Strong>
            <Icon name="chevron-down" size={13} tint={color.violet} />
          </Pressable>
        </View>
        <View style={styles.search}>
          <Svg width={18} height={18} viewBox="0 0 24 24" aria-hidden>
            <Circle cx={10} cy={10} r={7} fill="none" stroke={color.muted} strokeWidth={2} />
            <Path d="M15 15L21 21" stroke={color.muted} strokeWidth={2} />
          </Svg>
          <TextInput accessibilityLabel="Find a teammate" placeholder="Find a teammate" placeholderTextColor={color.muted}
            value={query} onChangeText={setQuery} style={styles.input} autoCorrect={false} />
          {!!query && <Pressable accessibilityLabel="Clear search" hitSlop={10} onPress={() => setQuery('')}><Strong>×</Strong></Pressable>}
        </View>
        {!!notice && <Quiet>{notice}</Quiet>}
        {!visible.length && <Quiet>No matching teammates on this shift.</Quiet>}
        {visible.map(member => <View key={member.name} style={styles.member}>
          <View style={[styles.frame, member.overdue && styles.urgent]}><Avatar name={member.name.split(' ')[0]} size={38} /></View>
          <View style={styles.flex}>
            <Strong>{member.name}</Strong>
            {member.overdue ? <Strong style={styles.overdue}>Overdue by 6 min</Strong>
              : <Quiet style={styles.small}>{member.eta ? 'Expected ' + member.eta : 'No active journey'}</Quiet>}
          </View>
          <View style={styles.line}>
            {(['message', 'call'] as const).map(type =>
              <Pressable key={type} accessibilityRole="button" accessibilityLabel={`${type === 'call' ? 'Call' : 'Message'} ${member.name}`}
                onPress={() => contact(member, type)} style={styles.target}>
                <View style={[styles.icon, type === 'call' && styles.call]}><Icon name={type === 'call' ? 'call-outline' : 'message-outline'} size={17} tint={color.violet} /></View>
              </Pressable>)}
          </View>
        </View>)}
      </View>
    </ScrollView>
    <Modal transparent visible={!!sheet} animationType="slide" onRequestClose={() => !busy && setSheet(null)}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Dismiss" onPress={() => !busy && setSheet(null)} />
        <SafeAreaView edges={['bottom']} style={styles.modal}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
            <View style={styles.row}>
              <Strong style={styles.section}>{sheet === 'shift' ? 'Team and shift' : sheet === 'invite' ? 'Invite a teammate' : name}</Strong>
              <Button label="Close" variant="link" disabled={busy} onPress={() => setSheet(null)} />
            </View>
            {sheet === 'shift' ? shifts.map(item =>
              <Pressable accessibilityRole="button" key={shiftKey(item)} style={styles.member} onPress={() => {
                setShift(item);
                setQuery('');
                setNotice('');
                setSheet(null);
              }}>
                <View style={styles.flex}><Strong>{shiftKey(item)}</Strong><Quiet>{hour(item.start)} – {hour(item.end)}</Quiet></View>
                {shift === item && <Icon name="checkmark" tint={color.violet} />}
              </Pressable>) : <>
              <Quiet>{key}</Quiet>
              {sheet === 'invite' && <Field label="Name" value={name} onChangeText={setName} maxLength={64} />}
              <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+91" />
              <Quiet>{sheet === 'invite' ? 'Adds this person on this device and opens an SMS invitation for you to send.' : 'Save this number on this device for quick contact.'}</Quiet>
              {!!error && <Strong style={styles.overdue}>{error}</Strong>}
              <Button disabled={!ready} busy={busy} label={sheet === 'invite' ? 'Add and invite' : sheet === 'call' ? 'Save and call' : 'Save and message'} onPress={() => void save()} />
            </>}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  flex: { flex: 1 },
  flexGrow: { flexGrow: 1 },
  violet: { color: color.violet },
  hero: { paddingBottom: 30 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: 23, paddingTop: 6 },
  brand: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: 34, letterSpacing: -1.7, color: color.ink, lineHeight: 44 },
  mode: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: '#E9DEF4', borderRadius: 24, backgroundColor: '#FFFFFFCC', minHeight: 40, paddingHorizontal: 14 },
  heading: { marginHorizontal: 23, marginTop: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: 39, lineHeight: 48, color: color.ink, letterSpacing: -1.6 },
  link: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5 },
  selector: { marginHorizontal: 23, flexDirection: 'row', gap: 7, alignItems: 'center', minHeight: 40 },
  duty: { marginHorizontal: 23, marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 11 },
  graph: { width: '100%', aspectRatio: 390 / 84, marginTop: 9, marginBottom: 11 },
  clock: { position: 'absolute', top: 0, width: 68, marginLeft: -34, backgroundColor: color.violet, color: 'white', fontSize: 12, textAlign: 'center', borderRadius: 14, overflow: 'hidden', paddingVertical: 2 },
  hours: { position: 'absolute', bottom: 0, left: 20, right: 20, flexDirection: 'row', justifyContent: 'space-between' },
  sheet: { flexGrow: 1, marginTop: -30, backgroundColor: color.paper, borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingTop: 8, paddingHorizontal: 20, paddingBottom: 20 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  section: { fontSize: 18, letterSpacing: -0.6, flexShrink: 1 },
  sort: { color: color.violet, fontSize: 13 },
  search: { paddingHorizontal: 12, gap: 9, marginVertical: 6, backgroundColor: 'white', borderColor: color.line, borderRadius: 14, borderWidth: 1, flexDirection: 'row', alignItems: 'center' },
  input: { flex: 1, fontFamily: 'DMSans_400Regular', color: color.ink, fontSize: 14, minHeight: 44 },
  member: { flexDirection: 'row', alignItems: 'center', gap: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: color.line, minHeight: 63, paddingVertical: 7 },
  frame: { padding: 2, borderWidth: 2, borderColor: 'transparent', borderRadius: 26 },
  urgent: { borderColor: '#BC3921' },
  small: { fontSize: 12, lineHeight: 18 },
  overdue: { fontSize: 12, color: '#A73220', lineHeight: 18 },
  target: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 37, height: 37, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: '#EFE9FD' },
  call: { backgroundColor: 'white', borderColor: color.line, borderWidth: 1 },
  overlay: { flex: 1, backgroundColor: '#30133355', justifyContent: 'flex-end' },
  modal: { backgroundColor: color.paper, borderTopLeftRadius: 26, borderTopRightRadius: 26, maxHeight: '90%' },
  form: { padding: 22, gap: 12 },
});
