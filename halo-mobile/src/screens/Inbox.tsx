import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import type { SOSAlert } from '../api';

import { SessionNotice } from '../components/SessionNotice';
import { Avatar, color, Copy, Page, Row, Section, Status, Strong, Title } from '../components/ui';
import { formatTime, useSession } from '../session';

const labels: Record<string, string> = {
  departed: 'Departure shared', eta_updated: 'ETA changed', arrived: 'Arrival confirmed',
  overdue: 'Check-in overdue', cancelled: 'Journey cancelled',
  follow_up_requested: 'You were asked to follow up', follow_up_accepted: 'Follow-up accepted',
};

export default function Inbox() {
  const { api, data, profileName, refresh, refreshing } = useSession();
  const [snapshot, setSnapshot] = useState<{ api: typeof api; alerts: SOSAlert[] } | null>(null);
  const [alertError, setAlertError] = useState(false);
  const alerts = snapshot?.api === api ? snapshot?.alerts ?? [] : [];
  const loadAlerts = useCallback(async (current: () => boolean = () => true) => {
    if (!api) return;
    try {
      const result = await api.sosAlerts();
      if (current()) { setSnapshot({ api, alerts: result }); setAlertError(false); }
    } catch {
      if (current()) setAlertError(true);
    }
  }, [api]);
  useFocusEffect(useCallback(() => {
    let current = true;
    const load = () => void loadAlerts(() => current);
    load();
    const timer = setInterval(load, 12_000);
    return () => { current = false; clearInterval(timer); };
  }, [loadAlerts]));
  const latestAlerts = alerts.filter((item, index) => alerts.findIndex(alert => alert.incident_id === item.incident_id) === index);

  return (
    <Page onRefresh={() => void Promise.all([refresh(), loadAlerts()])} refreshing={refreshing} profile={profileName}>
      <Title>Inbox.</Title>
      <Copy>Journey updates and SOS alerts.</Copy>
      <SessionNotice />
      {alertError ? <Status label="SOS alerts couldn’t be refreshed" detail="Pull down to try again." icon="warning-outline" /> : null}
      {latestAlerts.length ? <Section title="SOS alerts" panel>{latestAlerts.map(item =>
        <Row key={item.id} title={item.kind === 'sos_raised' ? 'SOS alert' : 'SOS resolved'}
          detail={[item.sender_name, formatTime(item.created_at)].filter(Boolean).join(' · ')}
          leading={<Avatar name={item.sender_name} size={36} />}
          trailing={item.kind === 'sos_raised' ? <Strong style={{ color: color.red }}>SOS</Strong> : undefined}
          onPress={() => router.push({ pathname: '/sos-alert/[id]', params: { id: item.incident_id } })} />,
      )}</Section> : null}
      {data?.inbox.length ? (
        <Section title="Recent updates" panel>
          {data.inbox.map(item => {
            const trip = data.journeys.find(journey => journey.id === item.journey_id);
            const isOverdue = item.kind === 'overdue' && trip?.status === 'overdue';
            const resolved = item.kind === 'overdue' && trip?.status === 'arrived';
            return <Row
              key={item.id} title={resolved ? 'Overdue check-in resolved' : labels[item.kind] ?? 'Journey update'}
              detail={[trip?.sender_name, trip?.circle_name, formatTime(item.created_at)].filter(Boolean).join(' · ')}
              leading={<Avatar name={trip?.sender_name} size={36} />}
              trailing={isOverdue ? <Strong style={{ color: color.red, fontSize: 13 }}>Overdue</Strong> : undefined}
              onPress={() => router.push({ pathname: '/journey/[id]', params: { id: item.journey_id } })}
            />;
          })}
        </Section>
      ) : data && !latestAlerts.length && !alertError ? <Status label="You’re all caught up" detail="Departures, arrivals, and follow-up requests will appear here." icon="mail-open-outline" /> : null}
    </Page>
  );
}
