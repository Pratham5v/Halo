import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { circleDisplayName, isDirectCircle } from '../api';
import { SessionNotice } from '../components/SessionNotice';
import { AvatarStack, Button, color, Copy, Dock, Icon, Page, Quiet, Row, Strong } from '../components/ui';
import { s, sf } from '../layout';
import { useSeasonalTheme } from '../seasonal-theme';
import { formatTime, useSession } from '../session';

export default function TripSharing() {
  const { circleId, journeyId } = useLocalSearchParams<{ circleId: string; journeyId?: string }>();
  const { data } = useSession();
  const seasonal = useSeasonalTheme();
  const journey = data?.journeys.find(item => item.id === journeyId && item.sender_id === data.me.id);
  const savedTrip = data?.trips.find(item => item.id === journey?.saved_trip_id);
  const circle = data?.circles.find(item => item.id === (journey?.circle_id ?? circleId));
  const memberNames = circle?.members
    .filter(member => member.user_id !== data?.me.id)
    .map(member => member.name || 'Circle member') ?? [];
  const recipientNames = memberNames;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  if (journeyId) {
    const liveOn = Boolean(journey?.location_active);
    const active = journey?.status === 'active';
    return (
      <Page
        onBack={back}
        headerTitle="Trip sharing"
        contentStyle={styles.body}
        footer={
          <Dock>
            {journey && active && !journey.is_checkin ? (
              <Button
                label={liveOn ? 'Manage live sharing' : 'Open journey controls'}
                icon="locate-outline"
                onPress={() => router.push({ pathname: '/journey/[id]', params: { id: journey.id } })}
              />
            ) : null}
            <Button label="Done" variant={journey && active && !journey.is_checkin ? 'secondary' : 'primary'} onPress={back} />
          </Dock>
        }
      >
        {!data ? (
          <SessionNotice />
        ) : journey ? (
          <View style={styles.stack}>
            <View
              style={[
                styles.heroCard,
                liveOn
                  ? { backgroundColor: '#EEF8F5', borderColor: '#B8E0D4' }
                  : { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder },
              ]}
            >
              <View style={styles.heroTop}>
                <View style={[styles.statusBadge, liveOn ? styles.badgeLive : styles.badgePrivate]}>
                  <View style={[styles.statusDot, { backgroundColor: liveOn ? '#167262' : seasonal.accent }]} />
                  <Strong style={{ fontSize: sf(11.5), color: liveOn ? '#115B4E' : seasonal.accentText }}>
                    {liveOn ? 'Live location on' : 'Trip updates only'}
                  </Strong>
                </View>
                <Quiet style={styles.metaTime}>Due {formatTime(journey.expected_arrival_at)}</Quiet>
              </View>

              <View style={styles.peopleRow}>
                {recipientNames.length ? <AvatarStack names={recipientNames} size={42} /> : (
                  <View style={styles.iconCircle}>
                    <Icon name="people-outline" size={20} tint={seasonal.accent} />
                  </View>
                )}
                <View style={styles.copy}>
                  <Strong style={styles.heroTitle}>{journey.circle_name}</Strong>
                  <Quiet numberOfLines={2}>
                    {recipientNames.length
                      ? recipientNames.join(', ')
                      : 'Selected Circle members'}
                  </Quiet>
                </View>
              </View>
            </View>

            <View style={styles.card}>
              <Strong style={styles.cardHeading}>What {journey.circle_name} can see</Strong>
              <View style={styles.factRow}>
                <View style={[styles.factIcon, { backgroundColor: seasonal.accentSoft }]}>
                  <Icon name="route-outline" size={16} tint={seasonal.accent} />
                </View>
                <View style={styles.copy}>
                  <Strong style={styles.factTitle}>Journey status & ETA</Strong>
                  <Quiet style={styles.factSub}>
                    Departure, ETA changes, arrival, or overdue check-in alerts.
                  </Quiet>
                </View>
              </View>
              <View style={styles.divider} />
              <View style={styles.factRow}>
                <View style={[styles.factIcon, { backgroundColor: liveOn ? '#E3F4EE' : '#F3EFF6' }]}>
                  <Icon name={liveOn ? 'locate-outline' : 'lock-closed-outline'} size={16} tint={liveOn ? '#167262' : color.muted} />
                </View>
                <View style={styles.copy}>
                  <Strong style={styles.factTitle}>
                    {liveOn ? 'Live location sharing is active' : 'Live location is off'}
                  </Strong>
                  <Quiet style={styles.factSub}>
                    {liveOn
                      ? 'Only selected contacts can see your position. Stops automatically when you arrive.'
                      : 'Your exact location stays private, even if your check-in runs overdue.'}
                  </Quiet>
                </View>
              </View>
            </View>

            <View style={styles.listCard}>
              {circle ? (
                <Row
                  title={`Open ${circleDisplayName(circle, data?.me.id)}`}
                  detail={isDirectCircle(circle) ? '1-to-1 connection' : `${circle.members.length} ${circle.members.length === 1 ? 'member' : 'members'}`}
                  leading={<Icon name="people-outline" tint={seasonal.accent} />}
                  onPress={() => router.push({ pathname: '/circle/[id]', params: { id: circle.id } })}
                />
              ) : null}
              {savedTrip ? (
                <Row
                  title="Edit saved journey"
                  detail="Change default Circle or arrival buffer for future trips"
                  leading={<Icon name="pencil-outline" tint={seasonal.accent} />}
                  onPress={() => router.push({ pathname: '/save-journey', params: { tripId: savedTrip.id } })}
                />
              ) : null}
            </View>
          </View>
        ) : (
          <View style={styles.emptyCard}>
            <Icon name="lock-closed-outline" size={24} tint={color.muted} />
            <Strong style={styles.heroTitle}>Sharing ended</Strong>
            <Copy style={styles.center}>This journey has ended or is no longer available.</Copy>
          </View>
        )}
      </Page>
    );
  }

  return (
    <Page
      onBack={back}
      headerTitle="Trip sharing"
      contentStyle={styles.body}
      footer={
        <Dock>
          {circle ? (
            <Button
              label="Plan a journey"
              icon="arrow-forward"
              onPress={() => router.push({ pathname: '/plan-journey', params: { circleId: circle.id } })}
            />
          ) : null}
          <Button label="Done" variant={circle ? 'secondary' : 'primary'} onPress={back} />
        </Dock>
      }
    >
      {!data ? (
        <SessionNotice />
      ) : (
        <View style={styles.stack}>
          {circle && memberNames.length ? (
            <View style={[styles.heroCard, { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder }]}>
              <View style={styles.statusBadgeRow}>
                <View style={[styles.statusBadge, styles.badgePrivate]}>
                  <View style={[styles.statusDot, { backgroundColor: seasonal.accent }]} />
                  <Strong style={{ fontSize: sf(11.5), color: seasonal.accentText }}>Trip updates only</Strong>
                </View>
              </View>
              <View style={styles.peopleRow}>
                <AvatarStack names={memberNames} size={42} />
                <View style={styles.copy}>
                  <Strong style={styles.heroTitle}>{circleDisplayName(circle, data?.me.id)}</Strong>
                  <Quiet numberOfLines={2}>
                    {isDirectCircle(circle) ? '1-to-1 connection' : memberNames.join(', ')}
                  </Quiet>
                </View>
              </View>
            </View>
          ) : (
            <View style={styles.emptyCard}>
              <Icon name="people-outline" size={24} tint={seasonal.accent} />
              <Copy style={styles.center}>Choose a Circle with other members on Daybook to share a trip.</Copy>
            </View>
          )}

          <View style={styles.card}>
            <Strong style={styles.cardHeading}>How sharing works on Halo</Strong>
            <View style={styles.factRow}>
              <View style={[styles.factIcon, { backgroundColor: seasonal.accentSoft }]}>
                <Icon name="lock-closed-outline" size={16} tint={seasonal.accent} />
              </View>
              <View style={styles.copy}>
                <Strong style={styles.factTitle}>Private by default</Strong>
                <Quiet style={styles.factSub}>
                  Circles receive departure, ETA, and arrival updates — not your exact GPS.
                </Quiet>
              </View>
            </View>
            <View style={styles.divider} />
            <View style={styles.factRow}>
              <View style={[styles.factIcon, { backgroundColor: '#E3F4EE' }]}>
                <Icon name="locate-outline" size={16} tint="#167262" />
              </View>
              <View style={styles.copy}>
                <Strong style={styles.factTitle}>Optional live location</Strong>
                <Quiet style={styles.factSub}>
                  Turn live sharing on per journey when you want selected contacts to follow your route.
                </Quiet>
              </View>
            </View>
          </View>
        </View>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  body: { gap: s(14), paddingBottom: s(20) },
  stack: { gap: s(14) },
  heroCard: {
    borderRadius: s(22),
    borderWidth: 1,
    padding: s(18),
    gap: s(14),
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(8),
  },
  statusBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    backgroundColor: color.white,
    paddingHorizontal: s(10),
    paddingVertical: s(5),
    borderRadius: 999,
  },
  badgeLive: { borderWidth: 1, borderColor: '#B8E0D4' },
  badgePrivate: { borderWidth: 1, borderColor: '#E1D4F4' },
  statusDot: { width: 7, height: 7, borderRadius: 3.5 },
  metaTime: { fontSize: sf(12.5), fontVariant: ['tabular-nums'] },
  peopleRow: { flexDirection: 'row', alignItems: 'center', gap: s(12) },
  iconCircle: {
    width: s(42),
    height: s(42),
    borderRadius: s(21),
    backgroundColor: color.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: { fontSize: sf(17.5), lineHeight: sf(22), color: color.ink },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  card: {
    borderRadius: s(20),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    padding: s(16),
    gap: s(12),
  },
  cardHeading: { fontSize: sf(14), color: color.ink },
  factRow: { flexDirection: 'row', alignItems: 'flex-start', gap: s(11) },
  factIcon: {
    width: s(32),
    height: s(32),
    borderRadius: s(16),
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  factTitle: { fontSize: sf(14), lineHeight: sf(19), color: color.ink },
  factSub: { fontSize: sf(12.5), lineHeight: sf(18), color: color.muted },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: color.line },
  listCard: {
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    paddingHorizontal: s(14),
    overflow: 'hidden',
  },
  emptyCard: {
    borderRadius: s(20),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    padding: s(24),
    alignItems: 'center',
    gap: s(10),
  },
  center: { textAlign: 'center' },
});
