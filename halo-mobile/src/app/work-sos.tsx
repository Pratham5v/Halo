import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { ApiError, type WorkIncident } from '../api';
import { IncidentHelp } from '../components/IncidentHelp';
import { PreviewMap } from '../components/RealJourneyMap';
import { roads } from '../components/RouteArt';
import { Avatar, Button, color, Icon, Quiet, Strong, type IconName } from '../components/ui';
import { useSession } from '../session';
import { clock } from '../shift-report';
import { useWorkMode } from '../work-mode';
import { directoryKey, mayaPhone } from '../work-roster';

import { s as scale, sf } from '../layout';
const red = '#B8321F';
const back = () => router.canGoBack() ? router.back() : router.replace('/inbox');
type Panel = 'nearby'|'journey'|'contacts'|'medical'|'timeline'|'escalate'|'note';
const titles = {nearby:'Nearby help',journey:'Journey details',contacts:'Emergency contacts',medical:'Medical info',timeline:'Incident timeline',escalate:'Escalate assistance',note:'Record an update'};
const save = async (key:string, data:WorkIncident) => {
  const value = JSON.stringify({start:data.incident.started_at,updates:data.updates});
  if (Platform.OS==='web') localStorage.setItem(key,value);
  else await SecureStore.setItemAsync(key,value);
};

async function sample(key:string):Promise<WorkIncident> {
  const raw = Platform.OS==='web' ? localStorage.getItem(key) : await SecureStore.getItemAsync(key);
  const {start,updates} = raw ? JSON.parse(raw) : {start:new Date(Date.now()-120000).toISOString(),updates:[]};
  const data:WorkIncident = {
    name:'Maya Rao',shift:'demo-0',thread:'person-Maya Rao',journey:'demo',updates,
    incident:{id:'demo',status:'active',sender_name:'Maya',sender_phone:mayaPhone,sender_id:0,
      started_at:start,resolved_at:null,circle_id:null,journey_id:null,recipient_count:2,
      location:{latitude:28.4105,longitude:77.049,captured_at:start}},
  };
  if (!raw) await save(key,data);
  return data;
}

export default function WorkSOS() {
  const {id} = useLocalSearchParams<{id:string}>();
  const {account} = useSession();
  const {mode,ready,complete,mayaSafe} = useWorkMode();
  if (!ready || !account) return null;
  if (mode!=='work' || !id || (id==='demo' && (complete || mayaSafe))) {
    return <View style={s.center}><Strong>Incident unavailable</Strong><Button label="Go back" onPress={back}/></View>;
  }
  return <Incident key={account+':'+id} id={id} storage={directoryKey(account)+'.sos'}/>;
}

