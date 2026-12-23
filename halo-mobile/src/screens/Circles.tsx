import { router, useNavigation } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';

import type { Circle, InvitePreview, JourneySummary, PendingCircleInvite } from '../api';
import { expiryLabel, formatInviteCode, InviteSheet, JoinSheet, type ActiveInviteShare } from '../components/InviteSheets';
import { SessionNotice } from '../components/SessionNotice';
import { Avatar, AvatarStack, Button, color, Copy, Field, Icon, Notice, Page, Quiet, Strong, Title, type IconName } from '../components/ui';
import { clearPlanReturnTarget, getPlanReturnTarget } from '../plan-draft';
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
  const { api, data, profileName, refresh, refreshing } = useSession();
  const [viewportHeight, setViewportHeight] = useState(0);
  const action = useAction();
  const [selected, setSelected] = useState('');
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [inviteShare, setInviteShare] = useState<ActiveInviteShare | null | undefined>(undefined);
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'delete'; circle: Circle }
    | { kind: 'leave'; circle: Circle }
    | { kind: 'remove'; circle: Circle; userId: number; name: string }
    | null
  >(null);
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
    const unsub = (navigation as { addListener?: (e: string, cb: () => void) => () => void }).addListener?.(
      'tabPress',
      () => {
        setSelected('');
        setCreating(false);
        setJoining(false);
      },
    );
    return () => { unsub?.(); };
  }, [navigation]);

  useEffect(() => {
    if (Platform.OS !== 'android' || (!selected && !creating && !joining)) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (joining) setJoining(false);
      else if (creating) setCreating(false);
      else if (selected) setSelected('');
      return true;
    });
    return () => sub.remove();
  }, [creating, joining, selected]);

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
    <Page onRefresh={() => void refresh().then(() => loadCircleInvites())} refreshing={refreshing} profile={profileName}
      onProfilePress={() => router.navigate('/account')}
      contentStyle={[styles.pageContent, compact && styles.compactContent]}
      scrollOnlyWhenNeeded onViewportHeight={setViewportHeight}>
      {planReturn ? (
        <Pressable accessibilityRole="button" onPress={returnToPlan}
          style={({ pressed }) => [styles.planReturnBar, pressed && { opacity: 0.72 }]}>
          <Icon name="chevron-back" size={16} tint={color.violet} />
          <Strong style={styles.planReturnText}>Back to planning your journey</Strong>
          <Quiet style={styles.planReturnHint}>Draft saved</Quiet>
        </Pressable>
      ) : null}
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
                  <View style={styles.detailsHeader}>
                    <Strong style={styles.detailsTitle}>{circle.name} members</Strong>
                    <View style={styles.countBadge}>
                      <Strong style={styles.countBadgeText}>{circle.members.length}</Strong>
                    </View>
                  </View>

                  <View style={styles.memberList}>
                    {circle.members.map((person, idx) => (
                      <View key={person.user_id} style={[styles.memberRow, idx > 0 && styles.memberDivider]}>
                        <Avatar name={person.name} size={34} />
                        <View style={styles.memberCopy}>
                          <Strong style={{ fontSize: 14.5 }}>{person.name || 'Circle member'}</Strong>
                          <Quiet style={styles.detailText}>
                            {person.user_id === data.me.id ? 'You' : person.user_id === circle.owner_id ? 'Circle organiser' : 'Member'}
                          </Quiet>
                        </View>
                        {person.user_id === circle.owner_id ? (
                          <View style={styles.ownerBadge}>
                            <Strong style={styles.ownerBadgeText}>Owner</Strong>
                          </View>
                        ) : isOwner ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Remove ${person.name || 'member'}`}
                            disabled={action.busy}
                            onPress={() => {
                              action.clear();
                              setConfirmAction({
                                kind: 'remove',
                                circle,
                                userId: person.user_id,
                                name: person.name || 'Circle member',
                              });
                            }}
                            hitSlop={8}
                            style={({ pressed }) => [styles.removePill, pressed && styles.pressed]}
                          >
                            <Strong style={styles.removePillText}>Remove</Strong>
                          </Pressable>
                        ) : null}
                      </View>
                    ))}
                  </View>

                  {isOwner ? (
                    <View style={styles.inviteBlock}>
                      <Pressable
                        accessibilityRole="button"
                        disabled={action.busy}
                        onPress={() => setInviteShare(null)}
                        style={({ pressed }) => [styles.inviteCta, pressed && styles.pressed]}
                      >
                        <View style={styles.inviteCtaIcon}>
                          <Icon name="person-add-outline" size={16} tint={color.violet} />
                        </View>
                        <Strong style={{ flex: 1, fontSize: 14.5, color: color.violet }}>Invite someone</Strong>
                        <Icon name="chevron-forward" size={16} tint={color.violet} />
                      </Pressable>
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
                            const badgeStyle = inv.status === 'accepted'
                              ? styles.statusAccepted
                              : pending
                                ? styles.statusPending
                                : styles.statusMuted;
                            return (
                              <View key={inv.id} style={styles.pendingRow}>
                                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                                  <Strong style={{ fontSize: 14 }}>{inv.email || 'Shareable link'}</Strong>
                                  <View style={styles.inviteMetaRow}>
                                    <View style={[styles.statusBadge, badgeStyle]}>
                                      <Strong style={{
                                        fontSize: 10.5,
                                        color: inv.status === 'accepted' ? '#16745D' : pending ? color.lilacText : color.muted,
                                      }}>{statusLabel}</Strong>
                                    </View>
                                    {inv.short_code ? (
                                      <Quiet style={styles.detailText}>{formatInviteCode(inv.short_code)}</Quiet>
                                    ) : null}
                                  </View>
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

                  {member && api ? (
                    <Pressable
                      accessibilityRole="switch"
                      accessibilityState={{ checked: member.share_phone, disabled: !data.me.phone_number && !member.share_phone }}
                      disabled={action.busy || (!data.me.phone_number && !member.share_phone)}
                      onPress={() => {
                        void action.run(async () => { await api.sharePhone(circle.id, !member.share_phone); await refresh(); });
                      }}
                      style={({ pressed }) => [styles.phoneToggleRow, pressed && styles.pressed]}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <Strong style={{ fontSize: 14 }}>Share my phone number</Strong>
                        <Quiet style={styles.detailText}>
                          {!data.me.phone_number
                            ? 'Add your number under You first'
                            : member.share_phone
                              ? 'Visible to this circle'
                              : 'Hidden from this circle'}
                        </Quiet>
                      </View>
                      <View style={[styles.toggleTrack, member.share_phone && styles.toggleTrackOn]}>
                        <View style={[styles.toggleThumb, member.share_phone && styles.toggleThumbOn]} />
                      </View>
                    </Pressable>
                  ) : null}
                  <Notice text={action.error} />
                  <Pressable
                    accessibilityRole="button"
                    disabled={action.busy}
                    onPress={() => {
                      action.clear();
                      setConfirmAction(isOwner ? { kind: 'delete', circle } : { kind: 'leave', circle });
                    }}
                    style={({ pressed }) => [styles.dangerLinkRow, pressed && styles.pressed]}
                  >
                    <Strong style={{ fontSize: 13.5, color: color.red }}>
                      {isOwner ? 'Delete circle' : 'Leave circle'}
                    </Strong>
                  </Pressable>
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
                  style={({ pressed }) => [
                    styles.tile,
                    tile.icon === 'add' && styles.customTile,
                    { minHeight: compact ? 96 : 108 + room * 28, padding: compact ? 11 : 13 + room * 3 },
                    pressed && styles.pressed,
                  ]}>
                  <View style={styles.tileTopRow}>
                    <View style={[styles.tileIcon, compact && styles.compactTileIcon, tile.icon === 'add' && styles.customIcon]}>
                      <Icon name={tile.icon} size={18} tint={tile.icon === 'add' ? color.white : color.violet} />
                    </View>
                    <Icon name="add" size={16} tint={tile.icon === 'add' ? color.violet : '#B8A8C8'} />
                  </View>
                  <Strong style={styles.tileName}>{tile.name}</Strong>
                  <Quiet style={styles.tileDetail}>{tile.detail}</Quiet>
                </Pressable>)}
              </View>)}
              <Button variant="secondary" icon="mail-open-outline" label="Join with an invitation" style={styles.joinButton} disabled={action.busy}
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

      {confirmAction && api ? (
        <Modal transparent animationType="fade" onRequestClose={() => !action.busy && setConfirmAction(null)}>
          <View style={styles.modalBackdrop}>
            <Pressable style={{ flex: 1 }} disabled={action.busy} onPress={() => setConfirmAction(null)} />
            <View style={styles.confirmSheet}>
              <Title compact>
                {confirmAction.kind === 'delete'
                  ? `Delete ${confirmAction.circle.name}?`
                  : confirmAction.kind === 'leave'
                    ? `Leave ${confirmAction.circle.name}?`
                    : `Remove ${confirmAction.name}?`}
              </Title>
              <Quiet>
                {confirmAction.kind === 'delete'
                  ? 'This permanently removes the circle, invitations, and shared access for all members.'
                  : confirmAction.kind === 'leave'
                    ? 'You will stop receiving updates from this circle and your phone number will stop being shared.'
                    : `${confirmAction.name} will lose access to ${confirmAction.circle.name} updates.`}
              </Quiet>
              <Notice text={action.error} />
              <Button
                variant="danger"
                busy={action.busy}
                label={
                  confirmAction.kind === 'delete'
                    ? 'Delete circle'
                    : confirmAction.kind === 'leave'
                      ? 'Leave circle'
                      : 'Remove member'
                }
                onPress={() => {
                  void action.run(async () => {
                    if (confirmAction.kind === 'delete') {
                      await api.deleteCircle(confirmAction.circle.id);
                      setSelected('');
                    } else if (confirmAction.kind === 'leave') {
                      await api.leaveCircle(confirmAction.circle.id);
                      setSelected('');
                    } else {
                      await api.removeMember(confirmAction.circle.id, confirmAction.userId);
                    }
                    setConfirmAction(null);
                    await refresh();
                  });
                }}
              />
              <Button variant="link" label="Cancel" disabled={action.busy} onPress={() => setConfirmAction(null)} />
            </View>
          </View>
        </Modal>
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
      style={({ pressed }) => [
        styles.circleCard,
        expanded && styles.circleCardExpanded,
        { paddingVertical: 15 + room * 4, gap: 11 + room * 4 },
        pressed && styles.pressed,
      ]}>
      <View style={styles.cardHeader}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <AvatarStack names={circle.members.map(person => person.name)} size={36} />
        </View>
        <View style={styles.cardName}>
          <Strong style={styles.circleName}>{circle.name}</Strong>
          <Quiet style={styles.detailText}>{count} {count === 1 ? 'member' : 'members'}</Quiet>
        </View>
        <View style={[styles.chevronPill, expanded && styles.chevronPillExpanded]}>
          <Icon name={expanded ? 'chevron-down' : 'chevron-forward'} tint={expanded ? color.violet : color.muted} size={16} />
        </View>
      </View>
      <View style={styles.chips}>
        <View style={styles.chip}><Icon name="arrow-forward" tint={color.violet} size={12} /><Strong style={styles.chipText}>Leave and arrive</Strong></View>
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
  pageContent: { paddingBottom: 14, gap: 14 },
  compactContent: { gap: 10, paddingBottom: 8 },
  heading: { gap: 3 },
  pendingSection: { gap: 8 },
  pendingCard: { backgroundColor: color.lilac, borderRadius: 20, padding: 15, gap: 12, borderWidth: 1, borderColor: '#DED0F2' },
  pendingTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  pendingActions: { flexDirection: 'row', gap: 8 },
  circleGroup: { gap: 8 },
  circleCard: { backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: '#E9DFEE', borderRadius: 22, paddingHorizontal: 15 },
  circleCardExpanded: { borderColor: '#CBB8EE', backgroundColor: '#FFFFFF' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardName: { flex: 1, minWidth: 0, gap: 1 },
  circleName: { fontSize: 18, lineHeight: 22 },
  chevronPill: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#F4EEF7', alignItems: 'center', justifyContent: 'center' },
  chevronPillExpanded: { backgroundColor: '#EEE6FA' },
  detailText: { fontSize: 12, lineHeight: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 28, paddingHorizontal: 10, borderRadius: 999, backgroundColor: '#EEE8FE' },
  chipText: { color: '#4420B8', fontSize: 11.5, lineHeight: 15 },
  privacyChip: { backgroundColor: '#F2EEF5' },
  privacyText: { color: '#5E506E', fontSize: 11.5, lineHeight: 15 },
  updates: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 5, backgroundColor: '#F7F3FA', borderRadius: 13, paddingHorizontal: 11, paddingVertical: 9 },
  updatesActive: { backgroundColor: '#F1ECFA' },
  update: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  addSection: { marginTop: 6 },
  addTitle: { fontSize: 16, lineHeight: 22 },
  tileRow: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, minWidth: 0, backgroundColor: '#FFFCFA', borderWidth: 1, borderColor: '#EAE0F0', borderRadius: 20, justifyContent: 'space-between', gap: 4 },
  customTile: { backgroundColor: '#F6F1FC', borderColor: '#D9C8F2' },
  tileTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  tileIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#EEE8FE', alignItems: 'center', justifyContent: 'center' },
  compactTileIcon: { width: 32, height: 32 },
  customIcon: { backgroundColor: color.violet },
  tileName: { fontSize: 15.5, lineHeight: 20 },
  tileDetail: { fontSize: 12, lineHeight: 16 },
  joinButton: { borderColor: '#DCCEEA', borderRadius: 16, marginTop: 4, backgroundColor: '#FFFCFA' },
  pressed: { opacity: 0.72 },
  details: { borderWidth: 1, borderColor: '#E5DAEE', borderRadius: 20, padding: 14, gap: 12, backgroundColor: '#FFFCFA' },
  detailsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  detailsTitle: { fontSize: 15, color: color.ink },
  countBadge: { backgroundColor: color.lilac, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  countBadgeText: { fontSize: 11.5, color: color.lilacText },
  memberList: { borderRadius: 14, backgroundColor: color.paper, borderWidth: 1, borderColor: '#EFE7F2', paddingHorizontal: 11 },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  memberDivider: { borderTopWidth: 1, borderColor: '#EFE7F2' },
  memberCopy: { flex: 1, gap: 1 },
  ownerBadge: { backgroundColor: '#EEE8FE', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  ownerBadgeText: { fontSize: 10.5, color: color.violet },
  removePill: { backgroundColor: color.rose, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  removePillText: { fontSize: 11.5, color: color.red },
  dangerLinkRow: { alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 12 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#1C153A66' },
  confirmSheet: { padding: 24, paddingBottom: 38, gap: 12, backgroundColor: '#FFFCFA', borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  inviteBlock: { gap: 8 },
  inviteCta: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#F3ECFB', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 11, borderWidth: 1, borderColor: '#E2D4F4' },
  inviteCtaIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  pendingList: { borderTopWidth: 1, borderColor: color.line, paddingTop: 10, gap: 8 },
  pendingHeading: { fontSize: 11.5, letterSpacing: 0.6 },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  inviteMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  statusAccepted: { backgroundColor: '#E3F3EE' },
  statusPending: { backgroundColor: '#EEE6FA' },
  statusMuted: { backgroundColor: '#F1EDF3' },
  rowAction: { minHeight: 34, paddingHorizontal: 6 },
  phoneToggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 10, borderTopWidth: 1, borderColor: '#EFE7F2' },
  toggleTrack: { width: 44, height: 26, borderRadius: 13, backgroundColor: '#D6CDD9', padding: 3, justifyContent: 'center' },
  toggleTrackOn: { backgroundColor: color.violet },
  toggleThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF' },
  toggleThumbOn: { alignSelf: 'flex-end' },
  planReturnBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: color.lilac,
    borderWidth: 1,
    borderColor: '#C9B7F1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  planReturnText: { flex: 1, fontSize: 13.5, color: color.ink },
  planReturnHint: { fontSize: 11.5, color: color.violet },
});
