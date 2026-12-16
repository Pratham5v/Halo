import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { demoReport } from './shift-report';
import { directoryKey, shifts, shiftKey, type Directory } from './work-roster';

export type WorkEvent = {
  kind: string; name: string; at: string; due?: string;
  journey?: string; incident?: string; responding?: boolean; report?: string;
};
export type Message = { thread: string; body: string; at: string; mine: boolean };
export type Contact = { id: string; name: string };
export type WorkFeed = {
  commutes?: {name:string; journey:string; due:string}[];
  manager_id?: number; duty?: string; completed?: boolean; trip_id?: string; trip_status?: string;
  id: string; label: string; day: string; manager: boolean;
  contacts: Contact[]; alerts: WorkEvent[]; activity: WorkEvent[]; messages: Message[];
};
export const eventNames: Record<string,string> = {
  departed:'Left the office', arrived:'Arrived safely', sos_raised:'Sent an SOS', sos_resolved:'SOS resolved',
  overdue:'Missed check-in', cancelled:'Journey cancelled', eta_updated:'Updated arrival time',
  follow_up_requested:'Follow-up requested', follow_up_accepted:'Follow-up accepted', contact_attempt:'Contact attempted',
  marked_safe:'Marked safe by manager', report:'Shift complete', checking:'You started following up', location:'Location updated',
};
export const newest = (a: {at:string}, b: {at:string}) => Date.parse(b.at) - Date.parse(a.at);

const read = async (key:string) => Platform.OS === 'web' ? localStorage.getItem(key) : SecureStore.getItemAsync(key);
const storage = (account:string, id:string) => directoryKey(account) + '.inbox.' + id;
export async function saveDemo(account:string, feed:WorkFeed, msg:Message) {
  const key = storage(account, feed.id);
  const json = JSON.stringify([...feed.messages.filter(m => m.mine), msg].slice(-50));
  if (Platform.OS === 'web') localStorage.setItem(key, json);
  else await SecureStore.setItemAsync(key, json);
}

export async function demoFeeds(account:string, complete:boolean, checking:boolean, mayaSafe:boolean) {
  const directory: Directory = JSON.parse(await read(directoryKey(account)) ?? '{}');
  return Promise.all(shifts.map(async (shift,index):Promise<WorkFeed> => {
    const id = 'demo-' + index;
    const label = shiftKey(shift);
    const contacts = (directory[label] ?? shift.members).map(m => ({ id:'person-' + m.name, name:m.name }));
    const alerts:WorkEvent[] = [], activity:WorkEvent[] = [];
    const messages:Message[] = JSON.parse(await read(storage(account,id)) ?? '[]');
    if (!index) {
      for (const r of demoReport.records) {
        const person = { name:r.name, journey:r.name };
        activity.push({ ...person, kind:'departed', at:r.left });
        if (complete) activity.push({ ...person, kind:'arrived', at:r.arrived });
        if (r.incident) {
          const event = { ...person, kind:'overdue', at:'2026-12-15T20:20:00+05:30', due:r.due };
          activity.push(event, { ...person, kind:'location', at:'2026-12-15T20:06:00+05:30' });
          if (!complete && !mayaSafe) {
            const raw = await read(directoryKey(account)+'.sos');
            if (raw) {
              const {start,updates} = JSON.parse(raw);
              const sos = {...person,kind:'sos_raised',incident:'demo',at:start,
                responding:updates.some((u:{kind:string})=>u.kind==='ack')};
              alerts.push(sos);
              activity.push(sos);
            } else alerts.push(event);
          }
          if (checking) activity.push({ ...person,kind:'checking',at:'2026-12-15T20:26:00+05:30' });
        }
      }
      if (complete) activity.push({kind:'report',name:label,at:demoReport.records[demoReport.records.length-1].arrived,report:'demo'});
      messages.unshift(
        {thread:'person-Maya Rao',body:'Heading home now. I’ll check in when I arrive.',mine:false,at:'2026-12-15T19:38:00+05:30'},
        {thread:'person-Riya Sen',body:'Just left the office. Home by 8:32.',mine:false,at:'2026-12-15T20:01:00+05:30'},
      );
    }
    return {id,label,contacts,alerts,activity,messages,day:demoReport.day,manager:true};
  }));
}