function Incident({id,storage}:{id:string;storage:string}) {
  const {api,profileName} = useSession();
  const demo = id==='demo';
  const [data,setData] = useState<WorkIncident>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [panel,show] = useState<Panel>();
  const nearby = panel==='nearby';
  const [note,setNote] = useState('');
  const scroll = useRef<ScrollView>(null);
  const sequence = useRef(0);
  const writing = useRef(false);
  const opened = useRef(false);
  const [now,setNow] = useState(Date.now);
  const [progress] = useState(()=>new Animated.Value(0));
  const ack = data?.updates.find(u=>u.kind==='ack');
  const responding = !!ack;
  const {width,height} = useWindowDimensions();
  const {top,bottom} = useSafeAreaInsets();
  const pad = width<360 ? 14 : 22;
  const head = Math.max(16,top+6);
  const [identityHeight,setIdentityHeight] = useState(144);
  const refresh = useCallback(async () => {
    if (!api || writing.current) return;
    const seq = ++sequence.current;
    try {
      const next = demo ? await sample(storage) : await api.workIncident(id,nearby);
      if (seq!==sequence.current) return;
      if (!opened.current) {
        progress.setValue(next.updates.some(u=>u.kind==='ack')?1:0);
        opened.current=true;
      }
      setData(next);
      setNow(Date.now());
      setError('');
    } catch (e) {
      if (seq!==sequence.current) return;
      if (!demo && e instanceof ApiError && [401,403,404].includes(e.status ?? 0)) {
        setData(undefined);
        router.replace({pathname:'/sos-alert/[id]',params:{id}});
        return;
      }
      setError('Couldn’t refresh the incident. Check your connection.');
    }
  },[api,demo,id,storage,progress,nearby]);
  useFocusEffect(useCallback(()=>{
    void refresh();
    const timer = setInterval(()=>{
      if (AppState.currentState==='active') {
        setNow(Date.now());
        if (!demo) void refresh();
      }
    },demo?30000:10000);
    const listener = AppState.addEventListener('change',state=>{if(state==='active') void refresh();});
    return ()=>{sequence.current++; clearInterval(timer);listener.remove();};
  },[refresh,demo]));
  useEffect(()=>{
    if (!opened.current) return;
    scroll.current?.scrollTo({y:0,animated:false});
    const anim = Animated.timing(progress,{toValue:responding?1:0,duration:350,useNativeDriver:false});
    anim.start();
    return ()=>anim.stop();
  },[progress,responding]);
  async function change(kind:'ack'|'note'|'reset') {
    if (!data || !api || writing.current) return;
    writing.current=true;
    sequence.current++;
    setBusy(true);
    setError('');
    try {
      if (demo) {
        if (kind==='reset') {
          if (Platform.OS==='web') localStorage.removeItem(storage);
          else await SecureStore.deleteItemAsync(storage);
          back();
          return;
        }
        else {
          const update = {kind,body:kind==='note'?note.trim():'',created_at:new Date().toISOString()};
          const next = {...data,updates:[update,...data.updates]};
          await save(storage,next);
          setData(next);
        }
      } else if (kind!=='reset') {
        await api.respondToIncident(id,kind,kind==='note'?note.trim():undefined);
        setData(await api.workIncident(id));
      }
      setNow(Date.now());
      setNote('');
      show(undefined);
    } catch {
      setError('Couldn’t confirm your update. Refresh before retrying.');
    } finally {
      writing.current=false;
      setBusy(false);
    }
  }
  if (!data) return <View style={s.center}><Quiet>{error || 'Opening incident…'}</Quiet>
    {!!error && <Button label="Retry" onPress={refresh}/>}<Button label="Back" variant="link" onPress={back}/></View>;
  const {incident:i,name} = data;
  const first = name.split(' ')[0];
  const point = i.location;
  const role = demo?'Operations Executive · Demo':'Team member';
  const minutes = Math.max(0,Math.floor((now-Date.parse(i.started_at))/60000));
  const ago = minutes<1?'just now':minutes<60?minutes+' min ago':'at '+clock(i.started_at);
  const stamp = (iso:string) => {
    const date = new Date(iso);
    return now-date.getTime()<86400000 ? clock(iso) :
      date.toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'Asia/Kolkata'})+' '+clock(iso);
  };
  const events = [
    ...data.updates.map(u=>({text:u.kind==='ack'?'You acknowledged the SOS':u.body,time:u.created_at})),
    ...(demo?[{text:'Alert sent to 2 contacts',time:i.started_at}]:[]),
    {text:first+' raised SOS',time:i.started_at,raised:true},
  ];
  const timeline = (all=false)=>events.slice(0,all?undefined:3).map((e,index)=>
    <View key={index} style={[s.line,{minHeight:33,alignItems:'flex-start',paddingVertical:6}]}>
      <View style={[s.dot,{backgroundColor:'raised' in e?red:color.violet}]}/>
      <Text maxFontSizeMultiplier={1.2} numberOfLines={all?undefined:2} style={s.event}>{e.text}</Text>
      <Quiet style={{fontSize:12}}>{clock(e.time)}</Quiet>
    </View>);
  const open = async (url:string)=>{
    try {await Linking.openURL(url);} catch {setError('Couldn’t open this link on your device.');}
  };
  const mix = (a:number,b:number)=>progress.interpolate({inputRange:[0,1],outputRange:[a,b]});
  const detail = (key:Panel,icon:IconName,label:string,sub?:string)=>
    <Pressable accessibilityRole="button" onPress={()=>show(key)} style={[s.line,s.row,{minHeight:responding?48:68}]}>
      <Icon name={icon} tint={color.violet} size={18}/>
      <View style={{flex:1}}><Strong style={{fontSize:14}}>{label}</Strong>
        {!!sub && <Quiet style={{fontSize:13}}>{sub}</Quiet>}</View>
      <Icon name="chevron-forward" size={15} tint={color.muted}/>
    </Pressable>;
  const contact = (label:string,icon:IconName,action?:()=>void,call=false)=>{
    const tint = !action?color.muted:call && responding?'white':color.violet;
    return <Pressable accessibilityRole="button" disabled={!action} onPress={action}
      style={[s.contact,!action?s.disabled:call && {backgroundColor:responding?color.violet:color.lilac,borderWidth:0}]}>
      <Icon name={icon} size={16} tint={tint}/><Strong style={{color:tint,fontSize:width<360?11:13,flexShrink:1}}>{label}</Strong>
    </Pressable>;
  };
  if (i.status!=='active') return <View style={s.center}>
    <Icon name="checkmark-circle" tint="#16735F" size={46}/><Text maxFontSizeMultiplier={1.1} style={s.title}>SOS ended</Text>
    <Quiet>{name} ended the SOS {i.resolved_at && clock(i.resolved_at)}</Quiet>
    <Button label="Back to Inbox" onPress={()=>router.replace('/inbox')}/>
  </View>;
  return <View style={{flex:1,backgroundColor:color.paper}}>
    <ScrollView ref={scroll} showsVerticalScrollIndicator={false}>
      <Animated.View style={{height:mix(0,head+64+identityHeight),overflow:'hidden',opacity:progress}}>
        <View onLayout={e=>setIdentityHeight(e.nativeEvent.layout.height)} style={{position:'absolute',top:head+64,left:pad,right:pad,paddingBottom:16}}>
          <View style={s.line}><Avatar name={first} size={58}/><View style={{flex:1}}>
            <Text maxFontSizeMultiplier={1.1} style={[s.title,{fontSize:29}]}>{name}</Text><Quiet style={s.small}>{role}</Quiet>
          </View></View>
          <View style={[s.line,s.ack]}>
            <Icon name="person-circle-outline" tint={color.violet} size={19}/>
            <View style={{flex:1}}><Strong style={{color:color.violet,fontSize:14}}>You’re responding</Strong>
              <Quiet style={{fontSize:12}}>{profileName || 'You'} · Acknowledged at {ack && clock(ack.created_at)}</Quiet>
            </View>
          </View>
        </View>
      </Animated.View>
      <Animated.View style={[s.map,{height:mix(Math.max(265,Math.min(355,height*.373)),143),marginHorizontal:mix(0,pad),borderRadius:mix(0,21)}]}>
        {demo ? <>
          <Svg width="100%" height="100%" viewBox="0 0 390 290" preserveAspectRatio="xMidYMid slice" aria-hidden>
            <Path fill="#d8e6d8" d="M0 50L93 48 97 103 0 110ZM213 174L310 135 310 255 218 268Z"/>
            <Path d="M-10 241 Q140 173 262 210 T410 155" stroke="#d5cdf1" strokeWidth={28} fill="none"/>
            <Path d={roads.join(' ')} stroke="white" strokeWidth={6} fill="none"/>
            <Path d="M61 199 Q90 191 102 195 L98 140 Q132 150 195 145" stroke={color.violet} strokeWidth={6} fill="none" strokeLinejoin="round"/>
            <Path d="M195 145 Q267 148 296 104L328 96" stroke="#9c84fc" strokeDasharray="1 10" strokeLinecap="round" strokeWidth={6} fill="none"/>
            {[36,24,10].map(r=><Circle key={r} cx={195} cy={145} r={r} fill={red} fillOpacity={r===10?1:.14} stroke={r===10?'white':'none'} strokeWidth={4}/>)}
          </Svg>
          <Text maxFontSizeMultiplier={1.2} style={s.sector}>SECTOR 49</Text>
          <Animated.View style={[s.marker,{opacity:mix(1,0)}]}><Avatar name={first} size={48}/></Animated.View>
        </> : point ? Platform.OS==='web' ? <Strong>{point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}</Strong> :
          <View style={{width:'100%'}}><PreviewMap points={[[point.longitude,point.latitude]]}/></View>
          : <Strong>Location unavailable</Strong>}
        {point && <Animated.View style={{position:'absolute',right:12,top:mix(head+55,8)}}>
          <Pressable accessibilityRole="button" onPress={()=>show('nearby')} style={s.nearby}>
            <Icon name="locate-outline" size={16} tint={color.violet}/>
            <Strong style={{fontSize:13,color:color.violet}}>Nearby help</Strong>
          </Pressable>
        </Animated.View>}
        {point && <Animated.View style={[s.between,{position:'absolute',left:12,right:12,bottom:mix(46,8)}]}>
          <View style={s.stamp}><Strong style={{fontSize:width<360?10:12}}>Last known location · {stamp(point.captured_at)}</Strong></View>
          <Pressable accessibilityRole="button" accessibilityLabel="Directions to last known location" style={s.round}
            onPress={()=>open('https://www.google.com/maps/dir/?api=1&destination='+point.latitude+','+point.longitude)}>
            <Icon name="directions-outline" tint={color.violet} size={18}/>
          </Pressable>
        </Animated.View>}
      </Animated.View>
      <View style={[s.between,{position:'absolute',top:head,left:pad,right:pad}]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" style={s.round} onPress={back}><Icon name="chevron-back" size={17}/></Pressable>
        <View style={s.badge}><Strong style={{color:'white',fontSize:12,letterSpacing:.6}}>●  SOS ACTIVE</Strong></View>
      </View>
      <Animated.View style={{marginTop:mix(-32,0),borderRadius:30,backgroundColor:color.paper,paddingHorizontal:pad,paddingBottom:8}}>
        {!responding && <View style={{paddingTop:21,paddingBottom:4}}>
          <View style={s.between}><Strong style={{color:red,fontSize:14}}>SOS raised {ago}</Strong>
            {demo && <View style={s.line}><Icon name="battery-outline" size={18} tint={color.muted}/><Quiet style={s.small}>34%</Quiet></View>}
          </View>
          <Text maxFontSizeMultiplier={1.1} style={s.title}>{first} needs help.</Text><Quiet style={s.small}>{name} · {role}</Quiet>
        </View>}
        <View style={[s.line,{marginTop:16,marginBottom:10,gap:8}]}>
          {contact('Call '+first,'call-outline',i.sender_phone?()=>open('tel:'+i.sender_phone):undefined,true)}
          {contact('Message','message-outline',()=>router.push({pathname:'/inbox',params:{workShift:data.shift,workThread:data.thread}}))}
          {contact('Walkie','radio-wave')}
        </View>
        {!i.sender_phone && <Quiet style={s.small}>Phone number unavailable. You can still message {first}.</Quiet>}
        {!!data.journey && detail('journey','route-outline',demo&&!responding?'Office to Home':'Journey details',demo&&!responding?'Cab · HR 26 AB 4217':undefined)}
        {demo && detail('medical','add', 'Medical info', responding ? undefined : 'Allergies, conditions and medication')}
        {demo && detail('contacts','people-outline',responding?'Emergency contacts · 2':'Emergency contacts',responding?undefined:'2 contacts available')}
        {responding ? <>
          <Pressable accessibilityRole="button" style={[s.between,{minHeight:47}]} onPress={()=>show('timeline')}>
            <Strong style={{fontSize:15}}>Incident timeline</Strong><Strong style={{fontSize:13,color:color.violet}}>View all</Strong>
          </Pressable>
          {timeline()}
        </> : detail('timeline','time-outline','Incident timeline')}
      </Animated.View>
    </ScrollView>
    <View style={[s.footer,{paddingHorizontal:pad,paddingBottom:Math.max(bottom,6)}]}>
      {!!error && <Pressable onPress={refresh}><Strong style={{fontSize:13,color:red}}>{error} Tap to retry.</Strong></Pressable>}
      <Pressable accessibilityRole="button" disabled={busy} style={s.primary} onPress={()=>responding?show('escalate'):change('ack')}>
        <Strong style={{color:'white'}}>{busy?'Saving…':responding?'Escalate assistance':'I’m responding'}</Strong>
        <Icon name="arrow-forward" tint="white" size={20}/>
      </Pressable>
      <Pressable accessibilityRole="button" style={s.link} onPress={()=>show(responding?'note':'escalate')}>
        <Strong style={{color:red,fontSize:14}}>{responding?'Record an update':'Escalate assistance'}</Strong>
      </Pressable>
    </View>
    <Modal visible={!!panel} animationType="slide" transparent onRequestClose={()=>show(undefined)}>
      <KeyboardAvoidingView behavior="padding" style={{flex:1,justifyContent:'flex-end'}}>
        <Pressable accessibilityLabel="Dismiss" style={[StyleSheet.absoluteFill,{backgroundColor:'#20102F66'}]} onPress={()=>show(undefined)}/>
        <View style={[s.panel,{paddingBottom:bottom+20}]}>
          <View style={s.between}><Text maxFontSizeMultiplier={1.1} style={[s.title,{fontSize:25}]}>{panel && titles[panel]}</Text>
            <Pressable accessibilityLabel="Close" style={s.round} onPress={()=>show(undefined)}><Strong>×</Strong></Pressable></View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:10}}>
            {demo && <Quiet style={s.small}>Demo · Sector 49, Gurgaon</Quiet>}
            {nearby && !point && <Quiet>Location unavailable.</Quiet>}
            {nearby && point && <IncidentHelp now={now} data={data} demo={demo} stamp={stamp} open={open} failed={!!error}
              message={thread=>{show(undefined);router.push({pathname:'/inbox',params:{workShift:data.shift,workThread:thread}});}}/>}
            {panel==='timeline' && <>{timeline(true)}
              {demo && <Button label="End SOS demo" variant="link" disabled={busy} onPress={()=>change('reset')}/>}</>}
            {panel==='journey' && (demo?<><Strong>Office to Home</Strong><Quiet>Cab · HR 26 AB 4217</Quiet>
              <Quiet>Last known location · {clock(i.started_at)}</Quiet></>:
              <Button label="Open shared journey" onPress={()=>{show(undefined);router.push({pathname:'/journey/[id]',params:{id:data.journey!}});}}/>)}
            {panel==='medical' && demo && <>
              <View style={s.medicalIntro}>
                <Avatar name={first} size={44}/>
                <View style={{flex:1}}>
                  <Strong>{name}</Strong>
                  <Quiet style={s.small}>Sample medical details · Demo</Quiet>
                </View>
              </View>
              <View style={s.medicalCard}>
                <View style={s.medicalRow}><View style={s.medicalIcon}><Icon name="add" tint={color.violet} size={18}/></View>
                  <View style={{flex:1}}><Quiet style={s.small}>Blood type</Quiet><Strong>O positive (O+)</Strong></View></View>
                <View style={s.medicalRow}><View style={s.medicalIcon}><Icon name="warning-outline" tint={color.violet} size={18}/></View>
                  <View style={{flex:1}}><Quiet style={s.small}>Allergies</Quiet><Strong>Penicillin</Strong></View></View>
                <View style={s.medicalRow}><View style={s.medicalIcon}><Icon name="time-outline" tint={color.violet} size={18}/></View>
                  <View style={{flex:1}}><Quiet style={s.small}>Medical conditions</Quiet><Strong>Asthma</Strong></View></View>
                <View style={[s.medicalRow,{borderBottomWidth:0}]}><View style={s.medicalIcon}><Icon name="briefcase-outline" tint={color.violet} size={18}/></View>
                  <View style={{flex:1}}><Quiet style={s.small}>Medication</Quiet><Strong>Salbutamol inhaler</Strong></View></View>
              </View>
              <Quiet style={s.small}>Fictional information for the SOS demo.</Quiet>
            </>}
            {panel==='contacts' && demo && ['Riya','Dev'].map(person=><View style={s.line} key={person}><Avatar name={person}/><Strong>{person} · Alert sent</Strong></View>)}
            {panel==='escalate' && <>
              <Strong>{name}</Strong>
              <Quiet>{point?'Last known location · '+stamp(point.captured_at)+'\n'+point.latitude+', '+point.longitude:'Location unavailable'}</Quiet>
              <Quiet>Opening the dialler won’t send a location or place a call automatically.</Quiet>
              <Button label={demo?'Open dialler · 112 (real number)':'Call 112'} onPress={()=>open('tel:112')}/>
              {demo && <Quiet style={s.small}>This opens your phone’s real dialler. Do not call during a demo.</Quiet>}
            </>}
            {panel==='note' && <>
              <Quiet>{demo?'Saved on this device.':'Private to your manager account.'}</Quiet>
              <TextInput style={s.input} placeholder="What happened?" multiline maxLength={500} value={note} onChangeText={setNote}/>
              <Button label="Save update" disabled={busy||!note.trim()} onPress={()=>change('note')}/>
            </>}
            {!!error && <Quiet style={{color:red}}>{error}</Quiet>}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  </View>;
}

