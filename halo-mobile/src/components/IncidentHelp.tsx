import { Pressable, StyleSheet, View } from 'react-native';

import type { WorkIncident } from '../api';
import { gurgaonPlaces } from '../nearby-places';
import { Avatar, color, Icon, Quiet, Strong } from './ui';

import { s as scale, sf } from '../layout';
const sample = [
  {name:'Riya Sen',thread:'person-Riya Sen',metres:400,captured_at:''},
  {name:'Dev Shah',thread:'person-Dev Shah',metres:1200,captured_at:''},
];
const services = gurgaonPlaces.filter(p=>p.category!=='public_place').sort((a,b)=>a.distanceKm-b.distanceKm);

type Props = {
  data:WorkIncident; now:number; demo:boolean; failed:boolean; stamp:(iso:string)=>string;
  open:(url:string)=>void; message:(thread:string)=>void;
};

export function IncidentHelp({data,now,demo,failed,stamp,open,message}:Props) {
  const point = data.incident.location;
  if (!point) return null;
  const origin = point.latitude+','+point.longitude;
  const people = demo ? sample : data.nearby?.filter(p=>now-Date.parse(p.captured_at)<=300000);
  return <>
    <Quiet style={s.caption}>{data.name} · Last known location · {stamp(point.captured_at)}</Quiet>
    <Strong style={s.heading}>Emergency services</Strong>
    <View style={s.group}>
      {demo ? services.map(place=><View style={s.row} key={place.id}>
        <View style={s.flex}>
          <Strong style={s.label}>{place.name}</Strong>
          <Quiet style={s.caption}>{place.category==='police'?'Police':'Hospital'} · ~{place.distanceKm} km</Quiet>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={'Call '+place.name} style={s.soft} onPress={()=>open('tel:'+place.phone)}>
          <Icon name="call-outline" tint={color.violet} size={18}/>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={'Directions to '+place.name} style={[s.soft,{backgroundColor:color.violet}]}
          onPress={()=>open('https://www.google.com/maps/dir/?api=1&origin='+origin+'&destination='+encodeURIComponent(place.name+', '+place.address))}>
          <Icon name="directions-outline" tint="white" size={18}/>
        </Pressable>
      </View>) : ['Police stations','Hospitals'].map(category=>
        <Pressable key={category} accessibilityRole="button" style={s.row}
          onPress={()=>open('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(category+' near '+origin))}>
          <View style={s.flex}><Strong style={s.label}>{category}</Strong><Quiet style={s.caption}>Search in Google Maps</Quiet></View>
          <Icon name="directions-outline" tint={color.violet}/>
        </Pressable>)}
    </View>
    <Quiet style={s.caption}>{demo?'Sample distances · Calls open the real dialler.':'Searching shares this location with Google Maps.'}</Quiet>
    <Strong style={s.heading}>Teammates within 5 km</Strong>
    {failed ? <Quiet>Nearby teammates unavailable.</Quiet> : !people ? <Quiet>Checking shared locations…</Quiet> :
      !people.length ? <Quiet>No teammates nearby with a recent shared location.</Quiet> :
      <View style={s.group}>{people.map(p=>
        <Pressable key={p.thread} accessibilityRole="button" accessibilityLabel={'Message '+p.name} style={s.row} onPress={()=>message(p.thread)}>
          <Avatar name={p.name.split(' ')[0]} size={38}/>
          <View style={s.flex}>
            <Strong style={s.label}>{p.name}</Strong>
            <Quiet style={s.caption}>{p.metres<1000?p.metres+' m':(p.metres/1000).toFixed(1)+' km'} · {demo?'Demo location':stamp(p.captured_at)}</Quiet>
          </View>
          <View style={s.soft}><Icon name="message-outline" tint={color.violet} size={19}/></View>
        </Pressable>)}</View>}
  </>;
}

const s = StyleSheet.create({
  heading:{fontSize: sf(16),marginTop: scale(8)},
  caption:{fontSize: sf(13),lineHeight: sf(18)},
  label:{fontSize: sf(14),lineHeight: sf(19)},
  group:{backgroundColor:'white',borderRadius: scale(19),borderWidth:1,borderColor:color.line,paddingHorizontal: scale(12)},
  row:{flexDirection:'row',alignItems:'center',gap: scale(8),minHeight: scale(70),paddingVertical: scale(10)},
  flex:{flex:1,gap: scale(3)},
  soft:{width: scale(44),height: scale(44),alignItems:'center',justifyContent:'center',backgroundColor:color.lilac,borderRadius: scale(22)},
});
