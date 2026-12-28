import { router, useLocalSearchParams } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { roads } from '../components/RouteArt';
import { Avatar, Button, color, Icon, Quiet, Strong, type IconName } from '../components/ui';
import { useSession } from '../session';
import { clock, demoReport } from '../shift-report';
import { useWorkMode } from '../work-mode';
import { directoryKey, hour, shiftKey, shifts, type Directory, type Member, type Shift } from '../work-roster';

import { s as scale, sf } from '../layout';
const tabs = ['Overview', 'Activity', 'Safety'] as const;
const back = () => router.canGoBack() ? router.back() : router.replace('/circles');
const actions = [['Message','message-outline'], ['Call','call-outline'], ['Walkie','radio-wave']] as const;

function MapStrip({ overdue }: { overdue: boolean }) {
  const narrow = useWindowDimensions().width < 365;
  const tint = overdue ? '#BC3823' : color.violet;
  return <View pointerEvents="none" style={s.map} accessible accessibilityLabel="Illustrated journey from office to home">
    <Svg width="100%" height="100%" viewBox="0 0 390 290" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <Path fill="#d8e6d8" d="M0 50L93 48 97 103 0 110ZM213 174L310 135 310 255 218 268Z"/>
      <Path d="M-10 241 Q140 173 262 210 T410 155" stroke="#d5cdf1" strokeWidth={28} fill="none"/>
      <Path d={roads.join(' ')} stroke="white" strokeWidth={6} fill="none"/>
      <Path d="M61 199 Q90 191 102 195 L98 140 Q132 150 195 148" stroke={color.violet} strokeWidth={6} fill="none" strokeLinejoin="round"/>
      <Path d="M195 148 Q267 148 296 104L328 96" stroke="#9c84fc" strokeDasharray="1 10" strokeLinecap="round" strokeWidth={6} fill="none"/>
      <Circle cx={61} cy={199} r={7} fill="white" stroke={color.violet} strokeWidth={4}/>
      {[29,18,10].map(r => <Circle key={r} cx={195} cy={148} r={r} fill={tint} fillOpacity={r === 10 ? 1 : 0.14}
        stroke={r === 10 ? 'white' : 'none'} strokeWidth={4}/>)}
    </Svg>
    <View style={s.tag}><Strong style={{ fontSize: 12, color: 'white' }}>Last known location · {overdue ? '8:06 PM' : '8:24 PM'}</Strong></View>
    <View style={[s.home,narrow && {right: 10}]}><Icon name="home-outline" tint="white" size={17}/></View>
    <Strong style={{ position: 'absolute', bottom: '21%', left: narrow ? '5%' : '10%', fontSize: 12 }}>Office</Strong>
  </View>;
}

function Detail({ icon, label, value, press }: { icon: IconName; label: string; value: string; press?: () => void }) {
  const content = <><Icon name={icon} tint="#6949B9"/><View style={s.flex}><Quiet style={{fontSize: 13}}>{label}</Quiet>
    <Strong style={{fontSize: 15}}>{value}</Strong></View>{press && <Icon name="chevron-forward" tint={color.violet} size={16}/>}</>;
  return press ? <Pressable accessibilityRole="button" style={s.detail} onPress={press}>{content}</Pressable> : <View style={s.detail}>{content}</View>;
}

