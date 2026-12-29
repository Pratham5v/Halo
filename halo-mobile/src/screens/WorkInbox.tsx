import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, Button, color, Icon, Notice, Page, Quiet, Row, Strong } from '../components/ui';
import { ApiError } from '../api';
import { useAction, useSession } from '../session';
import { clock } from '../shift-report';
import { demoFeeds, eventNames, newest, saveDemo, type WorkEvent, type WorkFeed } from '../work-inbox';
import { useWorkMode } from '../work-mode';
import { profileRoute, shifts } from '../work-roster';

import { s as scale, sf } from '../layout';
const tabs = ['Alerts','Messages','Activity'] as const;
const team = 'team';
const isDemo = (feed:WorkFeed) => feed.id.startsWith('demo-');
const shiftOf = (feed:WorkFeed) => shifts[Number(feed.id.slice(5))];

export function WorkInbox({ initialShift = '', initialThread = '', onClose }: {
  initialShift?: string; initialThread?: string; onClose?: () => void;
} = {}) {
  const { api, account, employee, data, profileAvatar } = useSession();
  const { complete, ready, checking, acknowledge, mayaSafe } = useWorkMode();
  const { workContact, workShift, workThread } = useLocalSearchParams<{workContact?:string; workShift?:string; workThread?:string}>();
  const [tab,setTab] = useState<typeof tabs[number]>(employee?'Messages':'Alerts');
  const [choice,setChoice] = useState(initialShift);
  const [picker,setPicker] = useState(false);
  const [thread,setThread] = useState(initialThread);
  const [feeds,setFeeds] = useState<WorkFeed[]>([]);
  const [loaded,setLoaded] = useState(false);
  const [problem,setProblem] = useState('');
  const [refreshing,setRefreshing] = useState(false);
  const [query,setQuery] = useState('');
  const serial = useRef(0);
  const last = useRef({ key:'', time:0 });
  const pending = useRef(0);
  const openShift = thread && !choice.startsWith('demo-') ? choice : '';
  const target = openShift ? thread : '';
  const reload = useCallback(async (reason: 'force'|'focus'|'poll' = 'force') => {
    if (!api || !account || !ready) return;
    const key = openShift + '/' + target;
    const cached = reason === 'focus' && last.current.key === key && Date.now() - last.current.time < 8000;
    if (reason === 'poll' && pending.current) return;
    const seq = ++serial.current;
    pending.current = seq;
    const [real,demo] = await Promise.allSettled([
      cached ? Promise.resolve(null) : api.workInbox(openShift,target),
      employee ? Promise.resolve([]) : reason === 'poll' ? Promise.resolve(null) : demoFeeds(account,complete,checking,mayaSafe),
    ]);
    if (seq !== serial.current) return;
    pending.current = 0;
    setLoaded(true);
    const denied = real.status === 'rejected' && real.reason instanceof ApiError && [401,403].includes(real.reason.status ?? 0);
    if (real.status === 'fulfilled' && real.value) last.current = {key,time:Date.now()};
    if (real.status === 'rejected') last.current.time = 0;
    setFeeds(previous => {
      const assigned = real.status === 'fulfilled' ? real.value : null;
      const samples = demo.status === 'fulfilled' ? demo.value : null;
      const next = employee ? (assigned ?? (denied?[]:previous)).filter(f=>!f.manager) : [...(assigned ?? (denied ? [] : previous.filter(f => !isDemo(f)))),
        ...(samples ?? previous.filter(isDemo))];
      return JSON.stringify(next) === JSON.stringify(previous) ? previous : next;
    });
    setProblem(previous => {
      if (real.status === 'rejected') return 'Work updates unavailable. Saved updates may be out of date.';
      if (demo.status === 'rejected') return 'Could not load demo shifts.';
      return demo.value === null && previous === 'Could not load demo shifts.' ? previous : '';
    });
  },[account,api,ready,complete,checking,mayaSafe,openShift,target,employee]);
  useFocusEffect(useCallback(() => {
    void reload('focus');
    const tick = setInterval(() => { if (AppState.currentState === 'active') void reload('poll'); },15000);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void reload('focus'); });
    return () => { serial.current++; pending.current=0; clearInterval(tick); listener.remove(); };
  },[reload]));
  useFocusEffect(useCallback(() => {
    if (workShift && !workThread && !employee) {
      setChoice(workShift);
      setThread('');
      setTab('Alerts');
      router.setParams({workShift:undefined});
      return;
    }
    if (workShift && workThread) {
      router.setParams({workShift:undefined,workThread:undefined});
      router.push({ pathname: '/work-conversation', params: { shiftId: workShift, threadId: workThread } });
      return;
    }
    if (!workContact) return;
    router.setParams({workContact:undefined});
    router.push({ pathname: '/work-conversation', params: { shiftId: 'demo-0', threadId: 'person-' + workContact } });
  },[workContact,workShift,workThread,employee]));
  const feed = feeds.find(f => f.id === choice) ?? (!choice ?
    (employee ? feeds.find(f=>f.id===data?.shift?.id) : feeds.find(f=>f.alerts.some(e=>e.incident)) ??
      feeds.find(f=>!isDemo(f) && (f.messages.length || f.activity.length)) ?? feeds.find(isDemo)) ?? feeds[0] : undefined);
  const events = useMemo(() => feed ? [...feed.activity].sort((a,b) => newest(a,b) || Number(!!b.report)-Number(!!a.report)) : [], [feed]);
  const previews = useMemo(() => new Map(feed?.messages.map(m => [m.thread,m])), [feed]);
  const chat = (id:string) => {
    if (!feed) return;
    router.push({ pathname: '/work-conversation', params: { shiftId: feed.id, threadId: id } });
  };
  const close = useCallback(() => {
    if (onClose) onClose();
    else setThread('');
  },[onClose]);
  if (initialThread && !feed) {
    return <Page onBack={close}><Quiet>{problem || 'Loading conversation...'}</Quiet></Page>;
  }
  if (feed && thread && (thread === team || feed.contacts.some(c => c.id === thread))) {
    return <Conversation key={feed.id + thread} feed={feed} thread={thread} close={close} reload={reload} problem={problem}/>;
  }
  const sample = feed && isDemo(feed);
  const avatar = (name:string) => <Avatar name={employee && name==='You'?data?.me.first_name:name.split(' ')[0]} portrait={employee && name==='You'?profileAvatar ?? undefined:undefined} size={39}/>;

  function open(e:WorkEvent) {
    if (!feed) return;
    if (employee && e.incident) {
      if (feed.alerts.some(alert=>alert.incident===e.incident)) router.push('/sos');
      else router.navigate('/circles');
      return;
    }
    if (e.report) router.push({pathname:'/shift-report',params:{id:e.report}});
    else if (feed.manager && e.incident && e.kind === 'sos_raised') {
      last.current.time = 0;
      router.push({pathname:'/work-sos',params:{id:e.incident}});
    }
    else if (e.incident) router.push({pathname:'/sos-alert/[id]',params:{id:e.incident}});
    else if (sample && complete) router.push(profileRoute(e.name));
    else if (sample) router.push({pathname:'/work-journey',params:{employee:e.name}});
    else if (e.journey) router.push({pathname:'/journey/[id]',params:{id:e.journey}});
  }
  const latest = (id:string) => previews.get(id);
  const external = feeds.filter(f => !isDemo(f) && f.id !== feed?.id && f.alerts.length);
  return <Page headerTitle="Inbox" refreshing={refreshing}
    onRefresh={() => {setRefreshing(true); void reload().finally(() => setRefreshing(false));}}>
    <View>
      <Pressable accessibilityRole="button" accessibilityLabel="Choose shift" accessibilityState={{expanded:picker}}
        onPress={() => setPicker(!picker)} style={s.selector}>
        <Quiet style={{flexShrink:1}}>{feed ? feed.label + (sample ? ' · Demo' : ' · ' + feed.day) : 'Choose shift'}</Quiet>
        <Icon name="chevron-down" size={15} tint={color.violet}/>
      </Pressable>
    </View>
    {picker && <View style={s.card}>{feeds.map(f => <Row key={f.id} title={f.label}
      detail={(isDemo(f) ? 'Demo' : f.day) + ' · ' + f.alerts.length + ' open'}
      selected={feed?.id === f.id} onPress={() => {setChoice(f.id);setPicker(false);setQuery('');setThread('');}}/>)}</View>}
    <View style={s.tabs} accessibilityRole="tablist">{tabs.map(t => <Pressable accessibilityRole="tab" key={t}
      accessibilityState={{selected:t===tab}} onPress={() => {setPicker(false);setTab(t);}}
      style={[s.tab,t===tab && s.active]}>
      <Strong style={{color:t===tab ? color.violet : color.muted,fontSize:13}}>{t}</Strong>
      {t==='Alerts' && !!feed?.alerts.length && <View style={s.dot}/>}
    </Pressable>)}</View>
    {!!problem && <Notice text={problem} onRetry={() => void reload()}/>}
    {!feed && !problem && <Quiet>{feeds.length ? 'Select a shift to continue.' : employee && loaded ? 'No assigned shifts yet.' : 'Loading shifts…'}</Quiet>}
    {tab==='Alerts' && external.map(f => <Row key={f.id} title={f.label} detail={f.alerts.length + ' open alerts · ' + f.day} onPress={() => {setChoice(f.id);setThread('');setQuery('');}}/>)}
    {feed && tab==='Alerts' && <>
      {feed.commutes?.map(t=><Row key={t.journey} title={t.name} detail={'Travelling · ETA '+clock(t.due)}
        leading={avatar(t.name)} onPress={()=>router.push({pathname:'/journey/[id]',params:{id:t.journey}})}/>)}
      {feed.alerts.length ? <>
        <Strong>Needs attention · {feed.alerts.length}</Strong>
        {[...feed.alerts].sort((a,b) => Number(!!b.incident)-Number(!!a.incident) || newest(a,b)).map(e => {
          const sos = !!e.incident;
          return <View key={e.incident ?? e.journey} style={[s.card,sos && s.urgent]}>
            <View style={s.line}>{avatar(e.name)}<View style={s.flex}>
              <Strong style={{color:sos?'white':color.ink,fontSize:17}}>{e.name}</Strong>
              <Strong style={{color:sos?'white':color.red,fontSize:13}}>{sos?(e.responding?(employee?'Manager responding':'SOS active · You’re responding'):'SOS active'):'Missed check-in'}</Strong>
            </View><Quiet style={{color:sos?'white':color.muted}}>{clock(e.at)}</Quiet></View>
            {!!e.due && <Quiet>Expected {clock(e.due)}{sample ? ' · Location 8:06 PM' : ''}</Quiet>}
            <Button label={sos?'Open SOS':'View journey'} variant={sos?'secondary':'primary'} style={sos?{backgroundColor:'white',borderWidth:0}:undefined} onPress={() => open(e)}/>
            {sample && !sos && <View style={s.split}>
              <Button variant="link" label={checking?'You’re checking':'I’m checking'} disabled={checking} onPress={acknowledge}/>
              <Button variant="link" label="Message" onPress={() => {chat('person-'+e.name);}}/>
            </View>}
            {sample && !sos && feed.id==='demo-0' && e.name==='Maya Rao' &&
              <Button variant="secondary" label="Simulate SOS" onPress={() => router.push({pathname:'/work-sos',params:{id:'demo'}})}/>}
          </View>;
        })}
      </> : problem && !sample ? <Quiet>Current alert status unavailable.</Quiet> : <View style={s.card}><Icon name="checkmark-circle" tint="#16735F" size={32}/>
        <Strong>No open alerts for this shift</Strong>
        <Quiet>{events.some(e => e.report) ? 'All expected travellers confirmed arrival.' : 'Missed check-ins and shared SOS alerts appear here.'}</Quiet>
        {events.some(e => e.report) && <Button label="View shift summary" onPress={() => open(events.find(e => e.report)!)}/>}
      </View>}
      <View style={s.split}><Strong>Latest activity</Strong><Button label="View all" variant="link" onPress={() => setTab('Activity')}/></View>
    </>}
    {feed && tab!=='Messages' && <View>
      {tab==='Activity' && <Quiet>{feed.day} · Times in IST</Quiet>}
      {!events.length && <Quiet>No shift updates yet.</Quiet>}
      {events.slice(0,tab==='Alerts'?3:events.length).map((e,i) => {
        const urgent = e.kind==='overdue' || e.kind==='sos_raised';
        const safe = e.kind==='arrived' || e.kind==='sos_resolved' || !!e.report;
        const tint = urgent ? '#A32C1B' : safe ? '#136654' : color.muted;
        return <Pressable key={i} accessibilityRole="button" onPress={() => open(e)} style={[s.line,s.person]}>
          {e.report ? <Icon name="book-outline" tint={color.violet} /> : avatar(e.name)}
          <View style={s.flex}>
            <Strong>{e.report?'Shift complete':e.name}</Strong>
            <Text maxFontSizeMultiplier={1.2} style={[s.preview,{color:tint},(urgent || safe) && {fontFamily:'DMSans_700Bold'}]}>
              {e.report?'View arrival report':eventNames[e.kind] ?? 'Journey update'}
            </Text>
          </View>
          <Quiet style={{fontSize:12}}>{clock(e.at)}</Quiet>
        </Pressable>;
      })}
    </View>}
    {feed && tab==='Messages' && <>
      <Pressable accessibilityRole="button" onPress={() => chat(team)} style={[s.card,s.line]}>
        <Icon name="radio-wave" tint={color.violet} size={24}/>
        <View style={s.flex}><Strong>Team announcements</Strong>
          <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={s.preview}>{latest(team)?.body ?? (feed.manager?'Post to this shift':'Updates from your manager')}</Text>
        </View><Icon name="chevron-forward" size={16}/>
      </Pressable>
      <Strong>{feed.manager?'Team conversations':'Manager conversation'}</Strong>
      {feed.contacts.length > 4 && <TextInput style={s.input} placeholder="Find a teammate" accessibilityLabel="Find a teammate" placeholderTextColor={color.muted} value={query} onChangeText={setQuery}/>}
      <View>{feed.contacts.filter(c => c.name.toLowerCase().includes(query.trim().toLowerCase())).sort((a,b) =>
        Date.parse(latest(b.id)?.at ?? '1970-01-01') - Date.parse(latest(a.id)?.at ?? '1970-01-01')).map(c => {
        const msg=latest(c.id);
        return <Pressable key={c.id} accessibilityRole="button" onPress={() => chat(c.id)} style={[s.line,s.person]}>
          {avatar(c.name)}<View style={s.flex}><Strong>{c.name}</Strong>
            <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={s.preview}>{msg ? (msg.mine?'You · ':'')+msg.body : 'Start conversation'}</Text>
          </View>{msg ? <Quiet style={{fontSize:12}}>{clock(msg.at)}</Quiet>:<Icon name="chevron-forward" size={15} tint={color.muted}/>}
        </Pressable>;
      })}
      {!feed.contacts.some(c => c.name.toLowerCase().includes(query.trim().toLowerCase())) && <Quiet>No matching teammates.</Quiet>}
      </View>
    </>}
  </Page>;
}

