import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Circle, InvitePreview, JourneySummary, PendingCircleInvite } from '../api';
import { expiryLabel, formatInviteCode, InviteSheet, JoinSheet, type ActiveInviteShare } from '../components/InviteSheets';
import { SessionNotice } from '../components/SessionNotice';
import { Avatar, AvatarStack, Button, color, Copy, Field, Icon, Notice, Page, Quiet, Row, Strong, Title, type IconName } from '../components/ui';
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
  const { api, data, profileName, refresh, refreshing } = useSession();
  const [viewportHeight, setViewportHeight] = useState(0);
  const action = useAction();
  const [selected, setSelected] = useState('');
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [inviteShare, setInviteShare] = useState<ActiveInviteShare | null | undefined>(undefined);
  const [circleInvites, setCircleInvites] = useState<{ circleId: string; items: PendingCircleInvite[] }>({ circleId: '', items: [] });
  const [field, setField] = useState('');
  const [now, setNow] = useState(Date.now);
  const compact = viewportHeight > 0 && viewportHeight < 590;
  const room = data?.circles.length === 1 && !selected && !creating
    ? Math.min(1.4, Math.max(0, (viewportHeight - 590) / 140)) : 0;
  const circle = data?.circles.find(item => item.id === selected);
  const member = circle?.members.find(item => item.user_id === data?.me.id);
  const isOwner = Boolean(circle && data && circle.owner_id === data.me.id);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const loadCircleInvites = useCallback(async () => {
    if (!api || !circle || !isOwner) return;
    const id = circle.id;
    try {
      const items = await api.circleInvites(id);
      setCircleInvites({ circleId: id, items });
    } catch {
      setCircleInvites({ circleId: id, items: [] });
    }
  }, [api, circle, isOwner]);

  useEffect(() => {
    let active = true;
    if (!api || !circle || !isOwner) return;
    const id = circle.id;
    void api.circleInvites(id).then(items => {
      if (active) setCircleInvites({ circleId: id, items });
    }).catch(() => {
      if (active) setCircleInvites({ circleId: id, items: [] });
    });
    return () => { active = false; };
  }, [api, circle, isOwner]);

  const pendingForCircle = circle && isOwner && circleInvites.circleId === circle.id ? circleInvites.items : [];

  const createCircle = () => {
    if (!api || !field.trim()) return;
    void action.run(async () => {
      const created = await api.createCircle(field.trim());
      setSelected(created.id);
      setCreating(false);
      setField('');
      await refresh();
    });
  };

  const respondPending = (invite: InvitePreview, accept: boolean) => {
    if (!api) return;
    void action.run(async () => {
      if (accept) {
        const joined = await api.acceptInvite({ invite_id: invite.id });
        setSelected(joined.id);
      } else {
        await api.declineInvite(invite.id);
      }
      await refresh();
    });
  };

  const revokePending = (inviteId: number) => {
    if (!api || !circle) return;
    void action.run(async () => {
      await api.revokeInvite(circle.id, inviteId);
      await loadCircleInvites();
    });
  };

  return (
    <Page onRefresh={() => void refresh().then(() => loadCircleInvites())} refreshing={refreshing} profile={profileName}
      contentStyle={[styles.pageContent, compact && styles.compactContent]}
      scrollOnlyWhenNeeded onViewportHeight={setViewportHeight}>
      <View style={styles.heading}>
        <Title compact>Circles of care</Title>
        <Copy>Choose who gets your trip updates.</Copy>
      </View>
      <SessionNotice />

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

      {data ? (
        <>
          {data.circles.map(item => (
            <View key={item.id} style={styles.circleGroup}>
              <CircleCard circle={item} journeys={data.journeys} me={data.me.id} now={now} room={room}
                expanded={selected === item.id} disabled={action.busy}
                onPress={() => { setSelected(selected === item.id ? '' : item.id); setCreating(false); action.clear(); }} />
              {circle?.id === item.id ? (
                <View style={styles.details}>
                  <Strong>{circle.name} members</Strong>
                  {circle.members.map(person => (
                    <Row key={person.user_id} title={person.name || 'Circle member'}
                      detail={person.user_id === data.me.id ? 'You' : undefined} leading={<Avatar name={person.name} size={32} />} />
                  ))}

                  {isOwner ? (
                    <View style={styles.inviteBlock}>
                      <Button variant="link" label="Invite someone" icon="person-add-outline" disabled={action.busy}
                        onPress={() => setInviteShare(null)} />
                      {pendingForCircle.length > 0 ? (
                        <View style={styles.pendingList}>
                          <Quiet style={styles.pendingHeading}>Invitations</Quiet>
                          {pendingForCircle.map(inv => {
                            const pending = inv.status === 'pending';
                            const statusLabel = inv.status === 'accepted'
                              ? 'Accepted'
                              : inv.status === 'declined'
                                ? 'Declined'
                                : inv.status === 'expired'
                                  ? 'Expired'
                                  : expiryLabel(inv.expires_at);
                            return (
                              <View key={inv.id} style={styles.pendingRow}>
                                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                                  <Strong style={{ fontSize: 14 }}>{inv.email || 'Shareable link'}</Strong>
                                  <Quiet style={inv.status === 'accepted' ? { ...styles.detailText, color: '#168475' } : styles.detailText}>
                                    {inv.short_code ? `${formatInviteCode(inv.short_code)} · ` : ''}{statusLabel}
                                  </Quiet>
                                </View>
                                {pending && inv.short_code ? (
                                  <Button label="QR" variant="link" style={styles.rowAction} disabled={action.busy}
                                    onPress={() => setInviteShare({
                                      shortCode: inv.short_code ?? '',
                                      email: inv.email || undefined,
                                      expiresAt: inv.expires_at,
                                    })} />
                                ) : null}
                                <Button label={pending ? 'Cancel' : 'Clear'} variant="link" style={styles.rowAction} disabled={action.busy}
                                  onPress={() => revokePending(inv.id)} />
                              </View>
                            );
                          })}
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  {member && api ? <Button variant="secondary"
                    label={member.share_phone ? 'Stop sharing my phone number' : 'Share my phone number with this circle'}
                    busy={action.busy} disabled={!data.me.phone_number && !member.share_phone}
                    onPress={() => {
                      void action.run(async () => { await api.sharePhone(circle.id, !member.share_phone); await refresh(); });
                    }} /> : null}
                  {member && !data.me.phone_number ? <Quiet>Add your phone number under You before sharing it.</Quiet> : null}
                  <Notice text={action.error} />
                </View>
              ) : null}
            </View>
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
                {row.map(tile => <Pressable key={tile.name} accessibilityRole="button" accessibilityLabel={`Create circle: ${tile.name}`}
                  disabled={action.busy} onPress={() => {
                    setSelected('');
                    setField(tile.icon === 'add' ? '' : tile.name);
                    setCreating(true);
                    action.clear();
                  }}
                  style={({ pressed }) => [styles.tile, { minHeight: compact ? 93 : 104 + room * 34, padding: compact ? 8 : 11 + room * 4 }, pressed && styles.pressed]}>
                  <View style={[styles.tileIcon, compact && styles.compactTileIcon, tile.icon === 'add' && styles.customIcon]}>
                    <Icon name={tile.icon} size={18} tint={tile.icon === 'add' ? color.white : color.violet} />
                  </View>
                  <Strong style={styles.tileName}>{tile.name}</Strong>
                  <Quiet style={styles.tileDetail}>{tile.detail}</Quiet>
                </Pressable>)}
              </View>)}
              <Button variant="secondary" label="Join with an invitation" style={styles.joinButton} disabled={action.busy}
                onPress={() => { setSelected(''); setJoining(true); }} />
            </View>
          )}
        </>
      ) : null}

      {circle && inviteShare !== undefined ? (
        <InviteSheet
          key={`${circle.id}:${inviteShare?.shortCode ?? 'new'}`}
          circle={circle}
          initialShare={inviteShare}
          onCreated={loadCircleInvites}
          onClose={() => setInviteShare(undefined)}
        />
      ) : null}

      {joining ? (
        <JoinSheet
          onJoined={async joined => {
            setSelected(joined.id);
            setJoining(false);
            await refresh();
          }}
          onClose={() => setJoining(false)}
        />
      ) : null}
    </Page>
  );
}

function CircleCard({ circle, journeys, me, now, room, expanded, disabled, onPress }: {
  circle: Circle; journeys: JourneySummary[]; me: number; now: number; room: number; expanded: boolean; disabled: boolean; onPress: () => void;
}) {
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
      tint: journey.status === 'overdue' ? '#AD3446' : journey.status === 'arrived' ? '#168475' : color.violet,
      label: journey.status === 'overdue' ? `${name} is overdue`
        : journey.status === 'arrived' ? `${name} checked in safe`
          : journey.is_checkin ? `${name} has a check-in` : `${name} is on the way`,
    }];
  }).slice(0, 2);

  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} disabled={disabled} onPress={onPress}
      accessibilityLabel={[`${circle.name}, ${count} ${count === 1 ? 'member' : 'members'}`, 'Leave and arrive', 'Live location off',
        ...updates.map(update => update.label)].join('. ')}
      style={({ pressed }) => [styles.circleCard, { paddingVertical: 13 + room * 5, gap: 10 + room * 5 }, pressed && styles.pressed]}>
      <View style={styles.cardHeader}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <AvatarStack names={circle.members.map(person => person.name)} size={31} />
        </View>
        <View style={styles.cardName}>
          <Strong style={styles.circleName}>{circle.name}</Strong>
          <Quiet style={styles.detailText}>{count} {count === 1 ? 'member' : 'members'}</Quiet>
        </View>
        <Icon name={expanded ? 'chevron-down' : 'chevron-forward'} tint={color.muted} size={19} />
      </View>
      <View style={styles.chips}>
        <View style={styles.chip}><Icon name="arrow-forward" tint={color.violet} size={13} /><Strong style={styles.chipText}>Leave and arrive</Strong></View>
        <View style={[styles.chip, styles.privacyChip]}><Icon name="lock-closed-outline" tint={color.muted} size={13} /><Strong style={styles.privacyText}>Live location off</Strong></View>
      </View>
      <View style={styles.updates}>
        {updates.length ? updates.map(update => <View key={update.id} style={styles.update}>
          <View style={[styles.dot, { backgroundColor: update.tint }]} /><Quiet style={styles.detailText}>{update.label}</Quiet>
        </View>) : <Quiet style={styles.detailText}>No recent trip updates</Quiet>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pageContent: { paddingBottom: 8 },
  compactContent: { gap: 10, paddingBottom: 6 },
  heading: { gap: 3 },
  pendingSection: { gap: 8 },
  pendingCard: { backgroundColor: color.lilac, borderRadius: 18, padding: 14, gap: 12 },
  pendingTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  pendingActions: { flexDirection: 'row', gap: 8 },
  circleGroup: { gap: 9 },
  circleCard: { backgroundColor: '#FFFEFE', borderWidth: 1, borderColor: '#EBE3F2', borderRadius: 19, paddingHorizontal: 13 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardName: { flex: 1, minWidth: 0 },
  circleName: { fontSize: 17, lineHeight: 22 },
  detailText: { fontSize: 12, lineHeight: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 27, paddingHorizontal: 8, borderRadius: 15, backgroundColor: '#EEE8FE' },
  chipText: { color: '#4420B8', fontSize: 11, lineHeight: 15 },
  privacyChip: { backgroundColor: '#EFECF4' },
  privacyText: { color: '#554866', fontSize: 11, lineHeight: 15 },
  updates: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 13, rowGap: 4, borderTopWidth: 1, borderColor: '#EEE8F2', paddingTop: 9 },
  update: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  addSection: { marginTop: 3 },
  addTitle: { fontSize: 16, lineHeight: 22 },
  tileRow: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, minWidth: 0, borderWidth: 1, borderStyle: 'dashed', borderColor: '#DCCFED', borderRadius: 17 },
  tileIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#EEE8FE', alignItems: 'center', justifyContent: 'center', marginBottom: 7 },
  compactTileIcon: { width: 32, height: 32, marginBottom: 5 },
  customIcon: { backgroundColor: color.violet },
  tileName: { fontSize: 15, lineHeight: 20 },
  tileDetail: { fontSize: 12, lineHeight: 16 },
  joinButton: { borderColor: '#E1D5EF', borderRadius: 14, marginTop: 2 },
  pressed: { opacity: 0.72 },
  details: { borderWidth: 1, borderColor: color.line, borderRadius: 14, padding: 12, gap: 8, backgroundColor: '#FFFCFA' },
  inviteBlock: { gap: 6 },
  pendingList: { borderTopWidth: 1, borderColor: color.line, paddingTop: 8, gap: 6 },
  pendingHeading: { fontSize: 12 },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  rowAction: { minHeight: 38, paddingHorizontal: 6 },
});