export default function Employee() {
  const { name, shift: key } = useLocalSearchParams<{ name: string; shift: string }>();
  const { account } = useSession();
  const storage = directoryKey(account);
  const shift = shifts.find(item => shiftKey(item) === key);
  const [saved, setSaved] = useState<{ storage: string; directory: Directory }>();
  useEffect(() => {
    let active = true;
    async function load() {
      const raw = Platform.OS === 'web' ? localStorage.getItem(storage) : await SecureStore.getItemAsync(storage);
      if (active) setSaved({ storage, directory: raw ? JSON.parse(raw) : {} });
    }
    void load().catch(() => { if (active) setSaved({ storage, directory: {} }); });
    return () => { active = false; };
  }, [storage]);
  const ready = saved?.storage === storage;
  const member = (ready && shift ? saved.directory[key] ?? shift.members : undefined)?.find(m => m.name === name);
  if (!member || !shift) return <View style={{ padding: 45, gap: 20 }}>
    <Quiet>{ready ? 'Employee unavailable on this shift.' : 'Loading profile…'}</Quiet>
    <Button label="Back" onPress={back} /></View>;
  return <Profile member={member} shift={shift} key={storage + key + name} />;
}

function Profile({ member, shift }: { member: Member; shift: Shift }) {
  const { name, phone } = member;
  const { complete, mayaSafe } = useWorkMode();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const small = width < 365;
  const [tab,setTab] = useState<typeof tabs[number]>('Overview');
  const [notice,setNotice] = useState('');
  const [more,setMore] = useState(false);
  const position = shift.members.findIndex(m => m.name === name);
  const record = shift === shifts[0] ? demoReport.records.find(r => r.name === name) : undefined;
  const arrived = !!record && complete;
  const active = !!record && !arrived;
  const overdue = active && !!member.overdue && !mayaSafe;
  const map = active && !['Ananya','Vikram'].includes(name);
  const eta = member.eta ?? '8:10 PM';
  const role = shift.team === 'Operations' ? 'Operations Executive' : 'Field Executive';
  const employeeId = position < 0 ? '' : ' · EMP-' + String(24 + shifts.indexOf(shift) * 20 + position).padStart(3, '0');
  const contacts = record && member.overdue ? ['Riya Sen · Sister', 'Dev Shah · Friend'] : [];
  const events: string[][] = [];
  if (record) {
    if (arrived) events.push(['Arrived safely',clock(record.arrived)]);
    if (member.overdue) events.push(['Missed check-in','8:20 PM'], ['Expected home','8:10 PM']);
    if (map || (arrived && member.overdue)) events.push(['Location updated',member.overdue ? '8:06 PM' : '8:24 PM']);
    events.push(['Left the office',clock(record.left)]);
  }
  function contact(action: string) {
    if (action === 'Walkie') return setNotice('Walkie-talkie is coming soon.');
    if (!phone) return setNotice('No number saved. Use the call or message icon in Teams to add one.');
    setNotice('');
    void Linking.openURL((action === 'Call' ? 'tel:' : 'sms:') + phone).catch(() => setNotice('Could not open the phone app. ' + phone));
  }
  const openTrip = () => router.navigate({ pathname: '/work-journey', params: { employee: name } });
  const tone = overdue ? '#A52D1C' : arrived ? '#126450' : color.violet;
  const title = mayaSafe && active && member.overdue ? 'Marked safe · Demo' : overdue ? (small ? '6 min overdue' : 'Check-in overdue by 6 min') : arrived ? 'Home safe' : active ? 'On the way home' : 'No active journey';
  const subtitle = active ? 'Expected home at ' + eta : arrived && record ? 'Arrived at ' + clock(record.arrived) : shift.label + ' · ' + shift.team;
  return <ScrollView style={{ backgroundColor: color.paper }} contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
    <View style={{ backgroundColor: '#EFEAFB', paddingTop: insets.top, height: insets.top + (map ? 290 : 150) }}>
      {map && <MapStrip overdue={overdue} />}
      <View style={s.nav}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" style={s.round} onPress={back}><Icon name="chevron-back"/></Pressable>
        <Strong>Employee profile</Strong>
        <Pressable accessibilityRole="button" accessibilityLabel="Profile options" style={s.round} onPress={() => setMore(!more)}><Strong>•••</Strong></Pressable>
      </View>
      </View>
      {more && <View style={[s.menu, {top:insets.top + 62}]}>
        <Button label="Safety details" variant="link" onPress={() => { setTab('Safety'); setMore(false); }}/>
        <Button label="Shift reports" variant="link" onPress={() => { setMore(false); router.push('/shift-report'); }}/>
      </View>}
    <View style={[s.sheet, { paddingHorizontal: small ? 16 : 22 }]}>
      <View style={s.identity}>
        <View style={s.avatar}><Avatar name={name.split(' ')[0]} size={small ? 62 : 76}/></View>
        <View style={s.flex}><Text maxFontSizeMultiplier={1.2} style={s.name}>{name}</Text><Quiet style={{fontSize: 13}}>{role}{employeeId}</Quiet></View>
      </View>
      <Pressable disabled={!record} accessibilityRole={record ? 'button' : undefined}
        onPress={active ? openTrip : () => router.push('/shift-report?id=demo')}
        style={[s.banner,{backgroundColor:overdue ? '#FFEBE5' : arrived ? '#E2F4EC' : '#F0EBFC'}]}>
        <View style={s.flex}><Strong style={{color:tone,fontSize:14}}>●  {title}</Strong><Quiet style={{fontSize:13}}>{subtitle}</Quiet></View>
        {!!record && <Strong style={{color:tone,fontSize:13}}>{active ? 'View trip' : 'Report'} ›</Strong>}
      </Pressable>
      <View style={s.actions}>{actions.map(([label,icon]) => <Pressable key={label} accessibilityRole="button"
        style={({pressed}) => [s.action, label === 'Call' && s.call, pressed && {opacity:0.65}]} onPress={() => contact(label)}>
        <Icon name={icon} size={small ? 16 : 19} tint={label === 'Call' ? 'white' : color.violet}/>
        <Strong style={{fontSize:small ? 12 : 13,color:label === 'Call' ? 'white' : color.violet}}>{label}</Strong>
      </Pressable>)}</View>
      {!!notice && <Quiet style={{marginTop:10}}>{notice}</Quiet>}
      <View style={s.tabs} accessibilityRole="tablist">{tabs.map(item => <Pressable key={item} accessibilityRole="tab"
        accessibilityState={{selected:item === tab}} style={[s.tab,tab === item && s.selected]} onPress={() => {setTab(item);setNotice('');}}>
        {item === tab ? <Strong style={{color:color.violet}}>{item}</Strong> : <Quiet>{item}</Quiet>}
      </Pressable>)}</View>
      {tab === 'Overview' ? <>
        <Detail icon="calendar" label={shift.label} value={hour(shift.start).replace(' ',':00 ') + ' – ' + hour(shift.end).replace(' ',':00 ')}/>
        <Detail icon="locate-outline" label={shift.team === 'Operations' ? 'Office' : 'Team'} value={shift.team === 'Operations' ? 'Sector 49, Gurgaon' : shift.team}/>
        <Detail icon="people-outline" label="Emergency contacts" value={contacts.length ? '2 contacts' : 'None shared'} press={() => setTab('Safety')}/>
        <Detail icon="briefcase-outline" label="Reporting manager" value="Prathmesh Mehrotra"/>
      </> : tab === 'Activity' ? <>
        <Strong style={s.section}>{shift.label} · Work activity</Strong>
        {events.length ? events.map(([event,time],i) => <View key={event} style={s.event}>
          {i < events.length-1 && <View style={s.stem}/>}
          <View style={[s.dot,{backgroundColor:event === 'Missed check-in' ? color.red : event === 'Arrived safely' ? '#137961' : color.violet}]}/>
          <View style={s.flex}><Strong>{event}</Strong></View><Quiet>{time}</Quiet>
        </View>) : <Quiet>No work journeys recorded this shift.</Quiet>}
      </> : <>
        <Strong style={s.section}>Emergency contacts</Strong>
        {contacts.length ? contacts.map((person,i) => <Detail key={person} icon="person-circle-outline" label={i ? 'Secondary · Demo' : 'Primary · Demo'} value={person}/>) :
          <Quiet>No contacts shared for workplace emergencies.</Quiet>}
        <Strong style={s.section}>Journey settings</Strong>
        <Detail icon="lock-closed-outline" label="Location sharing" value={map ? 'During this journey' : arrived ? 'Ended' : active ? 'Updates only' : 'Off'}/>
        {record && <Detail icon="time-outline" label="Arrival grace period" value="10 minutes"/>}
        <Quiet style={{marginTop:12}}>Work activity only. Personal journeys stay private.</Quiet>
      </>}
      <Quiet style={{marginTop:height < 740 ? 14 : 20,fontSize:12}}>Halo Work · Demo profile</Quiet>
    </View>
  </ScrollView>;
}

