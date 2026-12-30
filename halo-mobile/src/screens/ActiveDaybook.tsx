import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useFocusEffect } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import type { JourneySummary, SavedTrip } from '../api';
import { BreathingDot, BreathingRing } from '../components/Motion';
import { ScreenshotShareSheet } from '../components/ScreenshotShareSheet';
import { DaybookRealMap } from '../components/DaybookRealMap';
import { RouteArt } from '../components/RouteArt';
import { SessionNotice } from '../components/SessionNotice';
import { Button, color, Copy, Icon, Quiet, Strong, Title } from '../components/ui';
import { s, sf, useResponsiveLayout } from '../layout';
import { hapticTap } from '../haptics';
import { fromJourney, fromJourneySummary, useJourneyScreenshotListener, type ShareableJourney } from '../journey-share';
import { useSeasonalTheme } from '../seasonal-theme';
import { formatTime, useSession } from '../session';

const tones = {
  normal: { surface: '#EEE6FA', ink: '#532C73' },
  grace: { surface: '#FFF0DA', ink: '#8B4D09' },
  overdue: { surface: '#FAE9E5', ink: '#972B33' },
};

export function ActiveDaybook({ journey, savedTrip, profileName, profileAvatar, viewportHeight, variant, onEditSharing, children }: {
  journey: JourneySummary; savedTrip?: SavedTrip; profileName?: string; profileAvatar?: string | null; viewportHeight: number; variant: number; onEditSharing: () => void; children: ReactNode;
}) {
  const { api } = useSession();
  const seasonal = useSeasonalTheme();
  const { short, compact } = useResponsiveLayout();
  const [now, setNow] = useState(Date.now);
  const [focused, setFocused] = useState(false);
  const [screenshotOpen, setScreenshotOpen] = useState(false);
  const [enrichedTrip, setEnrichedTrip] = useState<ShareableJourney | null>(null);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  useJourneyScreenshotListener(
    focused && Boolean(api && (journey.status === 'active' || journey.status === 'overdue') && !screenshotOpen),
    () => {
      hapticTap();
      setEnrichedTrip(null);
      setScreenshotOpen(true);
    },
  );

  useEffect(() => {
    if (!screenshotOpen || !api) return;
    let current = true;
    void api.journey(journey.id)
      .then(detail => {
        if (current) setEnrichedTrip(fromJourney(detail));
      })
      .catch(() => undefined);
    return () => { current = false; };
  }, [api, journey.id, screenshotOpen]);
  useEffect(() => {
    if (journey.status !== 'active') return;
    const interval = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(interval);
  }, [journey.status]);
  const [detailsHeight, setDetailsHeight] = useState(0);
  const quick = Boolean(journey.is_checkin);
  const overdue = journey.status === 'overdue';
  const due = now >= Date.parse(journey.alert_at);
  const grace = now >= Date.parse(journey.expected_arrival_at);
  const tone = overdue ? tones.overdue : grace ? tones.grace : seasonal.isChristmas ? { surface: seasonal.accentSoft, ink: seasonal.accentText } : tones.normal;
  const route = quick ? null : journey.route;
  const headingHome = route?.destination_label.toLowerCase() === 'home';
  const expected = formatTime(journey.expected_arrival_at);
  const deadline = formatTime(journey.alert_at);
  const badge = overdue ? 'Overdue' : due ? 'Check-in due' : grace ? 'Grace period' : quick ? 'Quick check-in active' : 'On time';
  const heading = overdue ? 'Check-in overdue.' : quick ? 'Check in by ' : headingHome ? 'On your way home.'
    : route ? `On your way to ${route.destination_label}.` : 'On your way.';
  const summary = overdue ? `Check-in deadline was ${deadline}` : due ? 'Open your journey to check in.' :
    grace ? `Check in by ${deadline}` : quick ? null : `Expected by ${expected}`;
  const sharing = journey.location_active ? 'Live sharing on' : journey.sharing_mode === 'demo_route' ? 'Demo route shared' :
    journey.sharing_mode === 'updates_only' ? 'Updates only · Location private' : null;
  const heroLimit = viewportHeight && detailsHeight ? viewportHeight - detailsHeight - 16 : undefined;
  const intro = <>
    {overdue || due || grace || quick ? (
      <View style={[styles.status, { backgroundColor: tone.surface }]}>
        {overdue ? <Icon name="warning-outline" size={14} tint={tone.ink} /> :
          <BreathingDot size={7} color={tone.ink} duration={grace ? 1500 : 2500} />}
        <Strong style={{ color: tone.ink, fontSize: 12 }}>{badge}</Strong>
      </View>
    ) : null}
    <Title compact time={quick && !overdue ? (grace ? deadline : expected) : undefined}>{heading}</Title>
    {summary && (!quick || overdue || due) ? <Copy style={styles.summary}>{summary}</Copy> : null}
  </>;

  return <View style={styles.content}>
    {route ? (savedTrip ? <DaybookRealMap trip={savedTrip} profileName={profileName} profileAvatar={profileAvatar}
      variant={variant}
      heightLimit={heroLimit}
      controls={<View style={styles.routeLabel}>
        <Icon name="route-outline" size={16} tint={seasonal.accent} />
        <Strong numberOfLines={1} ellipsizeMode="tail" style={styles.routeText}>{route.origin_label} → {route.destination_label}</Strong>
      </View>}>
      {intro}
    </DaybookRealMap> : <RouteArt origin={route.origin_label} destination={route.destination_label}
      profileName={profileName}
      profileAvatar={profileAvatar}
      variant={variant}
      heightLimit={heroLimit}
      controls={<View style={styles.routeLabel}>
        <Icon name="route-outline" size={16} tint={seasonal.accent} />
        <Strong numberOfLines={1} ellipsizeMode="tail" style={styles.routeText}>{route.origin_label} → {route.destination_label}</Strong>
      </View>}>
      {intro}
    </RouteArt>) : <View style={[styles.timerHero, { minHeight: Math.max(short ? 205 : compact ? 220 : 235, Math.min(390, (heroLimit ?? 320) - 4)) },
      overdue && styles.overdueHero]}>
      <View style={styles.timerIntro}>{intro}</View>
      <CheckInTimer start={Date.parse(grace ? journey.expected_arrival_at : journey.started_at)}
        end={Date.parse(grace ? journey.alert_at : journey.expected_arrival_at)} now={now}
        tone={tone} showRemaining={quick && !overdue && !due} overdue={overdue} />
    </View>}
    <View style={styles.details} onLayout={event => setDetailsHeight(event.nativeEvent.layout.height)}>
      <View style={styles.panel}>
        <View style={styles.timing}>
          <Timing label={quick ? 'Started' : 'Left at'} value={formatTime(journey.started_at)} />
          <Timing label={quick ? 'Check-in time' : 'Expected'} value={expected} divider />
          {grace || overdue ? <Timing label="Deadline" value={deadline} divider urgent={overdue} /> : null}
        </View>
        <View style={styles.sharing}>
          <View style={[styles.circleIcon, seasonal.isChristmas && { backgroundColor: seasonal.accentSoft }]}><Icon name="people-outline" size={19} tint={seasonal.accent} /></View>
          <View style={styles.circleText}>
            <Strong>{journey.circle_name}</Strong>
            {sharing ? <Quiet style={styles.small}>{sharing}</Quiet> : null}
            {overdue && journey.circle_update_posted != null ? <Quiet style={styles.urgentUpdate}>
              {journey.circle_update_posted ? 'Overdue update posted' : 'No Circle alert was posted'}
            </Quiet> : null}
          </View>
          <Button label="Edit" variant="link" style={styles.edit} onPress={onEditSharing} />
        </View>
      </View>
      {children}
      <SessionNotice />
    </View>
    <ScreenshotShareSheet
      visible={screenshotOpen}
      trip={enrichedTrip ?? fromJourneySummary(journey)}
      onClose={() => setScreenshotOpen(false)}
    />
  </View>;
}

