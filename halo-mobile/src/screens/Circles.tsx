import { trackEvent } from '../analytics';
import { router, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { BackHandler, Platform, Pressable, StyleSheet, View } from 'react-native';

import { circleDisplayName, isDirectCircle, getDirectPeer, type Circle, type ConnectRequestItem, type InvitePreview, type JourneySummary } from '../api';
import { expiryLabel, JoinSheet } from '../components/InviteSheets';
import { FocusSettle, PressScale, StaggerIn } from '../components/Motion';
import { SessionNotice } from '../components/SessionNotice';
import { Avatar, AvatarStack, Button, color, Field, Icon, Notice, Page, Quiet, Strong, type IconName } from '../components/ui';
import { clearPlanReturnTarget, getPlanReturnTarget } from '../plan-draft';
import { useSeasonalTheme } from '../seasonal-theme';
import { s, sf } from '../layout';
import { useAction, useSession } from '../session';

const templates = [
  [{ name: 'Family', detail: 'Keep family in the loop', icon: 'people-outline' }, { name: 'Friends', detail: 'For plans with friends', icon: 'message-outline' }],
  [{ name: 'Colleagues', detail: 'For work and commutes', icon: 'briefcase-outline' }, { name: 'Your own', detail: 'Give your circle a name', icon: 'add' }],
] as const satisfies readonly (readonly { name: string; detail: string; icon: IconName }[])[];

export default function Circles() {
  const { account } = useSession();
  return <CircleContent key={account ?? 'local'} />;
}

function CircleContent() {
  const navigation = useNavigation();
  const seasonal = useSeasonalTheme();
  const { api, data, profileName, profileAvatar, refresh, refreshing } = useSession();
  const [viewportHeight, setViewportHeight] = useState(0);
  const action = useAction();
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [field, setField] = useState('');
  const [now, setNow] = useState(Date.now);
  const compact = viewportHeight > 0 && viewportHeight < 590;
  const room = data?.circles.length === 1 && !creating
    ? Math.min(1.4, Math.max(0, (viewportHeight - 590) / 140)) : 0;

  useEffect(() => {
    const unsub = (navigation as { addListener?: (e: string, cb: () => void) => () => void }).addListener?.(
      'tabPress',
      () => {
        setCreating(false);
        setJoining(false);
      },
    );
    return () => { unsub?.(); };
  }, [navigation]);

  useEffect(() => {
    if (Platform.OS !== 'android' || (!creating && !joining)) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (joining) setJoining(false);
      else if (creating) setCreating(false);
      return true;
    });
    return () => sub.remove();
  }, [creating, joining]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const createCircle = () => {
    if (!api || !field.trim()) return;
    void action.run(async () => {
      const created = await api.createCircle(field.trim());
      trackEvent('circle_created', { source: 'circles' });
      setCreating(false);
      setField('');
      await refresh();
      router.push({ pathname: '/circle/[id]', params: { id: created.id } });
    });
  };

  const respondPending = (invite: InvitePreview, accept: boolean) => {
    if (!api) return;
    void action.run(async () => {
      if (accept) {
        const joined = await api.acceptInvite({ invite_id: invite.id });
        trackEvent('invite_accepted', { source: 'circles_pending' });
        await refresh();
        router.push({ pathname: '/circle/[id]', params: { id: joined.id } });
      } else {
        await api.declineInvite(invite.id);
        await refresh();
      }
    });
  };

  const respondConnection = (req: ConnectRequestItem, accept: boolean) => {
    if (!api) return;
    void action.run(async () => {
      if (accept) {
        await api.acceptConnectionRequest(req.id);
        await refresh();
      } else {
        await api.declineConnectionRequest(req.id);
        await refresh();
      }
    });
  };

  const planReturn = getPlanReturnTarget();
  const returnToPlan = () => {
    if (!planReturn) return;
    const { tripId, circleId } = planReturn.draft;
    clearPlanReturnTarget();
    router.push({
      pathname: '/plan-journey',
      params: {
        ...(tripId ? { tripId } : {}),
        ...(circleId ? { circleId } : {}),
      },
    });
  };

  return (
    <Page headerTitle="Circles" onRefresh={() => void refresh()} refreshing={refreshing} profile={profileName} profileAvatar={profileAvatar} profileIconOnly
      onProfilePress={() => router.navigate('/account')}
      headerAccessory={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open my QR code"
          hitSlop={8}
          onPress={() => router.push('/my-qr')}
          style={({ pressed }) => [styles.qrHeaderBtn, pressed && styles.pressed]}
        >
          <Icon name="qr-code-outline" size={20} tint={color.ink} />
        </Pressable>
      }
      contentStyle={[styles.pageContent, compact && styles.compactContent]}
      scrollOnlyWhenNeeded onViewportHeight={setViewportHeight}>
      {planReturn ? (
        <Pressable accessibilityRole="button" onPress={returnToPlan}
          style={({ pressed }) => [styles.planReturnBar, pressed && { opacity: 0.72 }]}>
          <Icon name="chevron-back" size={16} tint={seasonal.accent} />
          <Strong style={styles.planReturnText}>Back to planning your journey</Strong>
          <Quiet style={styles.planReturnHint}>Draft saved</Quiet>
        </Pressable>
      ) : null}
      <FocusSettle style={{ gap: 14 }}>
      <SessionNotice />

      {data && (data.connectionRequests?.length ?? 0) > 0 ? (
        <View style={styles.pendingSection}>
          <Strong style={styles.addTitle}>Connection requests</Strong>
          {data.connectionRequests.map(req => (
            <View key={req.id} style={styles.pendingCard}>
              <View style={styles.pendingTop}>
                <Avatar name={req.name} portrait={req.avatar || undefined} size={40} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Strong style={{ fontSize: 16 }}>{req.name}</Strong>
                  <Quiet style={styles.detailText}>
                    {req.context_label ? `${req.context_label} · 1-to-1` : 'Wants to connect 1-to-1 · Live location stays off'}
                  </Quiet>
                </View>
              </View>
              <View style={styles.pendingActions}>
                <Button label="Accept" icon="checkmark" style={{ flex: 1, minHeight: 44 }} busy={action.busy}
                  onPress={() => respondConnection(req, true)} />
                <Button label="Decline" variant="secondary" style={{ flex: 1, minHeight: 44 }} disabled={action.busy}
                  onPress={() => respondConnection(req, false)} />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {data && data.pendingInvites.length > 0 ? (
        <View style={styles.pendingSection}>
          <Strong style={styles.addTitle}>Pending invitations</Strong>
          {data.pendingInvites.map(invite => (
            <View key={invite.id} style={styles.pendingCard}>
              <View style={styles.pendingTop}>
                <Avatar name={invite.inviter_name} size={40} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Strong style={{ fontSize: 16 }}>{invite.circle_name}</Strong>
                  <Quiet style={styles.detailText}>
                    Invited by {invite.inviter_name} · {invite.member_count} {invite.member_count === 1 ? 'member' : 'members'} · {expiryLabel(invite.expires_at)}
                  </Quiet>
                </View>
              </View>
              <View style={styles.pendingActions}>
                <Button label="Accept" icon="checkmark" style={{ flex: 1, minHeight: 44 }} busy={action.busy}
                  onPress={() => respondPending(invite, true)} />
                <Button label="Decline" variant="secondary" style={{ flex: 1, minHeight: 44 }} disabled={action.busy}
                  onPress={() => respondPending(invite, false)} />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {data ? (() => {
        const directPeople = data.circles.filter(isDirectCircle);
        const groupCircles = data.circles.filter(c => !isDirectCircle(c));
        return (
        <>
          {directPeople.length > 0 ? (
            <View style={styles.peopleSection}>
              <View style={styles.sectionHeaderRow}>
                <Strong style={styles.addTitle}>People</Strong>
                <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push('/my-qr')}>
                  <Strong style={{ fontSize: sf(13), color: seasonal.accent }}>+ Connect</Strong>
                </Pressable>
              </View>
              <View style={styles.peopleCard}>
                {directPeople.map((item, idx) => {
                  const peer = getDirectPeer(item, data.me.id);
                  const peerName = circleDisplayName(item, data.me.id);
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      onPress={() => router.push({ pathname: '/circle/[id]', params: { id: item.id } })}
                      style={({ pressed }) => [styles.directRow, idx > 0 && styles.memberDivider, pressed && styles.pressed]}
                    >
                      <Avatar name={peerName} portrait={peer?.avatar || undefined} size={40} />
                      <View style={styles.directCopy}>
                        <Strong numberOfLines={1} style={styles.directName}>{peerName}</Strong>
                        <Quiet style={styles.detailText}>1-to-1 · Updates only</Quiet>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Message ${peerName}`}
                        hitSlop={6}
                        onPress={() => peer && router.push({
                          pathname: '/conversation',
                          params: { thread: `dm:${peer.user_id}`, title: peerName, subtitle: 'Direct connection', avatarName: peerName },
                        })}
                        style={({ pressed }) => [styles.quickPill, pressed && styles.pressed]}
                      >
                        <Icon name="message-outline" size={16} tint={seasonal.accent} />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Plan journey with ${peerName}`}
                        hitSlop={6}
                        onPress={() => router.push({ pathname: '/plan-journey', params: { circleId: item.id } })}
                        style={({ pressed }) => [styles.quickPill, pressed && styles.pressed]}
                      >
                        <Icon name="route-outline" size={16} tint={color.ink} />
                      </Pressable>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {groupCircles.length > 0 && directPeople.length > 0 ? (
            <Strong style={styles.addTitle}>Circles</Strong>
          ) : null}

          {groupCircles.map((item, idx) => (
            <StaggerIn key={item.id} index={idx} style={styles.circleGroup}>
              <CircleCard circle={item} journeys={data.journeys} me={data.me.id} now={now} room={room}
                expanded={false} disabled={action.busy}
                onPress={() => {
                  setCreating(false);
                  action.clear();
                  router.push({ pathname: '/circle/[id]', params: { id: item.id } });
                }} />
            </StaggerIn>
          ))}

          {creating ? (
            <View style={styles.details}>
              <Strong>New circle</Strong>
              <Field label="Circle name" autoCapitalize="sentences" value={field} onChangeText={setField} autoCorrect={false} />
              <Button label="Create circle" onPress={createCircle} busy={action.busy} disabled={!field.trim()} />
              <Notice text={action.error} />
              <Button variant="link" label="Close" disabled={action.busy} onPress={() => { setCreating(false); setField(''); action.clear(); }} />
            </View>
          ) : (
            <View style={[styles.addSection, { gap: compact ? 7 : 10 + room * 6 }]}>
              <Strong style={styles.addTitle}>Add a circle</Strong>
              {templates.map(row => <View key={row[0].name} style={styles.tileRow}>
                {row.map(tile => <View key={tile.name} style={{ flex: 1 }}>
                  <PressScale accessibilityRole="button" accessibilityLabel={`Create circle: ${tile.name}`}
                  disabled={action.busy} onPress={() => {
                    setField(tile.icon === 'add' ? '' : tile.name);
                    setCreating(true);
                    action.clear();
                  }}
                  style={[
                    styles.tile,
                    tile.icon === 'add' && styles.customTile,
                    { minHeight: s(compact ? 96 : 108 + room * 28), padding: s(compact ? 11 : 13 + room * 3) },
                  ]}>
                  <View style={styles.tileTopRow}>
                    <View style={[styles.tileIcon, compact && styles.compactTileIcon, seasonal.isChristmas && { backgroundColor: seasonal.accentSoft }, tile.icon === 'add' && { backgroundColor: seasonal.accent }]}>
                      <Icon name={tile.icon} size={18} tint={tile.icon === 'add' ? color.white : seasonal.accent} />
                    </View>
                    <Icon name="add" size={16} tint={tile.icon === 'add' ? seasonal.accent : '#B8A8C8'} />
                  </View>
                  <Strong style={styles.tileName}>{tile.name}</Strong>
                  <Quiet style={styles.tileDetail}>{tile.detail}</Quiet>
                </PressScale>
                </View>)}
              </View>)}
              <Button variant="secondary" icon="qr-code-outline" label="Connect via QR or code" style={styles.joinButton} disabled={action.busy}
                onPress={() => router.push('/my-qr')} />
              <Button variant="link" icon="mail-open-outline" label="Have a Circle invite code?" disabled={action.busy}
                onPress={() => setJoining(true)} />
            </View>
          )}
        </>
        );
      })() : null}

      {joining ? (
        <JoinSheet
          onJoined={async joined => {
            setJoining(false);
            await refresh();
            router.push({ pathname: '/circle/[id]', params: { id: joined.id } });
          }}
          onClose={() => setJoining(false)}
        />
      ) : null}
      </FocusSettle>
    </Page>
  );
}

function CircleCard({ circle, journeys, me, now, room, expanded, disabled, onPress }: {
  circle: Circle; journeys: JourneySummary[]; me: number; now: number; room: number; expanded: boolean; disabled: boolean; onPress: () => void;
}) {
  const seasonal = useSeasonalTheme();
  const count = circle.members.length;
  const matching = journeys.filter(journey => journey.circle_id === circle.id);
  const updates = circle.members.flatMap(person => {
    if (person.user_id === me || !person.name.trim()) return [];
    const journey = matching.find(item => item.sender_id === person.user_id);
    if (!journey || journey.status === 'cancelled') return [];
    if (journey.status === 'arrived' && (!journey.closed_at || now - Date.parse(journey.closed_at) > 86_400_000)) return [];
    const name = person.name.trim().split(/\s/)[0];
    return [{
      id: person.user_id,
      tint: journey.status === 'overdue' ? '#AD3446' : journey.status === 'arrived' ? '#168475' : seasonal.accent,
      label: journey.status === 'overdue' ? `${name} is overdue`
        : journey.status === 'arrived' ? `${name} checked in safe`
          : journey.is_checkin ? `${name} has a check-in` : `${name} is on the way`,
    }];
  }).slice(0, 2);

  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} disabled={disabled} onPress={onPress}
      accessibilityLabel={[`${circle.name}, ${count} ${count === 1 ? 'member' : 'members'}`, 'Leave and arrive', 'Live location off',
        ...updates.map(update => update.label)].join('. ')}
      style={({ pressed }) => [
        styles.circleCard,
        expanded && styles.circleCardExpanded,
        { paddingVertical: s(15 + room * 4), gap: s(11 + room * 4) },
        pressed && styles.pressed,
      ]}>
      <View style={styles.cardHeader}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <AvatarStack names={circle.members.map(person => person.name)} size={36} />
        </View>
        <View style={styles.cardName}>
          <Strong numberOfLines={1} ellipsizeMode="tail" style={styles.circleName}>{circle.name}</Strong>
          <Quiet style={styles.detailText}>{count} {count === 1 ? 'member' : 'members'}</Quiet>
        </View>
        <View style={[styles.chevronPill, expanded && { backgroundColor: seasonal.accentSoft }]}>
          <Icon name={expanded ? 'chevron-down' : 'chevron-forward'} tint={expanded ? seasonal.accent : color.muted} size={16} />
        </View>
      </View>
      <View style={styles.chips}>
        <View style={[styles.chip, seasonal.isChristmas && { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder }]}><Icon name="arrow-forward" tint={seasonal.accent} size={12} /><Strong style={seasonal.isChristmas ? { fontSize: 12, color: seasonal.accentText } : styles.chipText}>Leave and arrive</Strong></View>
        <View style={[styles.chip, styles.privacyChip]}><Icon name="lock-closed-outline" tint="#6A5B7A" size={12} /><Strong style={styles.privacyText}>Live location off</Strong></View>
      </View>
      <View style={[styles.updates, updates.length > 0 && styles.updatesActive]}>
        {updates.length ? updates.map(update => <View key={update.id} style={styles.update}>
          <View style={[styles.dot, { backgroundColor: update.tint }]} /><Quiet style={{ ...styles.detailText, color: color.ink }}>{update.label}</Quiet>
        </View>) : <Quiet style={styles.detailText}>Quiet for now · No recent trip updates</Quiet>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pageContent: { paddingBottom: s(14), gap: s(14) },
  compactContent: { gap: s(10), paddingBottom: s(8) },
  heading: { gap: s(3) },
  pendingSection: { gap: s(8) },
  pendingCard: { backgroundColor: color.lilac, borderRadius: s(20), padding: s(15), gap: s(12), borderWidth: 1, borderColor: '#DED0F2' },
  pendingTop: { flexDirection: 'row', alignItems: 'center', gap: s(11) },
  pendingActions: { flexDirection: 'row', gap: s(8) },
  circleGroup: { gap: s(8) },
  circleCard: { backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: '#E9DFEE', borderRadius: s(22), paddingHorizontal: s(15) },
  circleCardExpanded: { borderColor: '#CBB8EE', backgroundColor: '#FFFFFF' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: s(12) },
  cardName: { flex: 1, minWidth: 0, gap: 1 },
  circleName: { fontSize: sf(18), lineHeight: sf(22) },
  chevronPill: { width: s(30), height: s(30), borderRadius: s(15), backgroundColor: '#F4EEF7', alignItems: 'center', justifyContent: 'center' },
  chevronPillExpanded: { backgroundColor: '#EEE6FA' },
  detailText: { fontSize: sf(12), lineHeight: sf(16) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: s(7) },
  chip: { flexDirection: 'row', alignItems: 'center', gap: s(5), minHeight: s(28), paddingHorizontal: s(10), borderRadius: 999, backgroundColor: '#EEE8FE' },
  chipText: { color: '#4420B8', fontSize: sf(11.5), lineHeight: sf(15) },
  privacyChip: { backgroundColor: '#F2EEF5' },
  privacyText: { color: '#5E506E', fontSize: sf(11.5), lineHeight: sf(15) },
  updates: { flexDirection: 'row', flexWrap: 'wrap', columnGap: s(14), rowGap: s(5), backgroundColor: '#F7F3FA', borderRadius: s(13), paddingHorizontal: s(11), paddingVertical: s(9) },
  updatesActive: { backgroundColor: '#F1ECFA' },
  update: { flexDirection: 'row', alignItems: 'center', gap: s(6) },
  dot: { width: s(7), height: s(7), borderRadius: s(4) },
  addSection: { marginTop: s(6) },
  addTitle: { fontSize: sf(16), lineHeight: sf(22) },
  tileRow: { flexDirection: 'row', gap: s(10) },
  tile: { flex: 1, minWidth: 0, backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: '#EAE0F0', borderRadius: s(20), justifyContent: 'space-between', gap: s(4) },
  customTile: { backgroundColor: '#F6F1FC', borderColor: '#D9C8F2' },
  tileTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: s(4) },
  tileIcon: { width: s(36), height: s(36), borderRadius: s(18), backgroundColor: '#EEE8FE', alignItems: 'center', justifyContent: 'center' },
  compactTileIcon: { width: s(32), height: s(32) },
  customIcon: { backgroundColor: color.violet },
  tileName: { fontSize: sf(15.5), lineHeight: sf(20) },
  tileDetail: { fontSize: sf(12), lineHeight: sf(16) },
  joinButton: { borderColor: '#DCCEEA', borderRadius: s(16), marginTop: s(4), backgroundColor: '#FFFCFA' },
  pressed: { opacity: 0.72 },
  details: { borderWidth: 1, borderColor: '#E5DAEE', borderRadius: s(20), padding: s(14), gap: s(12), backgroundColor: '#FFFCFA' },
  detailsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  detailsTitle: { fontSize: sf(15), color: color.ink },
  countBadge: { backgroundColor: color.lilac, paddingHorizontal: s(9), paddingVertical: s(3), borderRadius: 999 },
  countBadgeText: { fontSize: sf(11.5), color: color.lilacText },
  memberList: { borderRadius: s(14), backgroundColor: color.paper, borderWidth: 1, borderColor: '#EFE7F2', paddingHorizontal: s(11) },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: s(10), paddingVertical: s(10) },
  memberDivider: { borderTopWidth: 1, borderColor: '#EFE7F2' },
  memberCopy: { flex: 1, gap: 1 },
  ownerBadge: { backgroundColor: '#EEE8FE', paddingHorizontal: s(8), paddingVertical: s(3), borderRadius: 999 },
  ownerBadgeText: { fontSize: sf(10.5), color: color.violet },
  removePill: { backgroundColor: color.rose, paddingHorizontal: s(10), paddingVertical: s(5), borderRadius: 999 },
  removePillText: { fontSize: sf(11.5), color: color.red },
  dangerLinkRow: { alignSelf: 'center', paddingVertical: s(6), paddingHorizontal: s(12) },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#1C153A66' },
  confirmSheet: { padding: s(24), paddingBottom: s(38), gap: s(12), backgroundColor: '#FFFCFA', borderTopLeftRadius: s(28), borderTopRightRadius: s(28) },
  inviteBlock: { gap: s(8) },
  inviteCta: { flexDirection: 'row', alignItems: 'center', gap: s(10), backgroundColor: '#F3ECFB', borderRadius: s(14), paddingHorizontal: s(12), paddingVertical: s(11), borderWidth: 1, borderColor: '#E2D4F4' },
  inviteCtaIcon: { width: s(30), height: s(30), borderRadius: s(15), backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  pendingList: { borderTopWidth: 1, borderColor: color.line, paddingTop: s(10), gap: s(8) },
  pendingHeading: { fontSize: sf(11.5), letterSpacing: 0.6 },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: s(6), paddingVertical: s(4) },
  inviteMetaRow: { flexDirection: 'row', alignItems: 'center', gap: s(6) },
  statusBadge: { paddingHorizontal: s(7), paddingVertical: 2, borderRadius: 999 },
  statusAccepted: { backgroundColor: '#E3F3EE' },
  statusPending: { backgroundColor: '#EEE6FA' },
  statusMuted: { backgroundColor: '#F1EDF3' },
  rowAction: { minHeight: s(34), paddingHorizontal: s(6) },
  phoneToggleRow: { flexDirection: 'row', alignItems: 'center', gap: s(12), paddingTop: s(10), borderTopWidth: 1, borderColor: '#EFE7F2' },
  toggleTrack: { width: s(44), height: s(26), borderRadius: s(13), backgroundColor: '#D6CDD9', padding: s(3), justifyContent: 'center' },
  toggleTrackOn: { backgroundColor: color.violet },
  toggleThumb: { width: s(20), height: s(20), borderRadius: s(10), backgroundColor: '#FFFFFF' },
  toggleThumbOn: { alignSelf: 'flex-end' },
  planReturnBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    backgroundColor: color.lilac,
    borderWidth: 1,
    borderColor: '#C9B7F1',
    borderRadius: s(12),
    paddingHorizontal: s(12),
    paddingVertical: s(10),
  },
  planReturnText: { flex: 1, fontSize: sf(13.5), color: color.ink },
  planReturnHint: { fontSize: sf(11.5), color: color.violet },
  qrHeaderBtn: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: '#E5DAEE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  peopleSection: { gap: s(8) },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  peopleCard: {
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: '#E5DAEE',
    backgroundColor: '#FFFCFA',
    paddingHorizontal: s(13),
    paddingVertical: s(2),
  },
  directRow: { flexDirection: 'row', alignItems: 'center', gap: s(10), paddingVertical: s(11) },
  directCopy: { flex: 1, minWidth: 0, gap: 1 },
  directName: { fontSize: sf(15.5), color: color.ink },
  quickPill: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    backgroundColor: '#F6F1FA',
    borderWidth: 1,
    borderColor: '#E6DCF0',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