const s = StyleSheet.create({
  flex:{flex:1,gap:2},
  map:{position:'absolute',bottom:0,width:'100%',height: scale(290),alignItems:'center',overflow:'hidden'},
  tag:{position:'absolute',top:84,paddingHorizontal: scale(12),paddingVertical: scale(6),backgroundColor:'#221A3E',borderRadius: scale(17)},
  home:{position:'absolute',top:78,right:'10%',backgroundColor:color.violet,width: scale(36),height: scale(36),borderRadius: scale(18),alignItems:'center',justifyContent:'center'},
  nav:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',paddingHorizontal: scale(20),paddingTop: scale(14)},
  round:{width: scale(44),height: scale(44),borderRadius: scale(24),alignItems:'center',justifyContent:'center',backgroundColor:'white'},
  menu:{position:'absolute',right:20,top:66,backgroundColor:'white',borderRadius: scale(16),paddingHorizontal: scale(14),borderWidth:1,borderColor:color.line,elevation:5,zIndex:10},
  sheet:{marginTop: scale(-32),borderTopLeftRadius: scale(31),borderTopRightRadius: scale(31),backgroundColor:color.paper},
  identity:{flexDirection:'row',alignItems:'center',gap: scale(12),paddingTop: scale(10)},
  avatar:{marginTop: scale(-30),borderWidth:4,borderColor:color.paper,borderRadius: scale(50)},
  name:{fontFamily:'PlayfairDisplay_700Bold',fontSize: sf(29),letterSpacing:-0.8,lineHeight: sf(37),color:'#211939'},
  banner:{flexDirection:'row',alignItems:'center',gap: scale(6),borderRadius: scale(18),padding: scale(14),marginTop: scale(18)},
  actions:{flexDirection:'row',gap: scale(7),marginTop: scale(20)},
  action:{flex:1,flexDirection:'row',alignItems:'center',justifyContent:'center',gap: scale(5),minHeight: scale(50),borderRadius: scale(16),backgroundColor:'white',borderWidth:1,borderColor:'#E5DFF0'},
  call:{backgroundColor:color.violet,borderColor:color.violet},
  tabs:{flexDirection:'row',backgroundColor:'#EFEAF6',padding: scale(3),borderRadius: scale(16),marginTop: scale(22),marginBottom: scale(8)},
  tab:{flex:1,alignItems:'center',justifyContent:'center',minHeight: scale(44),borderRadius: scale(13)},
  selected:{backgroundColor:'white',elevation:2,boxShadow:'0 1px 4px #29104D16'},
  detail:{flexDirection:'row',alignItems:'center',gap: scale(15),minHeight: scale(74),paddingVertical: scale(12),borderBottomWidth:StyleSheet.hairlineWidth,borderColor:color.line},
  section:{marginTop: scale(16),marginBottom: scale(10),fontSize: sf(16)},
  event:{flexDirection:'row',alignItems:'center',gap: scale(14),minHeight: scale(56)},
  stem:{position:'absolute',top:28,bottom:-28,left:5,width:2,backgroundColor:'#DFD7FA'},
  dot:{height: scale(12),width: scale(12),borderRadius: scale(6)},
});