function CheckInTimer({ start, end, now, tone, showRemaining, overdue }: {
  start: number; end: number; now: number; tone: typeof tones.normal; showRemaining: boolean; overdue: boolean;
}) {
  const radius = 63;
  const circumference = 2 * Math.PI * radius;
  const remaining = Math.max(0, Math.ceil((end - now) / 60_000));
  const elapsed = Math.min(1, Math.max(0, (now - start) / Math.max(1, end - start)));
  return <View style={styles.timerArt}>
    <View style={styles.timerRing}>
      <Svg width="132" height="132" viewBox="0 0 132 132" style={StyleSheet.absoluteFill} aria-hidden>
        <Circle cx={66} cy={66} r={radius} stroke={tone.surface} strokeWidth={3} fill="none" />
        {showRemaining ? <Circle cx={66} cy={66} r={radius} stroke={tone.ink} strokeWidth={3} fill="none"
          strokeDasharray={circumference} strokeDashoffset={circumference * (1 - elapsed)}
          transform="rotate(-90 66 66)" strokeLinecap="round" /> : null}
      </Svg>
      <View style={[styles.timerFace, { backgroundColor: tone.surface }]}>
        {showRemaining ? <BreathingRing size={102} color={tone.ink} duration={3200} maxScale={1.38} peakOpacity={0.14} /> : null}
        {showRemaining ? <>
          <Strong style={{ ...styles.timerValue, color: tone.ink }}>{remaining}</Strong>
          <Quiet style={{ ...styles.small, color: tone.ink }}>min left</Quiet>
        </> : <Icon name={overdue ? 'warning-outline' : 'time-outline'} size={42} tint={tone.ink} />}
      </View>
    </View>
  </View>;
}

