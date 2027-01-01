import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, View } from 'react-native';

import { getDirectPeer, isDirectCircle, type Circle, type PendingCircleInvite } from '../api';
import { ChatInfoView } from '../components/ChatInfoSheet';
import { expiryLabel, formatInviteCode, InviteSheet, type ActiveInviteShare } from '../components/InviteSheets';
import { SessionNotice } from '../components/SessionNotice';
import { Avatar, AvatarStack, Button, color, Field, Icon, Notice, Page, Quiet, Strong, Title } from '../components/ui';
import { useAction, useSession } from '../session';

import { s, sf } from '../layout';
export default function CircleDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { account } = useSession();
  return <CircleDetailsContent key={`${account ?? 'local'}/${id ?? ''}`} circleId={id ?? ''} />;
}

function CircleDetailsContent({ circleId }: { circleId: string }) {
  const { api, data, refresh, refreshing } = useSession();
  const action = useAction();
  const [circleInvites, setCircleInvites] = useState<PendingCircleInvite[]>([]);
  const [inviteShare, setInviteShare] = useState<ActiveInviteShare | null | undefined>(undefined);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [editingMembers, setEditingMembers] = useState(false);
  const [selectedMember, setSelectedMember] = useState<{ userId: number; name: string } | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'delete'; circle: Circle }
    | { kind: 'leave'; circle: Circle }
    | { kind: 'remove'; circle: Circle; userId: number; name: string }
    | null
  >(null);

  const circle = data?.circles.find(item => item.id === circleId);
  const member = circle?.members.find(item => item.user_id === data?.me.id);
  const isDirect = isDirectCircle(circle);
  const directPeer = circle && isDirect ? getDirectPeer(circle, data?.me.id) : undefined;
  const isOwner = Boolean(circle && data && !isDirect && circle.owner_id === data.me.id);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/circles'));

  const loadCircleInvites = useCallback(async () => {
    if (!api || !circle || !isOwner) return;
    try {
      const items = await api.circleInvites(circle.id);
      setCircleInvites(items);
    } catch {
      setCircleInvites([]);
    }
  }, [api, circle, isOwner]);

  useEffect(() => {
    let active = true;
    if (!api || !circle || !isOwner) return;
    void api.circleInvites(circle.id).then(items => {
      if (active) setCircleInvites(items);
    }).catch(() => {
      if (active) setCircleInvites([]);
    });
    return () => { active = false; };
  }, [api, circle, isOwner]);

  const revokePending = (inviteId: number) => {
    if (!api || !circle) return;
    void action.run(async () => {
      await api.revokeInvite(circle.id, inviteId);
      await loadCircleInvites();
    });
  };

  if (!data) {
    return (
      <Page onBack={back} headerTitle="Circle" contentStyle={styles.pageContent}>
        <SessionNotice />
      </Page>
    );
  }

  if (!circle) {
    return (
      <Page onBack={back} headerTitle="Circle not found" contentStyle={styles.pageContent}>
        <Quiet>This circle may have been deleted or you no longer belong to it.</Quiet>
        <Button label="Back to Circles" onPress={() => router.replace('/circles')} />
      </Page>
    );
  }

  const circleJourneys = data.journeys
    .filter(journey => journey.circle_id === circle.id)
    .slice(0, 3);
  const memberNames = circle.members.map(person => person.name || 'Circle member');

  if (selectedMember) {
    return (
      <ChatInfoView
        thread={`dm:${selectedMember.userId}`}
        title={selectedMember.name}
        subtitle="Circle member"
        avatarName={selectedMember.name}
        showMedia={false}
        backLabel="Back to circle"
        onBack={() => setSelectedMember(null)}
        onMessage={() => {
          const target = selectedMember;
          setSelectedMember(null);
          router.push({
            pathname: '/conversation',
            params: {
              thread: `dm:${target.userId}`,
              title: target.name,
              subtitle: 'Direct message',
              avatarName: target.name,
            },
          });
        }}
      />
    );
  }

  if (isDirect && directPeer) {
    const peerName = directPeer.name || 'Halo user';
    return (
      <Page onBack={back} headerTitle={peerName} onRefresh={() => void refresh()} refreshing={refreshing} contentStyle={styles.pageContent}>
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <Avatar name={peerName} portrait={directPeer.avatar || undefined} size={52} />
            <View style={styles.memberBadge}>
              <Strong style={styles.memberBadgeText}>1-to-1</Strong>
            </View>
          </View>
          <Quiet>Updates only · Live location stays off</Quiet>
          <View style={styles.heroActions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/plan-journey', params: { circleId: circle.id } })}
              style={({ pressed }) => [styles.heroActionPrimary, pressed && styles.pressed]}
            >
              <Icon name="route-outline" size={16} tint={color.white} />
              <Strong style={styles.heroActionPrimaryText}>Plan journey</Strong>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({
                pathname: '/conversation',
                params: { thread: `dm:${directPeer.user_id}`, title: peerName, subtitle: 'Direct connection', avatarName: peerName },
              })}
              style={({ pressed }) => [styles.heroActionSecondary, pressed && styles.pressed]}
            >
              <Icon name="message-outline" size={16} tint={color.violet} />
              <Strong style={styles.heroActionSecondaryText}>Message</Strong>
            </Pressable>
          </View>
        </View>

        <Notice text={action.error} />

        <View style={styles.card}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setConfirmAction({ kind: 'leave', circle })}
            style={({ pressed }) => [styles.activityRow, pressed && styles.pressed]}
          >
            <Icon name="close-circle-outline" size={18} tint={color.red} />
            <Strong style={{ color: color.red, flex: 1 }}>Disconnect {peerName}</Strong>
          </Pressable>
        </View>

        {confirmAction ? (
          <Modal transparent animationType="fade" onRequestClose={() => !action.busy && setConfirmAction(null)}>
            <View style={styles.modalBackdrop}>
              <Pressable style={{ flex: 1 }} accessibilityLabel="Close" disabled={action.busy} onPress={() => setConfirmAction(null)} />
              <View style={styles.confirmSheet}>
                <Title compact>Disconnect {peerName}?</Title>
                <Quiet>You’ll stop sharing trip updates with each other. You can reconnect anytime using QR.</Quiet>
                <Notice text={action.error} />
                <Button
                  variant="danger"
                  label="Disconnect"
                  busy={action.busy}
                  onPress={() => void action.run(async () => {
                    await api!.leaveCircle(circle.id);
                    setConfirmAction(null);
                    await refresh();
                    router.replace('/circles');
                  })}
                />
                <Button variant="link" label="Cancel" disabled={action.busy} onPress={() => setConfirmAction(null)} />
              </View>
            </View>
          </Modal>
        ) : null}
      </Page>
    );
  }

  return (
    <Page
      onBack={back}
      headerTitle={circle.name}
      onRefresh={() => void refresh().then(() => loadCircleInvites())}
      refreshing={refreshing}
      contentStyle={styles.pageContent}
    >
      {/* Hero */}
      <View style={styles.heroCard}>
        <View style={styles.heroTop}>
          <AvatarStack names={memberNames} size={40} />
          <View style={styles.heroTopRight}>
            <View style={isOwner ? styles.ownerBadge : styles.memberBadge}>
              <Strong style={isOwner ? styles.ownerBadgeText : styles.memberBadgeText}>
                {isOwner ? 'Owner' : 'Member'}
              </Strong>
            </View>
            {isOwner ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Rename circle"
                hitSlop={8}
                onPress={() => {
                  action.clear();
                  setRenameDraft(circle.name);
                  setRenaming(true);
                }}
                style={({ pressed }) => [styles.renameIconBtn, pressed && styles.pressed]}
              >
                <Icon name="pencil-outline" size={16} tint={color.violet} />
              </Pressable>
            ) : null}
          </View>
        </View>
        <View style={styles.heroMetaRow}>
          <Strong style={styles.heroCount}>
            {circle.members.length} {circle.members.length === 1 ? 'member' : 'members'}
          </Strong>
          <Quiet>· Updates only · Live location off</Quiet>
        </View>
        <View style={styles.heroActions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/plan-journey', params: { circleId: circle.id } })}
            style={({ pressed }) => [styles.heroActionPrimary, pressed && styles.pressed]}
          >
            <Icon name="route-outline" size={16} tint={color.white} />
            <Strong style={styles.heroActionPrimaryText}>Plan journey</Strong>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({
              pathname: '/conversation',
              params: {
                thread: `circle:${circle.id}`,
                title: circle.name,
                subtitle: 'Circle conversation',
              },
            })}
            style={({ pressed }) => [styles.heroActionSecondary, pressed && styles.pressed]}
          >
            <Icon name="message-outline" size={16} tint={color.violet} />
            <Strong style={styles.heroActionSecondaryText}>Message</Strong>
          </Pressable>
        </View>
      </View>

      <Notice text={action.error} />

      {/* Recent trip updates */}
      {circleJourneys.length > 0 ? (
        <View style={styles.section}>
          <Strong style={styles.sectionTitle}>Recent activity</Strong>
          <View style={styles.card}>
            {circleJourneys.map((journey, idx) => {
              const label = journey.status === 'overdue'
                ? 'Overdue'
                : journey.status === 'active'
                  ? 'On the way'
                  : journey.status === 'arrived'
                    ? 'Arrived safely'
                    : 'Cancelled';
              const dotColor = journey.status === 'overdue'
                ? color.red
                : journey.status === 'active'
                  ? color.violet
                  : '#1B7B60';
              return (
                <Pressable
                  key={journey.id}
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/journey/[id]', params: { id: journey.id } })}
                  style={({ pressed }) => [styles.activityRow, idx > 0 && styles.divider, pressed && styles.pressed]}
                >
                  <View style={[styles.statusDot, { backgroundColor: dotColor }]} />
                  <View style={styles.memberCopy}>
                    <Strong style={styles.rowTitle}>
                      {journey.sender_id === data.me.id ? 'Your journey' : journey.sender_name || 'Circle member'}
                    </Strong>
                    <Quiet style={styles.detailText}>{label}</Quiet>
                  </View>
                  <Icon name="chevron-forward" size={16} tint={color.muted} />
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {/* Members */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionHeaderLeft}>
            <Strong style={styles.sectionTitle}>Members</Strong>
            <View style={styles.countBadge}>
              <Strong style={styles.countBadgeText}>{circle.members.length}</Strong>
            </View>
          </View>
          {isOwner && circle.members.some(p => p.user_id !== circle.owner_id) ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => setEditingMembers(prev => !prev)}
              style={({ pressed }) => [styles.editMembersBtn, pressed && styles.pressed]}
            >
              <Strong style={styles.editMembersLink}>{editingMembers ? 'Done' : 'Edit'}</Strong>
            </Pressable>
          ) : null}
        </View>
        <View style={styles.card}>
          {circle.members.map((person, idx) => {
            const isSelf = person.user_id === data.me.id;
            const isCircleOwner = person.user_id === circle.owner_id;
            const showRemove = editingMembers && isOwner && !isCircleOwner;
            const displayName = person.name || 'Circle member';
            const openProfile = () => setSelectedMember({ userId: person.user_id, name: displayName });
            return (
              <View key={person.user_id} style={[styles.memberRow, idx > 0 && styles.divider]}>
                <Pressable
                  accessibilityRole={isSelf || showRemove ? undefined : 'button'}
                  accessibilityLabel={isSelf || showRemove ? undefined : `View ${displayName}’s profile`}
                  disabled={isSelf || showRemove}
                  onPress={isSelf || showRemove ? undefined : openProfile}
                  style={({ pressed }) => [styles.memberMainTap, !isSelf && !showRemove && pressed && styles.pressed]}
                >
                  <Avatar name={person.name} size={36} />
                  <View style={styles.memberCopy}>
                    <Strong style={styles.rowTitle}>{displayName}</Strong>
                    <Quiet style={styles.detailText}>
                      {isSelf
                        ? 'You'
                        : isCircleOwner
                          ? 'Circle organiser'
                          : 'Member'}
                    </Quiet>
                  </View>
                </Pressable>
                {showRemove ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${displayName}`}
                    disabled={action.busy}
                    onPress={() => {
                      action.clear();
                      setConfirmAction({
                        kind: 'remove',
                        circle,
                        userId: person.user_id,
                        name: displayName,
                      });
                    }}
                    hitSlop={8}
                    style={({ pressed }) => [styles.removePill, pressed && styles.pressed]}
                  >
                    <Strong style={styles.removePillText}>Remove</Strong>
                  </Pressable>
                ) : (
                  <View style={styles.memberTrailing}>
                    {isCircleOwner ? (
                      <View style={styles.ownerBadge}>
                        <Strong style={styles.ownerBadgeText}>Owner</Strong>
                      </View>
                    ) : null}
                    {!isSelf ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`View ${displayName}’s profile`}
                        hitSlop={8}
                        onPress={openProfile}
                        style={({ pressed }) => [styles.memberArrow, pressed && styles.pressed]}
                      >
                        <Icon name="chevron-forward" size={16} tint={color.muted} />
                      </Pressable>
                    ) : null}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      </View>

      {/* Invitations (owner only) */}
      {isOwner ? (
        <View style={styles.section}>
          <Strong style={styles.sectionTitle}>Invitations</Strong>
          <Pressable
            accessibilityRole="button"
            disabled={action.busy}
            onPress={() => setInviteShare(null)}
            style={({ pressed }) => [styles.inviteCta, pressed && styles.pressed]}
          >
            <View style={styles.inviteCtaIcon}>
              <Icon name="person-add-outline" size={16} tint={color.violet} />
            </View>
            <Strong style={styles.inviteCtaText}>Invite someone</Strong>
            <Icon name="chevron-forward" size={16} tint={color.violet} />
          </Pressable>

          {circleInvites.length > 0 ? (
            <View style={styles.card}>
              {circleInvites.map((inv, idx) => {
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
                const badgeTextStyle = inv.status === 'accepted'
                  ? styles.statusTextAccepted
                  : pending
                    ? styles.statusTextPending
                    : styles.statusTextMuted;
                return (
                  <View key={inv.id} style={[styles.inviteRow, idx > 0 && styles.divider]}>
                    <View style={styles.inviteCopy}>
                      <Strong style={styles.rowTitle}>{inv.email || 'Shareable link'}</Strong>
                      <View style={styles.inviteMetaRow}>
                        <View style={[styles.statusBadge, badgeStyle]}>
                          <Strong style={badgeTextStyle}>{statusLabel}</Strong>
                        </View>
                        {inv.short_code ? (
                          <Quiet style={styles.detailText}>{formatInviteCode(inv.short_code)}</Quiet>
                        ) : null}
                      </View>
                    </View>
                    {pending && inv.short_code ? (
                      <Button
                        label="QR"
                        variant="link"
                        style={styles.rowAction}
                        disabled={action.busy}
                        onPress={() => setInviteShare({
                          shortCode: inv.short_code ?? '',
                          email: inv.email || undefined,
                          expiresAt: inv.expires_at,
                        })}
                      />
                    ) : null}
                    <Button
                      label={pending ? 'Cancel' : 'Clear'}
                      variant="link"
                      style={styles.rowAction}
                      disabled={action.busy}
                      onPress={() => revokePending(inv.id)}
                    />
                  </View>
                );
              })}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Privacy */}
      {member && api ? (
        <View style={styles.section}>
          <Strong style={styles.sectionTitle}>Privacy</Strong>
          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: member.share_phone, disabled: !data.me.phone_number && !member.share_phone }}
            disabled={action.busy || (!data.me.phone_number && !member.share_phone)}
            onPress={() => {
              void action.run(async () => {
                await api.sharePhone(circle.id, !member.share_phone);
                await refresh();
              });
            }}
            style={({ pressed }) => [styles.toggleCard, pressed && styles.pressed]}
          >
            <View style={styles.memberCopy}>
              <Strong style={styles.rowTitle}>Share my phone number</Strong>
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
        </View>
      ) : null}

      {/* Danger action */}
      <Pressable
        accessibilityRole="button"
        disabled={action.busy}
        onPress={() => {
          action.clear();
          setConfirmAction(isOwner ? { kind: 'delete', circle } : { kind: 'leave', circle });
        }}
        style={({ pressed }) => [styles.dangerCard, pressed && styles.pressed]}
      >
        <Strong style={styles.dangerText}>{isOwner ? 'Delete circle' : 'Leave circle'}</Strong>
      </Pressable>

      {inviteShare !== undefined ? (
        <InviteSheet
          key={`${circle.id}:${inviteShare?.shortCode ?? 'new'}`}
          circle={circle}
          initialShare={inviteShare}
          onCreated={loadCircleInvites}
          onClose={() => setInviteShare(undefined)}
        />
      ) : null}

      {renaming && api ? (
        <Modal transparent animationType="fade" onRequestClose={() => !action.busy && setRenaming(false)}>
          <KeyboardAvoidingView behavior="padding" style={styles.modalBackdrop}>
            <Pressable style={styles.modalFlex} disabled={action.busy} onPress={() => setRenaming(false)} />
            <View style={styles.confirmSheet}>
              <Title compact>Rename circle</Title>
              <Field
                label="Circle name"
                autoCapitalize="sentences"
                autoCorrect={false}
                maxLength={80}
                value={renameDraft}
                onChangeText={setRenameDraft}
              />
              <Notice text={action.error} />
              <Button
                label="Save name"
                busy={action.busy}
                disabled={!renameDraft.trim() || renameDraft.trim() === circle.name}
                onPress={() => {
                  const nextName = renameDraft.trim();
                  if (!nextName) return;
                  void action.run(async () => {
                    await api.renameCircle(circle.id, nextName);
                    setRenaming(false);
                    await refresh();
                  });
                }}
              />
              <Button variant="link" label="Cancel" disabled={action.busy} onPress={() => setRenaming(false)} />
            </View>
          </KeyboardAvoidingView>
        </Modal>
      ) : null}

      {confirmAction && api ? (
        <Modal transparent animationType="fade" onRequestClose={() => !action.busy && setConfirmAction(null)}>
          <View style={styles.modalBackdrop}>
            <Pressable style={styles.modalFlex} disabled={action.busy} onPress={() => setConfirmAction(null)} />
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
                      setConfirmAction(null);
                      await refresh();
                      router.replace('/circles');
                    } else if (confirmAction.kind === 'leave') {
                      await api.leaveCircle(confirmAction.circle.id);
                      setConfirmAction(null);
                      await refresh();
                      router.replace('/circles');
                    } else {
                      await api.removeMember(confirmAction.circle.id, confirmAction.userId);
                      setConfirmAction(null);
                      await refresh();
                    }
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

const styles = StyleSheet.create({
  pageContent: { gap: s(16), paddingBottom: s(32) },
  heroCard: {
    borderRadius: s(22),
    borderWidth: 1,
    borderColor: '#E5DAEE',
    backgroundColor: '#FFFCFA',
    padding: s(18),
    gap: s(8),
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: s(2) },
  heroMetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: s(5) },
  heroCount: { fontSize: sf(14), color: color.ink },
  heroTopRight: { flexDirection: 'row', alignItems: 'center', gap: s(8) },
  renameIconBtn: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    backgroundColor: '#F3ECFB',
    borderWidth: 1,
    borderColor: '#E2D4F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroActions: { flexDirection: 'row', gap: s(9), marginTop: s(6) },
  heroActionPrimary: {
    flex: 1,
    minHeight: s(44),
    borderRadius: s(13),
    backgroundColor: color.violet,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(7),
  },
  heroActionPrimaryText: { color: color.white, fontSize: sf(14) },
  heroActionSecondary: {
    flex: 1,
    minHeight: s(44),
    borderRadius: s(13),
    backgroundColor: '#F3ECFB',
    borderWidth: 1,
    borderColor: '#E2D4F4',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(7),
  },
  heroActionSecondaryText: { color: color.violet, fontSize: sf(14) },
  section: { gap: s(8) },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: s(8) },
  editMembersBtn: { paddingLeft: s(6), paddingRight: s(14), paddingVertical: s(2) },
  editMembersLink: { fontSize: sf(13.5), color: color.violet },
  sectionTitle: { fontSize: sf(15.5), color: color.ink },
  countBadge: { backgroundColor: color.lilac, paddingHorizontal: s(9), paddingVertical: s(3), borderRadius: 999 },
  countBadgeText: { fontSize: sf(11.5), color: color.lilacText },
  card: {
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: '#E5DAEE',
    backgroundColor: '#FFFCFA',
    paddingHorizontal: s(13),
  },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: s(8), paddingVertical: s(11) },
  memberMainTap: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: s(10) },
  memberTrailing: { flexDirection: 'row', alignItems: 'center', gap: s(8) },
  memberArrow: { paddingLeft: 2, paddingVertical: s(4) },
  activityRow: { flexDirection: 'row', alignItems: 'center', gap: s(10), paddingVertical: s(12) },
  inviteRow: { flexDirection: 'row', alignItems: 'center', gap: s(6), paddingVertical: s(11) },
  divider: { borderTopWidth: 1, borderColor: '#EFE7F2' },
  memberCopy: { flex: 1, minWidth: 0, gap: 1 },
  inviteCopy: { flex: 1, minWidth: 0, gap: s(3) },
  rowTitle: { fontSize: sf(14.5), color: color.ink },
  detailText: { fontSize: sf(12), lineHeight: sf(16) },
  statusDot: { width: s(8), height: s(8), borderRadius: s(4) },
  ownerBadge: { backgroundColor: '#EEE8FE', paddingHorizontal: s(9), paddingVertical: s(4), borderRadius: 999 },
  ownerBadgeText: { fontSize: sf(11), color: color.violet },
  memberBadge: { backgroundColor: '#F2EEF5', paddingHorizontal: s(9), paddingVertical: s(4), borderRadius: 999 },
  memberBadgeText: { fontSize: sf(11), color: '#5E506E' },
  removePill: { backgroundColor: color.rose, paddingHorizontal: s(10), paddingVertical: s(5), borderRadius: 999 },
  removePillText: { fontSize: sf(11.5), color: color.red },
  inviteCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    backgroundColor: '#F3ECFB',
    borderRadius: s(15),
    paddingHorizontal: s(13),
    paddingVertical: s(12),
    borderWidth: 1,
    borderColor: '#E2D4F4',
  },
  inviteCtaIcon: {
    width: s(32),
    height: s(32),
    borderRadius: s(16),
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteCtaText: { flex: 1, fontSize: sf(14.5), color: color.violet },
  inviteMetaRow: { flexDirection: 'row', alignItems: 'center', gap: s(6) },
  statusBadge: { paddingHorizontal: s(7), paddingVertical: 2, borderRadius: 999 },
  statusAccepted: { backgroundColor: '#E3F3EE' },
  statusPending: { backgroundColor: '#EEE6FA' },
  statusMuted: { backgroundColor: '#F1EDF3' },
  statusTextAccepted: { fontSize: sf(10.5), color: '#16745D' },
  statusTextPending: { fontSize: sf(10.5), color: color.lilacText },
  statusTextMuted: { fontSize: sf(10.5), color: color.muted },
  rowAction: { minHeight: s(34), paddingHorizontal: s(6) },
  toggleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: '#E5DAEE',
    backgroundColor: '#FFFCFA',
    paddingHorizontal: s(14),
    paddingVertical: s(13),
  },
  toggleTrack: { width: s(44), height: s(26), borderRadius: s(13), backgroundColor: '#D6CDD9', padding: s(3), justifyContent: 'center' },
  toggleTrackOn: { backgroundColor: color.violet },
  toggleThumb: { width: s(20), height: s(20), borderRadius: s(10), backgroundColor: '#FFFFFF' },
  toggleThumbOn: { alignSelf: 'flex-end' },
  dangerCard: {
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: '#F0D0D3',
    backgroundColor: '#FFF7F7',
    minHeight: s(46),
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: s(4),
  },
  dangerText: { fontSize: sf(14), color: color.red },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#1C153A66' },
  modalFlex: { flex: 1 },
  confirmSheet: {
    padding: s(24),
    paddingBottom: s(38),
    gap: s(12),
    backgroundColor: '#FFFCFA',
    borderTopLeftRadius: s(28),
    borderTopRightRadius: s(28),
  },
  pressed: { opacity: 0.72 },
});