const s = StyleSheet.create({
  center:{flex:1,alignItems:'center',justifyContent:'center',padding: scale(24),gap: scale(18),backgroundColor:color.paper},
  line:{flexDirection:'row',alignItems:'center',gap: scale(11)},
  between:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  row:{borderBottomWidth:1,borderColor:color.line},
  title:{fontFamily:'PlayfairDisplay_700Bold',fontSize: sf(34),color:color.ink,letterSpacing:-1.3,marginVertical: scale(4)},
  small:{fontSize: sf(13),lineHeight: sf(19)},
  ack:{backgroundColor:color.lilac,padding: scale(13),borderRadius: scale(16),marginTop: scale(14)},
  map:{backgroundColor:'#EFEAFA',alignItems:'center',justifyContent:'center',overflow:'hidden'},
  sector:{position:'absolute',top:'29%',left:'8%',fontSize: sf(10),letterSpacing:1,color:color.muted},
  marker:{position:'absolute',padding:2,borderRadius: scale(33),borderColor:red,borderWidth:3,backgroundColor:'white'},
  nearby:{backgroundColor:'white',flexDirection:'row',alignItems:'center',gap: scale(5),paddingHorizontal: scale(12),minHeight: scale(44),borderRadius: scale(23),boxShadow:'0 3px 12px #24153c20'},
  stamp:{backgroundColor:'white',paddingHorizontal: scale(10),paddingVertical: scale(6),borderRadius: scale(25),flexShrink:1},
  round:{backgroundColor:'white',width: scale(44),height: scale(44),borderRadius: scale(22),alignItems:'center',justifyContent:'center',boxShadow:'0 3px 12px #24153c14'},
  badge:{backgroundColor:red,paddingHorizontal: scale(15),paddingVertical: scale(9),borderRadius: scale(24)},
  contact:{flex:1,minHeight: scale(50),gap: scale(5),backgroundColor:'white',borderWidth:1,borderColor:color.line,borderRadius: scale(16),flexDirection:'row',alignItems:'center',justifyContent:'center'},
  disabled:{backgroundColor:color.paper,borderStyle:'dashed'},
  dot:{width: scale(9),height: scale(9),borderRadius: scale(5),marginTop: scale(5)},
  event:{flex:1,color:color.ink,fontSize: sf(14),lineHeight: sf(20)},
  footer:{borderTopWidth:1,borderColor:color.line,paddingTop: scale(12),gap:2},
  primary:{minHeight: scale(54),flexDirection:'row',gap: scale(8),alignItems:'center',justifyContent:'center',backgroundColor:red,borderRadius: scale(17)},
  link:{minHeight: scale(44),alignItems:'center',justifyContent:'center'},
  panel:{backgroundColor:color.paper,padding: scale(21),borderTopLeftRadius: scale(28),borderTopRightRadius: scale(28),maxHeight:'85%',gap: scale(14)},
  medicalIntro:{flexDirection:'row',alignItems:'center',gap: scale(11),backgroundColor:'#F1EBFA',borderRadius: scale(16),padding: scale(12)},
  medicalCard:{backgroundColor:'white',borderWidth:1,borderColor:color.line,borderRadius: scale(17),paddingHorizontal: scale(12)},
  medicalRow:{flexDirection:'row',alignItems:'center',gap: scale(10),minHeight: scale(67),borderBottomWidth:StyleSheet.hairlineWidth,borderColor:color.line,paddingVertical: scale(8)},
  medicalIcon:{width: scale(36),height: scale(36),borderRadius: scale(18),backgroundColor:color.lilac,alignItems:'center',justifyContent:'center'},
  input:{minHeight: scale(110),borderRadius: scale(15),backgroundColor:'white',padding: scale(14),color:color.ink,borderColor:color.line,borderWidth:1,textAlignVertical:'top'},
});
