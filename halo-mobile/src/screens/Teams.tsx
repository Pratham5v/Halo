import { router } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { Avatar, Button, color, Field, Icon, Quiet, Strong } from '../components/ui';
import { useSession } from '../session';
import { useWorkMode } from '../work-mode';
import { clock, demoReport } from '../shift-report';
import { directoryKey, hour, profileRoute, shiftKey, shifts, type Directory, type Member, type Shift } from '../work-roster';

import { s, sf } from '../layout';
type Sheet = 'shift' | 'invite' | 'call' | 'message';

const filters = ['Members', 'Travelling', 'Safe', 'Overdue'] as const;
type Filter = typeof filters[number];
const tones = { Members: color.ink, Travelling: color.violet, Safe: '#116859', Overdue: '#AC321F' };

function ShiftHours({ shift }: { shift: Shift }) {
  // Match the Work dashboard's demo time.
  const now = 20 * 60 + 26;
  const upcoming = now < shift.start * 60;
  const minutes = (upcoming ? shift.start : shift.end) * 60 - now;
  return <Quiet style={styles.hours}>{hour(shift.start)} – {hour(shift.end)}  ·  {upcoming ? 'Starts in ' : ''}
    {Math.floor(minutes / 60)}h {minutes % 60}m{upcoming ? '' : ' remaining'}</Quiet>;
}

export default function Teams() {
  const { account } = useSession();
  const storageKey = directoryKey(account);
  return <TeamDirectory key={storageKey} storageKey={storageKey} />;
}

