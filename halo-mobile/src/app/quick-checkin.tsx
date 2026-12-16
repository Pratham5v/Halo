import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, color, Copy, Dock, Field, Notice, Page, Quiet, Row, Section, Strong, Title } from '../components/ui';
import { formatTime, useAction, useSession } from '../session';

export default function QuickCheckin() {
  const { api, data, refresh, employee } = useSession();
  const action = useAction();
  const [minutes, setMinutes] = useState('30');
  const [circleId, setCircleId] = useState('');
  const [note, setNote] = useState('');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 20000);
    return () => clearInterval(interval);
  }, []);
  const retry = useRef<{ options: string; eta: string } | null>(null);
  const circles = data?.circles.filter(circle => circle.members.some(member => member.user_id !== data.me.id)) ?? [];
  const circle = circles.find(item => item.id === circleId) ?? circles[0];
  const duration = Number(minutes);
  const valid = Number.isInteger(duration) && duration >= 1 && duration <= 1439;
  const back = () => router.canGoBack() ? router.back() : router.replace('/');
  const start = () => {
    if (!api || !circle || !valid) return;
    void action.run(async () => {
      const options = JSON.stringify([circle.id, duration, note.trim()]);
      if (retry.current?.options !== options) retry.current = { options, eta: new Date(Date.now() + duration * 60000).toISOString() };
      const result = await api.startCheckin({ circle_id: circle.id, expected_arrival_at: retry.current.eta, is_checkin: true, note: note.trim() });
      retry.current = null;
      void refresh();
      router.replace({ pathname: '/journey/[id]', params: { id: result.id } });
    });
  };
  return (
    <Page onBack={back} onSos={() => router.push('/sos')} footer={<Dock><Notice text={action.error} /><Button label="Start check-in" onPress={start} busy={action.busy} disabled={!circle || !valid} /></Dock>}>
      <Title>Quick check-in.</Title>
      <Copy>Choose when you’ll check in and who should hear from you.</Copy>
      <Section title="Check in after">
        <View style={styles.options}>
          {[30, 60].map(value => <Pressable key={value} accessibilityRole="button" aria-selected={duration === value} onPress={() => setMinutes(String(value))} style={[styles.option, duration === value && styles.selected]}><Strong style={{ color: duration === value ? color.white : color.ink }}>{value === 30 ? '30 minutes' : '1 hour'}</Strong></Pressable>)}
        </View>
        <Field label="Custom time in minutes" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" />
        <Quiet>{valid ? `Check in by ${formatTime(new Date(now + duration * 60000).toISOString())}. ${employee?'Your manager':'Your circle'} receives an overdue update 10 minutes later.` : 'Enter a whole number from 1 to 1439 minutes.'}</Quiet>
      </Section>
      <Section title="Share with" panel>
        {circles.length ? circles.map(item => <Row key={item.id} title={item.name} detail={item.members.filter(member => member.user_id !== data?.me.id).map(member => member.name).join(', ')} selected={circle?.id === item.id} onPress={() => setCircleId(item.id)} />) : <Quiet>Add someone to a circle before starting a check-in.</Quiet>}
      </Section>
      <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={200} placeholder="Walking home from the metro" />
      <Quiet>{employee?'Your manager':'Your circle'} can see this note. Live location is off.</Quiet>
    </Page>
  );
}

const styles = StyleSheet.create({
  options: { flexDirection: 'row', gap: 8 },
  option: { flex: 1, minHeight: 48, borderWidth: 1, borderColor: color.line, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  selected: { backgroundColor: color.violet, borderColor: color.violet },
});