function Conversation({feed,thread,close,reload,problem}:{problem:string;feed:WorkFeed;thread:string;close:()=>void;reload:()=>Promise<void>}) {
  const {api,account} = useSession();
  const [body,setBody] = useState('');
  const action = useAction();
  const scroll = useRef<ScrollView>(null);
  const broadcast = thread===team;
  const name = broadcast?'Team announcements':feed.contacts.find(c => c.id===thread)!.name;
  const messages = feed.messages.filter(m => m.thread===thread);
  const sample = isDemo(feed);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const listener = BackHandler.addEventListener('hardwareBackPress',() => {close();return true;});
    return () => listener.remove();
  },[close]);
  function send() {
    const text=body.trim();
    if (!text || !api || !account) return;
    void action.run(async () => {
      if (sample) await saveDemo(account,feed,{thread,body:text,mine:true,at:new Date().toISOString()});
      else await api.sendWorkMessage(feed.id,thread,text);
      setBody('');
      await reload();
    });
  }
  return <SafeAreaView edges={['top']} style={s.page}>
    <KeyboardAvoidingView style={s.flex} behavior="padding">
      <View style={s.line}>
        <Pressable style={s.back} accessibilityRole="button" accessibilityLabel="Back to messages" onPress={close}><Icon name="chevron-back"/></Pressable>
        <View style={s.flex}><Strong>{name}</Strong><Quiet style={{fontSize:12}}>{feed.label}</Quiet></View>
        {sample && !broadcast && <Pressable accessibilityLabel="Open employee profile" accessibilityRole="button"
          onPress={() => router.push(profileRoute(name,shiftOf(feed)))}><Avatar name={name.split(' ')[0]} size={44}/></Pressable>}
      </View>
      <Quiet style={{marginVertical:12,fontSize:13}}>{sample?'Demo · Messages stay on this device.':broadcast?'Visible to the entire shift.':'Private conversation with your shift contact.'}</Quiet>
      <ScrollView ref={scroll} contentContainerStyle={{gap:12,paddingVertical:10}} onContentSizeChange={() => scroll.current?.scrollToEnd({animated:false})}>
        {!messages.length && <Quiet>{broadcast?'No announcements yet.':'No messages yet.'}</Quiet>}
        {messages.map((m,i) => <View key={i} style={[s.bubble,m.mine && s.mine]}>
          <Text maxFontSizeMultiplier={1.2} style={[s.text,m.mine && {color:'white'}]}>{m.body}</Text>
          <Quiet style={{color:m.mine?'#EEE8FF':color.muted,fontSize:11}}>{clock(m.at)}</Quiet>
        </View>)}
      </ScrollView>
      {!!problem && <Notice text={problem} onRetry={() => void reload()}/>}
      <Notice text={action.error}/>
      {(!broadcast || feed.manager) && <View style={{gap:8}}>
        <TextInput multiline maxLength={1000} editable={!action.busy} style={[s.input,{maxHeight:110}]} accessibilityLabel="Write message"
          value={body} onChangeText={setBody} placeholder={broadcast?'Write an announcement…':'Message '+name+'…'} placeholderTextColor={color.muted}/>
        <Button label={broadcast?'Post to shift':'Send message'} busy={action.busy} disabled={!body.trim()} onPress={send}/>
      </View>}
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