function TeamDirectory({ storageKey }: { storageKey: string }) {
  const [directory, setDirectory] = useState<Directory>({});
  const [ready, setReady] = useState(false);
  const [shift, setShift] = useState(shifts[0]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('Members');
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 370;
  const wrap = width / fontScale < 315;
  const [byName, setByName] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const key = shiftKey(shift);
  const { complete, mayaSafe } = useWorkMode();
  const members = directory[key] ?? shift.members;
  const arrived = (m: Member) => complete && shift === shifts[0] && demoReport.records.find(r => r.name === m.name);
  const status = (member: Member) => {
    if (arrived(member) || (member.overdue && mayaSafe)) return 'Safe';
    if (member.overdue) return 'Overdue';
    return member.eta ? 'Travelling' : 'Idle';
  };
  const counts = { Members: members.length, Travelling: 0, Safe: 0, Overdue: 0, Idle: 0 };
  for (const member of members) counts[status(member)]++;
  const search = query.trim().toLowerCase();
  const visible = members.filter(member => (filter === 'Members' || status(member) === filter)
    && member.name.toLowerCase().includes(search));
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
      if (invite) setFilter('Members');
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
          <Text maxFontSizeMultiplier={1.1} style={styles.brand}>halo<Text maxFontSizeMultiplier={1.2} style={styles.violet}>.</Text></Text>

        </View>
        <View style={styles.heading}>
          <Text maxFontSizeMultiplier={1.1} style={styles.title}>Teams</Text>
          <Pressable accessibilityRole="button" onPress={() => open('invite')} style={styles.link}>
            <Icon name="add" size={18} tint={color.violet} /><Strong style={styles.violet}>Invite</Strong>
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" onPress={() => open('shift')} style={styles.selector}>
          <Strong>{shift.team}</Strong><Quiet>· {shift.label}</Quiet><Icon name="chevron-down" size={14} />
        </Pressable>
        <ShiftHours shift={shift} />
        <View style={styles.overview}>
          {filters.map((label, index) => {
            const selected = label === filter;
            const tone = counts[label] ? tones[label] : color.muted;
            return <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected }}
              accessibilityLabel={counts[label] + ' ' + (label === 'Safe' ? 'Reached' : label)} onPress={() => setFilter(selected ? 'Members' : label)}
              style={({ pressed }) => [styles.stat, wrap ? { width: '50%' } : { flex: label === 'Travelling' ? 1.19 : 1 },
                selected && styles.selected, pressed && { opacity: 0.65 }]}>
              {!wrap && index > 0 && !selected && filters[index - 1] !== filter && <View style={styles.divider} />}
              <Text maxFontSizeMultiplier={1.12} style={[styles.count, { color: tone }]}>{counts[label]}</Text>
              <Text maxFontSizeMultiplier={1.2} style={[styles.caption, { color: selected ? tone : color.muted, fontSize: compact ? 12 : 13 },
                selected && { fontFamily: 'DMSans_700Bold' }]}>{label === 'Safe' ? 'Reached' : label}</Text>
            </Pressable>;
          })}
        </View>
      </View>
      <View style={styles.sheet}>
        <View style={styles.row}>
          <View style={styles.line}><Strong style={styles.section}>{filter === 'Members' ? 'Team members' : filter === 'Safe' ? 'Reached' : filter}</Strong><Quiet>{visible.length}</Quiet></View>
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
        {!visible.length && <Quiet>{search ? 'No matching teammates.' : filter === 'Overdue' ? 'No overdue check-ins.' :
          filter === 'Travelling' ? 'No one is travelling right now.' : filter === 'Safe' ? 'No safe arrivals or check-ins yet.' : 'No members on this shift.'}</Quiet>}
        {visible.map(member => <View key={member.name} style={styles.member}>
          <Pressable accessibilityRole="button" accessibilityLabel={'View profile for ' + member.name}
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 48 }}
            onPress={() => router.push(profileRoute(member.name, shift))}>
          <View style={[styles.frame, status(member) === 'Overdue' && styles.urgent]}><Avatar name={member.name.split(' ')[0]} size={38} /></View>
          <View style={styles.flex}>
            <Strong>{member.name}</Strong>
            {arrived(member) ? <Quiet style={styles.small}>Arrived safely · {clock(demoReport.records.find(r => r.name === member.name)!.arrived)}</Quiet> : member.overdue && mayaSafe ? <Quiet style={styles.small}>Marked safe · Demo</Quiet> : member.overdue ? <Strong style={styles.overdue}>Overdue by 6 min</Strong>
              : <Quiet style={styles.small}>{member.eta ? 'Expected ' + member.eta : 'No active journey'}</Quiet>}
          </View>
          </Pressable>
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
      <KeyboardAvoidingView style={styles.overlay} behavior="padding">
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
                setFilter('Members');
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
  hero: { paddingBottom: s(30) },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: s(23), paddingTop: s(6) },
  brand: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(34), letterSpacing: -1.7, color: color.ink, lineHeight: sf(44) },
  heading: { marginHorizontal: s(23), marginTop: s(15), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(39), lineHeight: sf(48), color: color.ink, letterSpacing: -1.6 },
  link: { minHeight: s(44), flexDirection: 'row', alignItems: 'center', gap: s(5) },
  selector: { marginHorizontal: s(23), flexDirection: 'row', gap: s(7), alignItems: 'center', minHeight: s(44) },
  hours: { marginHorizontal: s(23), fontSize: sf(13), lineHeight: sf(18) },
  overview: { flexDirection: 'row', marginHorizontal: s(14), marginTop: s(17), marginBottom: s(21), flexWrap: 'wrap', rowGap: s(8) },
  stat: { alignItems: 'center', justifyContent: 'center', minHeight: s(78), borderRadius: s(19), paddingVertical: s(6) },
  selected: { backgroundColor: 'white', boxShadow: '0 3px 10px #4123830A' },
  divider: { position: 'absolute', left: 0, height: s(39), width: 1, backgroundColor: '#D4C8EB' },
  count: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(31), lineHeight: sf(41), letterSpacing: -1 },
  caption: { fontSize: sf(13), lineHeight: sf(20), textAlign: 'center', fontFamily: 'DMSans_400Regular' },
  sheet: { flexGrow: 1, marginTop: s(-30), backgroundColor: color.paper, borderTopLeftRadius: s(30), borderTopRightRadius: s(30), paddingTop: s(8), paddingHorizontal: s(20), paddingBottom: s(20) },
  line: { flexDirection: 'row', alignItems: 'center', gap: s(5) },
  section: { fontSize: sf(18), letterSpacing: -0.6, flexShrink: 1 },
  sort: { color: color.violet, fontSize: sf(13) },
  search: { paddingHorizontal: s(12), gap: s(9), marginVertical: s(6), backgroundColor: 'white', borderColor: color.line, borderRadius: s(14), borderWidth: 1, flexDirection: 'row', alignItems: 'center' },
  input: { flex: 1, fontFamily: 'DMSans_400Regular', color: color.ink, fontSize: sf(14), minHeight: s(44) },
  member: { flexDirection: 'row', alignItems: 'center', gap: s(9), borderBottomWidth: StyleSheet.hairlineWidth, borderColor: color.line, minHeight: s(63), paddingVertical: s(7) },
  frame: { padding: 2, borderWidth: 2, borderColor: 'transparent', borderRadius: s(26) },
  urgent: { borderColor: '#BC3921' },
  small: { fontSize: sf(12), lineHeight: sf(18) },
  overdue: { fontSize: sf(12), color: '#A73220', lineHeight: sf(18) },
  target: { width: s(44), height: s(44), alignItems: 'center', justifyContent: 'center' },
  icon: { width: s(37), height: s(37), alignItems: 'center', justifyContent: 'center', borderRadius: s(20), backgroundColor: '#EFE9FD' },
  call: { backgroundColor: 'white', borderColor: color.line, borderWidth: 1 },
  overlay: { flex: 1, backgroundColor: '#30133355', justifyContent: 'flex-end' },
  modal: { backgroundColor: color.paper, borderTopLeftRadius: s(26), borderTopRightRadius: s(26), maxHeight: '90%' },
  form: { padding: s(22), gap: s(12) },
});
