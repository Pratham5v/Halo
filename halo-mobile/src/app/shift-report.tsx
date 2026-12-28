import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { Avatar, Button, color, Dock, Icon, Notice, Page, Quiet, Row, Strong, Title } from '../components/ui';
import { useSession, useAction } from '../session';
import { clock, demoReport, reasons, stats, type ShiftReport } from '../shift-report';
import { profileRoute } from '../work-roster';
import { useWorkMode } from '../work-mode';

import { s as scale, sf } from '../layout';
function Confirmation() {
  const [scale] = useState(() => new Animated.Value(0.72));
  useEffect(() => {
    const animation = Animated.spring(scale, { toValue: 1, damping: 13, stiffness: 120, useNativeDriver: Platform.OS !== 'web' });
    animation.start();
    return () => animation.stop();
  }, [scale]);
  return <Animated.View style={[s.halo, { transform: [{ scale }] }]}>
    <View style={s.ring}><View style={s.core}><Icon name="checkmark" size={44} tint="white" /></View></View>
  </Animated.View>;
}

export default function Reports() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { api, account } = useSession();
  const { ready, complete, finish } = useWorkMode();
  const [loaded, setLoaded] = useState<{ api: typeof api; id?: string; reports: ShiftReport[] }>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const action = useAction();
  const back = () => router.canGoBack() ? router.back() : router.replace('/');
  useEffect(() => {
    if (!api || id === 'demo') return;
    let current = true;
    const fetchData = async () => id ? [await api.report(id)] : await api.reports();
    void fetchData().then(reports => { if (current) setLoaded({ api, id, reports }); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [api, id, retry]);
  const reports = loaded && loaded.api === api && loaded.id === id ? loaded.reports : undefined;
  const status = failed ? <Notice text="Couldn’t load shift reports." onRetry={() => { setFailed(false); setRetry(retry + 1); }} />
    : !reports ? <Quiet>Loading reports…</Quiet> : null;
  if (!id) return <Page onBack={back}>
    <Title>Shift reports</Title>
    <Quiet>Completed journeys · Times in IST</Quiet>
    {status}
    {reports?.map(r => <Row key={r.id} title={r.label} detail={r.day + ' · ' + r.records.length + ' arrived safely'}
      onPress={() => router.push({ pathname: '/shift-report', params: { id: r.id } })} />)}
    {reports?.length === 0 && <Quiet>Completed work shifts will appear here.</Quiet>}
    <View style={s.card}>
      <Strong>Evening shift · Demo</Strong>
      <Quiet>{complete ? stats(demoReport).summary : 'Replay the remaining arrivals to see the all-safe notification.'}</Quiet>
      <Notice text={action.error} />
      {complete ? <>
        <Button label="View shift summary" onPress={() => router.push('/shift-report?id=demo')} />
        <Button variant="link" label="Reset demo shift" onPress={() => void action.run(() => finish(false))} />
      </> : <Button label="Simulate safe arrivals" disabled={!ready} busy={action.busy} onPress={() => void action.run(async () => {
        await finish(true);
        router.dismissTo('/');
      })} />}
    </View>
  </Page>;
  const report = id === 'demo' && complete ? demoReport : reports?.[0];
  if (!report || !account) return <Page onBack={back}><Title>Shift report</Title>
    {id === 'demo' ? <Quiet>{ready ? 'This demo shift is still open.' : 'Loading…'}</Quiet> : status}</Page>;
  const { records, excluded } = report;
  const { first, last, delayed, resolved, average, summary } = stats(report);
  const share = async () => {
    const message = [id === 'demo' ? 'Halo Work · Demo' : 'Halo Work', report.label + ' · ' + report.day + ' · IST',
      summary, 'First departure ' + clock(first) + ' · Average ' + average + ' min',
      delayed + ' delayed · ' + resolved + ' overdue incidents resolved', excluded.length + ' not travelling'].join('\n');
    if (Platform.OS !== 'web') { await Share.share({ message }); return; }
    const url = URL.createObjectURL(new Blob([message], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'Halo-' + report.day + '.txt'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <Page onBack={back} footer={<Dock>
    <Notice text={action.error} />
    <Button label={Platform.OS === 'web' ? 'Download summary' : 'Share summary'} busy={action.busy} onPress={() => void action.run(share)} />
  </Dock>}>
    <View style={s.center}>
      <Strong style={{ color: color.lilacText }}>{id === 'demo' ? 'Demo · ' : ''}{report.label}</Strong>
      <Confirmation />
      <Text maxFontSizeMultiplier={1.1} style={s.title}>Shift complete.</Text>
      <Strong>{records.length} of {records.length} travellers home safe</Strong>
      <Quiet>{report.day} · Times in IST</Quiet>
    </View>
    <View style={s.card}>
      <View style={s.line}>
        {[[clock(first), 'First left'], [clock(last), 'Last arrived'], [average + ' min', 'Average']].map(([value,label]) =>
          <View key={label} style={s.stat}><Strong style={{ fontSize: 14 }}>{value}</Strong><Quiet style={{ fontSize: 12 }}>{label}</Quiet></View>)}
      </View>
      <View style={s.rule} />
      <View style={s.line}><Quiet>Delayed arrivals</Quiet><Strong>{delayed}</Strong></View>
      <View style={s.line}><Quiet>Overdue incidents resolved</Quiet><Strong>{resolved}</Strong></View>
    </View>
    <Strong>Arrival records</Strong>
    <View style={s.card}>
      {records.map((r,i) => <Pressable key={i} disabled={id !== 'demo'} accessibilityRole={id === 'demo' ? 'button' : undefined}
        onPress={() => router.push(profileRoute(r.name))} style={[s.line, { minHeight: 44 }]}>
        <Avatar name={r.name.split(' ')[0]} size={34} />
        <View style={{ flex: 1 }}><Strong>{r.name}</Strong>
          <Quiet style={{ fontSize: 12 }}>{r.incident ? 'Overdue · Resolved' : Date.parse(r.arrived) > Date.parse(r.due) ? 'Delayed' : 'On time'}</Quiet>
        </View>
        <Quiet>{clock(r.arrived)}</Quiet>
        {id === 'demo' && <Icon name="chevron-forward" size={14} />}
      </Pressable>)}
    </View>
    {!!excluded.length && <>
      <Strong>Not travelling · {excluded.length}</Strong>
      {excluded.map((r,i) => <View key={i} style={s.line}><Quiet>{r.name}</Quiet><Quiet>{reasons[r.reason]}</Quiet></View>)}
    </>}
    <Quiet>Shared summaries omit names and individual arrival times.</Quiet>
  </Page>;
}

const s = StyleSheet.create({
  center: { alignItems: 'center', gap: scale(6) },
  title: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(34), color: '#201A40', letterSpacing: -1 },
  card: { backgroundColor: 'white', borderWidth: 1, borderColor: color.line, borderRadius: scale(21), padding: scale(15), gap: scale(14) },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: scale(6) },
  stat: { alignItems: 'center', gap: scale(3), flex: 1 },
  rule: { height: 1, backgroundColor: color.line },
  halo: { width: scale(146), height: scale(146), borderRadius: scale(73), backgroundColor: '#F1EBFB', alignItems: 'center', justifyContent: 'center', marginTop: scale(10) },
  ring: { width: scale(116), height: scale(116), borderRadius: scale(58), borderWidth: 3, borderColor: color.violet, backgroundColor: '#E3D8FB', alignItems: 'center', justifyContent: 'center' },
  core: { width: scale(76), height: scale(76), borderRadius: scale(38), backgroundColor: color.violet, alignItems: 'center', justifyContent: 'center' },
});