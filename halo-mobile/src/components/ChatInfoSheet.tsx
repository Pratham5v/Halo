import { router } from 'expo-router';
import { useEffect } from 'react';
import {
  BackHandler,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { CircleMessage } from '../api';
import { normalizePostcardImage } from '../postcard-image';
import { formatTime, useSession } from '../session';
import { Avatar, AvatarStack, color, Icon, Quiet, Strong } from './ui';

import { s as scale, sf } from '../layout';
export function ChatInfoView({
  thread,
  title,
  subtitle,
  avatarName,
  messages = null,
  onBack,
  onMessage,
  backLabel = 'Back to chat',
  showMedia = true,
  onPing,
  pingDisabled,
}: {
  thread: string;
  title: string;
  subtitle: string;
  avatarName?: string;
  messages?: CircleMessage[] | null;
  onBack: () => void;
  onMessage?: () => void;
  backLabel?: string;
  showMedia?: boolean;
  onPing?: () => void;
  pingDisabled?: boolean;
}) {
  const { data } = useSession();
  const meId = data?.me.id;
  const isGroup = thread.startsWith('circle:');
  const targetId = thread.split(':')[1] ?? '';

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  const circle = isGroup ? data?.circles.find(c => c.id === targetId) : undefined;
  const dmUserId = !isGroup ? Number(targetId) : undefined;

  const mutualCircles = !isGroup && dmUserId
    ? (data?.circles ?? []).filter(c => c.members.some(m => m.user_id === dmUserId))
    : [];

  const emergencyMatch = !isGroup && dmUserId
    ? data?.emergencyContacts.find(ec => ec.halo_user_id === dmUserId)
    : undefined;

  const contactPhone = emergencyMatch?.phone_number || '';

  const openJourneys = (data?.journeys ?? []).filter(j => {
    if (j.status !== 'active' && j.status !== 'overdue') return false;
    if (isGroup) return j.circle_id === targetId;
    return dmUserId !== undefined && j.sender_id === dmUserId;
  });

  const mediaItems = (messages ?? []).filter(
    m => Boolean(m.postcard?.photo_data_url) || m.media?.kind === 'photo',
  );
  const postcardCount = (messages ?? []).filter(m => Boolean(m.postcard)).length;
  const voiceCount = (messages ?? []).filter(m => m.media?.kind === 'voice').length;

  const memberNames = circle
    ? circle.members.filter(m => m.user_id !== meId).map(m => m.name || 'Member')
    : [];

  const callNumber = (phone: string) => {
    if (!phone) return;
    void Linking.openURL(`tel:${phone}`).catch(() => undefined);
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={s.page}>
      <View style={s.header}>
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={backLabel} style={s.back}>
          <Icon name="chevron-back" size={22} />
        </Pressable>
        <Strong style={s.headerTitle}>{isGroup ? 'Circle info' : 'Contact info'}</Strong>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
        {/* Hero identity */}
        <View style={s.hero}>
          {isGroup && memberNames.length > 0 ? (
            <AvatarStack names={memberNames} size={60} />
          ) : (
            <Avatar name={avatarName ?? title} size={78} />
          )}
          <Text maxFontSizeMultiplier={1.2} style={s.heroName}>{title}</Text>
          <Quiet style={s.heroSub}>
            {isGroup && circle
              ? `${circle.members.length} ${circle.members.length === 1 ? 'member' : 'members'} · Halo Circle`
              : emergencyMatch?.relationship
                ? `${emergencyMatch.relationship} · Emergency contact`
                : subtitle}
          </Quiet>
          {!isGroup && emergencyMatch ? (
            <View style={s.badge}>
              <Icon name="warning-outline" size={13} tint={color.violet} />
              <Strong style={s.badgeText}>Emergency contact</Strong>
            </View>
          ) : null}
        </View>

        {/* Quick actions row */}
        <View style={s.actionsRow}>
          <ActionTile icon="message-outline" label="Message" onPress={onMessage ?? onBack} />
          {isGroup ? (
            <>
              <ActionTile
                icon="route-outline"
                label="Plan trip"
                onPress={() => router.push({ pathname: '/plan-journey', params: { circleId: targetId } })}
              />
              <ActionTile
                icon="people-outline"
                label="Manage"
                onPress={() => router.navigate('/circles')}
              />
            </>
          ) : (
            <>
              {contactPhone ? (
                <ActionTile icon="call-outline" label="Call" onPress={() => callNumber(contactPhone)} />
              ) : null}
              {onPing ? (
                <ActionTile icon="radio-wave" label="Ping" disabled={pingDisabled} onPress={() => { onPing(); onBack(); }} />
              ) : null}
            </>
          )}
        </View>

        {/* Active journeys */}
        {openJourneys.length > 0 ? (
          <View style={s.card}>
            <Strong style={s.sectionTitle}>Active right now</Strong>
            {openJourneys.map(j => (
              <Pressable
                key={j.id}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/journey/[id]', params: { id: j.id } })}
                style={({ pressed }) => [s.row, pressed && { opacity: 0.72 }]}
              >
                <View style={[s.statusDot, j.status === 'overdue' && s.statusDotUrgent]} />
                <View style={s.rowCopy}>
                  <Strong style={s.rowTitle}>
                    {j.sender_name || 'Someone'} · {j.status === 'overdue' ? 'Overdue' : 'On the way'}
                  </Strong>
                  <Quiet style={s.rowSub}>
                    {j.is_checkin ? 'Quick check-in' : 'Active journey'} · ETA {formatTime(j.expected_arrival_at)}
                  </Quiet>
                </View>
                <Icon name="chevron-forward" size={16} tint={color.muted} />
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* Members (for circle chats) */}
        {isGroup && circle ? (
          <View style={s.card}>
            <Strong style={s.sectionTitle}>
              {circle.members.length} {circle.members.length === 1 ? 'member' : 'members'}
            </Strong>
            {circle.members.map((member, idx) => {
              const isMe = member.user_id === meId;
              const isOwner = member.user_id === circle.owner_id;
              const label = isMe ? `${member.name || 'You'} (You)` : member.name || 'Member';
              return (
                <View key={member.user_id} style={[s.row, idx > 0 && s.divider]}>
                  <Avatar name={member.name} size={38} />
                  <View style={s.rowCopy}>
                    <Strong style={s.rowTitle}>{label}</Strong>
                    <Quiet style={s.rowSub}>{isOwner ? 'Circle owner' : 'Member'}</Quiet>
                  </View>
                  {isOwner ? (
                    <View style={s.ownerPill}>
                      <Strong style={s.ownerText}>Owner</Strong>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}

        {/* Contact details + Mutual circles (for DM chats) */}
        {!isGroup ? (
          <View style={s.card}>
            <Strong style={s.sectionTitle}>Shared context</Strong>
            {contactPhone ? (
              <Pressable accessibilityRole="button" onPress={() => callNumber(contactPhone)} style={s.row}>
                <Icon name="call-outline" size={18} tint={color.violet} />
                <View style={s.rowCopy}>
                  <Strong style={s.rowTitle}>{contactPhone}</Strong>
                  <Quiet style={s.rowSub}>Tap to call</Quiet>
                </View>
              </Pressable>
            ) : null}
            {mutualCircles.length > 0 ? (
              mutualCircles.map((c, idx) => (
                <View key={c.id} style={[s.row, (idx > 0 || Boolean(contactPhone)) && s.divider]}>
                  <Icon name="people-outline" size={18} tint={color.violet} />
                  <View style={s.rowCopy}>
                    <Strong style={s.rowTitle}>{c.name}</Strong>
                    <Quiet style={s.rowSub}>{c.members.length} {c.members.length === 1 ? 'member' : 'members'} in common</Quiet>
                  </View>
                </View>
              ))
            ) : !contactPhone ? (
              <Quiet style={s.rowSub}>Direct Halo chat · No phone number saved.</Quiet>
            ) : null}
          </View>
        ) : null}

        {/* Shared media & postcards summary */}
        {showMedia ? (
          <View style={s.card}>
            <Strong style={s.sectionTitle}>Media &amp; postcards</Strong>
            {mediaItems.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.mediaRow}>
                {mediaItems.slice(-8).reverse().map(m => {
                  const raw = m.postcard?.photo_data_url || m.media?.data_url || '';
                  const uri = normalizePostcardImage(raw);
                  return (
                    <Image key={m.id} source={{ uri }} style={s.mediaThumb} resizeMode="cover" />
                  );
                })}
              </ScrollView>
            ) : null}
            <Quiet style={s.rowSub}>
              {`${messages?.length ?? 0} messages · ${postcardCount} ${postcardCount === 1 ? 'postcard' : 'postcards'} · ${mediaItems.length} ${mediaItems.length === 1 ? 'photo' : 'photos'} · ${voiceCount} voice`}
            </Quiet>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function ActionTile({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: Parameters<typeof Icon>[0]['name'];
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.actionTile, (pressed || disabled) && { opacity: 0.65 }]}
    >
      <View style={s.actionIcon}>
        <Icon name={icon} size={19} tint={color.violet} />
      </View>
      <Strong style={s.actionLabel}>{label}</Strong>
    </Pressable>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scale(14),
    paddingVertical: scale(10),
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  back: { width: scale(40), height: scale(40), alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: sf(16), color: color.ink },
  body: { padding: scale(18), paddingBottom: scale(36), gap: scale(16) },
  hero: { alignItems: 'center', gap: scale(6), paddingVertical: scale(10) },
  heroName: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(26),
    lineHeight: sf(32),
    color: color.ink,
    marginTop: scale(6),
    textAlign: 'center',
  },
  heroSub: { fontSize: sf(13.5), textAlign: 'center' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(5),
    paddingHorizontal: scale(10),
    paddingVertical: scale(4),
    borderRadius: 999,
    backgroundColor: color.lilac,
    borderWidth: 1,
    borderColor: '#D6C6F4',
    marginTop: 2,
  },
  badgeText: { fontSize: sf(11.5), color: color.violet },
  actionsRow: { flexDirection: 'row', justifyContent: 'center', gap: scale(10) },
  actionTile: {
    flex: 1,
    maxWidth: scale(112),
    alignItems: 'center',
    gap: scale(6),
    paddingVertical: scale(12),
    borderRadius: scale(16),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
  },
  actionIcon: {
    width: scale(36),
    height: scale(36),
    borderRadius: scale(18),
    backgroundColor: color.lilac,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: { fontSize: sf(12.5), color: color.ink },
  card: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: scale(18),
    padding: scale(14),
    gap: scale(10),
  },
  sectionTitle: { fontSize: sf(13.5), color: color.muted },
  row: { flexDirection: 'row', alignItems: 'center', gap: scale(11), paddingVertical: scale(4) },
  divider: { borderTopWidth: 1, borderColor: '#EFE7F2', paddingTop: scale(10) },
  rowCopy: { flex: 1, minWidth: 0, gap: 1 },
  rowTitle: { fontSize: sf(14.5), color: color.ink },
  rowSub: { fontSize: sf(12.5) },
  statusDot: { width: scale(9), height: scale(9), borderRadius: scale(4.5), backgroundColor: color.violet },
  statusDotUrgent: { backgroundColor: color.red },
  ownerPill: { backgroundColor: color.lilac, paddingHorizontal: scale(8), paddingVertical: scale(3), borderRadius: 999 },
  ownerText: { fontSize: sf(11), color: color.violet },
  mediaRow: { gap: scale(8), paddingVertical: 2 },
  mediaThumb: { width: scale(68), height: scale(68), borderRadius: scale(12), backgroundColor: color.lilac },
});