const s=StyleSheet.create({
  page:{flex:1,backgroundColor:color.paper,paddingHorizontal: scale(18),paddingVertical: scale(12)},
  selector:{minHeight: scale(44),flexDirection:'row',alignItems:'center',gap: scale(6)},
  tabs:{flexDirection:'row',padding: scale(3),borderRadius: scale(16),backgroundColor:'#EFEAF6'},
  tab:{flex:1,minHeight: scale(44),alignItems:'center',justifyContent:'center',gap: scale(5),flexDirection:'row',borderRadius: scale(13)},
  active:{backgroundColor:'white',boxShadow:'0 1px 4px #29104D16'},
  dot:{width: scale(7),height: scale(7),borderRadius: scale(4),backgroundColor:'#BB3923'},
  card:{backgroundColor:'white',borderWidth:1,borderColor:color.line,borderRadius: scale(20),padding: scale(16),gap: scale(12)},
  urgent:{backgroundColor:'#B8321F'},
  line:{flexDirection:'row',alignItems:'center',gap: scale(10)},
  split:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap'},
  flex:{flex:1,minWidth:0,gap:2},
  person:{minHeight: scale(70),borderBottomWidth:StyleSheet.hairlineWidth,borderColor:color.line},
  preview:{fontFamily:'DMSans_400Regular',fontSize: sf(13),color:color.muted},
  input:{fontFamily:'DMSans_400Regular',color:color.ink,fontSize: sf(15),minHeight: scale(48),backgroundColor:'white',borderRadius: scale(16),borderWidth:1,borderColor:color.line,padding: scale(12)},
  back:{width: scale(44),height: scale(44),alignItems:'center',justifyContent:'center'},
  bubble:{maxWidth:'85%',alignSelf:'flex-start',borderRadius: scale(18),borderBottomLeftRadius: scale(4),backgroundColor:'#EEE9F8',padding: scale(13),gap: scale(4)},
  mine:{alignSelf:'flex-end',borderBottomLeftRadius: scale(18),borderBottomRightRadius: scale(4),backgroundColor:color.violet},
  text:{fontFamily:'DMSans_400Regular',fontSize: sf(15),color:color.ink,lineHeight: sf(21)},
});