function Timing({ label, value, divider, urgent }: { label: string; value: string; divider?: boolean; urgent?: boolean }) {
  return <View style={[styles.time, divider && styles.timeDivider]}>
    <Quiet style={styles.small}>{label}</Quiet>
    <Strong style={urgent ? styles.urgentTime : styles.timeValue}>{value}</Strong>
  </View>;
}

const styles = StyleSheet.create({
  content: { gap: s(8) },
  status: { alignSelf: 'flex-start', minHeight: s(25), flexDirection: 'row', alignItems: 'center', gap: s(5), borderRadius: s(18), paddingHorizontal: s(9), marginBottom: 2 },
  statusDot: { width: s(6), height: s(6), borderRadius: s(3) },
  summary: { fontSize: sf(15), lineHeight: sf(21), color: color.muted },
  routeLabel: { alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: s(6),
    borderRadius: s(16), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFF9F7', paddingHorizontal: s(9), paddingVertical: s(4) },
  routeText: { flexShrink: 1, fontSize: sf(12), lineHeight: sf(17) },
  details: { gap: s(8) },
  panel: { borderWidth: 1, borderColor: color.line, borderRadius: s(16), backgroundColor: '#FFFCFA', overflow: 'hidden' },
  timing: { flexDirection: 'row', paddingVertical: s(8), paddingHorizontal: s(5) },
  time: { flex: 1, minWidth: 0, paddingHorizontal: s(8), gap: 2 },
  timeDivider: { borderLeftWidth: StyleSheet.hairlineWidth, borderColor: color.line },
  timeValue: { fontSize: sf(15), lineHeight: sf(20), fontVariant: ['tabular-nums'] },
  urgentTime: { color: color.red, fontSize: sf(15), lineHeight: sf(20), fontVariant: ['tabular-nums'] },
  small: { fontSize: sf(11), lineHeight: sf(15) },
  sharing: { flexDirection: 'row', alignItems: 'center', gap: s(7), borderTopWidth: StyleSheet.hairlineWidth, borderColor: color.line, paddingHorizontal: s(9), paddingVertical: s(7) },
  circleIcon: { width: s(32), height: s(32), borderRadius: s(16), backgroundColor: color.lilac, alignItems: 'center', justifyContent: 'center' },
  circleText: { flex: 1, minWidth: 0 },
  edit: { minWidth: s(44), paddingHorizontal: s(3) },
  urgentUpdate: { fontSize: sf(11), lineHeight: sf(15), color: color.red },
  timerHero: { marginTop: s(4), borderRadius: s(22), borderWidth: 1, borderColor: '#E9DCF2', backgroundColor: '#F5EDF8', paddingHorizontal: s(15), paddingTop: s(13), paddingBottom: s(20), gap: s(16) },
  overdueHero: { borderColor: '#ECD1CA', backgroundColor: '#FFF1EB' },
  timerIntro: { gap: s(5) },
  timerArt: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  timerRing: { width: s(132), height: s(132), alignItems: 'center', justifyContent: 'center' },
  timerFace: { width: s(106), height: s(106), borderRadius: s(53), alignItems: 'center', justifyContent: 'center' },
  timerValue: { fontSize: sf(37), lineHeight: sf(43), fontVariant: ['tabular-nums'] },
});
