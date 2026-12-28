import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SessionNotice } from '../components/SessionNotice';
import { Avatar, Button, color, Icon, Page, Quiet, Row, Section, Strong, Title } from '../components/ui';
import { useSession } from '../session';
import { clock } from '../shift-report';
import { eventNames, newest } from '../work-inbox';

import { s as scale, sf } from '../layout';
export default function MyShift() {
  const {data, refresh, refreshing, selectShift, account} = useSession();
  const shift = data?.shift;
  const contact = shift?.contacts[0];
  const openTrip = data?.journeys.find(j=>j.sender_id===data.me.id && ['active','overdue'].includes(j.status ?? ''));
  const assignments = data?.assignments.filter(f=>!f.completed) ?? [];
  const chat = (thread:string)=>router.push({pathname:'/inbox',params:{workShift:shift?.id,workThread:thread}});
  const announcement = shift?.messages.find(m=>m.thread==='team');
  const activity = [...(shift?.activity ?? [])].sort(newest).slice(0,4);
  return <Page showBrand onSos={()=>router.push('/sos')} onRefresh={refresh} refreshing={refreshing}>
    <Title>My shift</Title>
    <SessionNotice/>
    {data && !shift && <Quiet>No shifts assigned yet. Ask your manager to add you to a shift.</Quiet>}
    {shift && <>
      {shift.alerts.some(event=>event.incident) && <Button variant="danger"
        label={shift.alerts.some(event=>event.incident && event.responding)?'SOS · Manager responding':'Open active SOS'}
        onPress={()=>router.push('/sos')}/>}
      <View style={s.summary}>
        <View style={s.line}><Strong style={s.eyebrow}>{shift.completed?'Shift complete':shift.duty==='travel'?'On the roster':shift.duty?.replace('_',' ')}</Strong>
          <Quiet style={s.small}>{new Date(shift.day+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'})}</Quiet></View>
        <Text maxFontSizeMultiplier={1.2} style={s.heading}>{account==='WorkMaya'?'Operations':shift.label}</Text>
        {account==='WorkMaya' && <Quiet>Evening shift · 6 PM – 10 PM · Demo</Quiet>}
        <View style={s.rule}/>
        {contact && <Pressable accessibilityRole="button" accessibilityLabel={'Message '+contact.name} style={s.line} onPress={()=>chat(contact.id)}>
          <Avatar name={contact.name.split(' ')[0]} size={44}/>
          <View style={s.fill}><Strong>{contact.name}</Strong><Quiet style={s.small}>Shift manager</Quiet></View>
          <View style={s.message}><Icon name="message-outline" tint={color.violet}/></View>
        </Pressable>}
      </View>
      {!openTrip && assignments.length>1 && <Section title="Choose a shift" panel>
        {assignments.map(f=><Row key={f.id} title={f.label} detail={f.day} selected={shift.id===f.id}
          trailing={f.id===shift.id?<Icon name="checkmark-circle" tint={color.violet}/>:undefined}
          onPress={()=>selectShift(f.id)}/>)}
      </Section>}
      <Section title="Your commute" panel>
        <Row title={openTrip ? openTrip.is_checkin?'Open check-in':'Open journey' : shift.trip_status==='arrived'?'Arrived safely':'Commute home'}
          leading={<Icon name="route-outline" tint={color.violet}/>}
          detail={openTrip?'Expected by '+clock(openTrip.expected_arrival_at):'Saved routes and journey planning'}
          onPress={()=>openTrip?router.push({pathname:'/journey/[id]',params:{id:openTrip.id}}):router.navigate('/')}/>
        <Row title="Team announcements" detail={announcement?.body ?? 'No announcements yet'}
          leading={<Icon name="radio-wave" tint={color.violet}/>} onPress={()=>chat('team')}/>
      </Section>
      <Section title="Sharing & safety" panel>
        <Row title={openTrip?.location_active?'Live location on':'Live location off'}
          detail={openTrip?.location_active?'Manage sharing from your journey.':'Your manager gets trip updates when you start a work commute.'}
          leading={<Icon name="locate-outline" tint={color.violet}/>}
          onPress={openTrip?()=>router.push({pathname:'/journey/[id]',params:{id:openTrip.id}}):undefined}/>
        <Row title="SOS contacts" detail={shift.completed && account!=='WorkMaya'?'Linked emergency contacts':'Your shift manager and linked emergency contacts'} leading={<Icon name="people-outline" tint={color.violet}/>} onPress={()=>router.push('/sos')}/>
      </Section>
      {!!activity.length && <Section title="Shift activity">
        {activity.map((event,index)=><View key={index} style={s.line}><Strong style={{fontSize:14}}>{eventNames[event.kind] ?? 'Trip updated'}</Strong><Quiet>{clock(event.at)}</Quiet></View>)}
      </Section>}
      <Button label="All journeys" variant="secondary" onPress={()=>router.push('/all-journeys')}/>
    </>}
  </Page>;
}

const s=StyleSheet.create({
  summary:{backgroundColor:'#EEE8FC',borderRadius: scale(24),padding: scale(19),gap: scale(6)},
  eyebrow:{fontSize: sf(13),color:color.violet},
  small:{fontSize: sf(13)},
  heading:{fontFamily:'PlayfairDisplay_700Bold',fontSize: sf(29),letterSpacing:-1,color:color.ink},
  line:{flexDirection:'row',justifyContent:'space-between',gap: scale(10),alignItems:'center'},
  fill:{flex:1},
  rule:{height:1,backgroundColor:'#DBD0F2',marginVertical: scale(10)},
  message:{width: scale(44),height: scale(44),borderRadius: scale(22),backgroundColor:'white',alignItems:'center',justifyContent:'center'},
});
