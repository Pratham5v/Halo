import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, Vibration, View } from 'react-native';
import Animated, { Easing, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import type { CircleMessage, EmergencyContact, SOSAlert } from '../api';
import { prefetchThread } from '../chat-cache';
import { FocusSettle, SlidingPill, StaggerIn } from '../components/Motion';
import { SessionNotice } from '../components/SessionNotice';
import {
  Avatar, AvatarStack, Button, color, Icon, Page, Quiet, Strong, Title,
} from '../components/ui';
import {
  isThreadUnread,
  readSeenThreads,
  subscribeInboxSeen,
  type SeenThreadsMap,
} from '../inbox-unread';
import { useSeasonalTheme } from '../seasonal-theme';
import { formatTime, useSession } from '../session';
import { useWorkMode } from '../work-mode';
import { InboxActivity, isActiveSOS } from './InboxActivity';
import { WorkInbox } from './WorkInbox';

type InboxFilter = 'all' | 'unread' | 'circles' | 'direct';

type ThreadItem = {
  id: string;
  thread: string;
  kind: 'circle' | 'direct';
  title: string;
  subtitle: string;
  avatarName?: string;
  detail: string;
  time?: string;
  sortAt: number;
  unread: boolean;
  leading: ReactNode;
};

const DEMO_CIRCLE_SORT_AT = Date.now() - 5 * 60_000;

const demoPreviews: Record<string, { detail: string; time: string; sortAt: number } | undefined> = {
  riya: { detail: 'Text me when you’re home.', time: '2:15 PM', sortAt: Date.now() - 25 * 60_000 },
  dev: { detail: 'Voice message · 0:12', time: 'Monday', sortAt: Date.now() - 18 * 60 * 60_000 },
};

function openSOSAlert(item: SOSAlert) {
  router.push({ pathname: '/sos-alert/[id]', params: { id: item.incident_id } });
}

export default function Inbox() {
  const { account, employee } = useSession();
  const { mode } = useWorkMode();
  if (mode === 'work') return <WorkInbox key={(account ?? 'local') + employee} />;
  return <InboxContent key={account ?? 'local'} />;
}

function InboxContent() {
  const seasonal = useSeasonalTheme();
  const { api, data, isDemo, refresh, refreshing } = useSession();
  const [view, setView] = useState<'Messages' | 'Activity'>('Messages');
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [snapshot, setSnapshot] = useState<{ api: typeof api; alerts: SOSAlert[]; previews: CircleMessage[] } | null>(null);
  const [alertError, setAlertError] = useState(false);
  const [demoRead, setDemoRead] = useState(false);
  const [notice, setNotice] = useState('');
  const [composeOpen, setComposeOpen] = useState(false);
  const [callContacts, setCallContacts] = useState<EmergencyContact[] | null>(null);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [seenThreads, setSeenThreads] = useState<SeenThreadsMap>({});
  const userId = data?.me.id;
  const seenPingId = useRef<number | null>(null);
  const alerts = useMemo(() => (snapshot?.api === api ? snapshot?.alerts ?? [] : []), [snapshot, api]);
  const previewByThread = useMemo(
    () => new Map((snapshot?.api === api ? snapshot.previews : []).map(m => [m.thread ?? '', m])),
    [snapshot, api],
  );

  const loadAlerts = useCallback(async (current: () => boolean = () => true) => {
    if (!api) return;
    const [alertsRes, previewsRes] = await Promise.allSettled([api.sosAlerts(), api.messagePreviews()]);
    if (!current()) return;
    if (previewsRes.status === 'fulfilled') {
      const latestPing = previewsRes.value.find(m => m.is_ping && !m.mine);
      if (seenPingId.current === null) {
        seenPingId.current = latestPing?.id ?? 0;
      } else if (latestPing && latestPing.id > seenPingId.current) {
        seenPingId.current = latestPing.id;
        if (Platform.OS !== 'web') Vibration.vibrate([0, 260, 140, 260, 140, 420]);
      }
    }
    setSnapshot(prev => ({
      api,
      alerts: alertsRes.status === 'fulfilled' ? alertsRes.value : (prev?.api === api ? prev.alerts : []),
      previews: previewsRes.status === 'fulfilled' ? previewsRes.value : (prev?.api === api ? prev.previews : []),
    }));
    setAlertError(alertsRes.status === 'rejected');
  }, [api]);

  useFocusEffect(useCallback(() => {
    let current = true;
    const load = () => void loadAlerts(() => current);
    load();
    if (userId !== undefined) {
      void readSeenThreads(userId).then(map => {
        if (current) setSeenThreads(map);
      });
    }
    const unsub = subscribeInboxSeen((uid, map) => {
      if (current && uid === userId) setSeenThreads(map);
    });
    const timer = setInterval(load, 12_000);
    return () => { current = false; clearInterval(timer); unsub(); };
  }, [loadAlerts, userId]));

  const latestAlerts = useMemo(() => {
    const seen = new Set<string>();
    return alerts.filter(item => {
      if (seen.has(item.incident_id)) return false;
      seen.add(item.incident_id);
      return true;
    });
  }, [alerts]);
  const activeAlert = useMemo(() => latestAlerts.find(isActiveSOS), [latestAlerts]);
  const members = useMemo(
    () => [...new Map(
      (data?.circles ?? [])
        .flatMap(circle => circle.members)
        .filter(member => member.user_id !== data?.me.id)
        .map(member => [member.user_id, member]),
    ).values()],
    [data],
  );

  const openChat = useCallback((chat: { thread: string; title: string; subtitle: string; avatarName?: string }) => {
    setComposeOpen(false);
    router.push({ pathname: '/conversation', params: { ...chat } });
  }, []);

  const openCompose = () => {
    setNotice('');
    setCallContacts(null);
    setComposeOpen(true);
  };

  const loadCallContacts = async () => {
    if (!api || loadingContacts) return;
    setLoadingContacts(true);
    setNotice('');
    try {
      setCallContacts(await api.emergencyContacts());
    } catch {
      setNotice('Halo couldn’t load your saved contacts. Try again.');
    } finally {
      setLoadingContacts(false);
    }
  };

  const dial = (phone: string) => {
    setNotice('');
    void Linking.openURL(`tel:${phone}`).catch(() => setNotice('Halo couldn’t open the phone dialer.'));
  };

  // Build ONLY real active conversations (or dev sample previews in local dev).
  const conversations = useMemo<ThreadItem[]>(() => {
    const list: ThreadItem[] = [];
    for (const circle of data?.circles ?? []) {
      const thread = `circle:${circle.id}`;
      const latest = previewByThread.get(thread);
      const demoCircle = !latest && isDemo && circle.name === 'Flatmates';
      if (!latest && !demoCircle) continue;

      const otherNames = circle.members
        .filter(member => member.user_id !== data?.me.id)
        .map(member => member.name)
        .filter(Boolean);
      const detail = latest
        ? `${latest.mine ? 'You' : latest.sender_name}: ${latest.body}`
        : data?.me.first_name === 'Dev'
          ? 'Riya: Text me when you’re home.'
          : 'Dev: On my way, back by 7.';
      const time = latest ? formatTime(latest.sent_at) : '6:20 PM';
      const sortAt = latest ? Date.parse(latest.sent_at) : DEMO_CIRCLE_SORT_AT;
      const unread = (demoCircle && !demoRead) || isThreadUnread(latest, seenThreads, thread);

      list.push({
        id: thread,
        thread,
        kind: 'circle',
        title: circle.name,
        subtitle: `${circle.members.length} ${circle.members.length === 1 ? 'member' : 'members'}`,
        detail,
        time,
        sortAt: Number.isFinite(sortAt) ? sortAt : 0,
        unread,
        leading: otherNames.length > 1
          ? <AvatarStack names={otherNames.slice(0, 2)} size={28} />
          : (
            <View style={styles.circleAvatar}>
              <Icon name="people-outline" tint={seasonal.accent} size={18} />
            </View>
          ),
      });
    }

    for (const member of members) {
      const name = member.name || 'Circle member';
      const thread = `dm:${member.user_id}`;
      const latest = previewByThread.get(thread);
      const example = !latest && isDemo ? demoPreviews[name.toLowerCase()] : undefined;
      if (!latest && !example) continue;

      const detail = latest
        ? `${latest.mine ? 'You: ' : ''}${latest.body}`
        : example?.detail ?? '';
      const time = latest ? formatTime(latest.sent_at) : example?.time;
      const sortAt = latest ? Date.parse(latest.sent_at) : example?.sortAt ?? 0;
      const unread = isThreadUnread(latest, seenThreads, thread);

      list.push({
        id: thread,
        thread,
        kind: 'direct',
        title: name,
        subtitle: 'Direct message',
        avatarName: name,
        detail,
        time,
        sortAt: Number.isFinite(sortAt) ? sortAt : 0,
        unread,
        leading: <Avatar name={name} size={42} />,
      });
    }

    return list.sort((a, b) => b.sortAt - a.sortAt);
  }, [data, demoRead, isDemo, members, previewByThread, seasonal.accent, seenThreads]);

  const unreadCount = useMemo(
    () => conversations.filter(item => item.unread).length,
    [conversations],
  );

  const visibleConversations = useMemo(() => {
    if (filter === 'unread') return conversations.filter(item => item.unread);
    if (filter === 'circles') return conversations.filter(item => item.kind === 'circle');
    if (filter === 'direct') return conversations.filter(item => item.kind === 'direct');
    return conversations;
  }, [conversations, filter]);

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const isSearching = trimmedQuery.length > 0;

  const matchingConversations = useMemo(() => {
    if (!isSearching) return visibleConversations;
    return conversations.filter(item =>
      item.title.toLowerCase().includes(trimmedQuery) ||
      item.subtitle.toLowerCase().includes(trimmedQuery) ||
      item.detail.toLowerCase().includes(trimmedQuery),
    );
  }, [conversations, isSearching, trimmedQuery, visibleConversations]);

  const matchingContacts = useMemo(() => {
    if (!isSearching) return [];
    const activeThreads = new Set(matchingConversations.map(item => item.thread));
    const circleHits = (data?.circles ?? [])
      .filter(circle =>
        circle.name.toLowerCase().includes(trimmedQuery) &&
        !activeThreads.has(`circle:${circle.id}`),
      )
      .map(circle => ({
        key: `circle:${circle.id}`,
        thread: `circle:${circle.id}`,
        kind: 'circle' as const,
        title: circle.name,
        subtitle: `${circle.members.length} ${circle.members.length === 1 ? 'member' : 'members'}`,
        avatarName: undefined as string | undefined,
      }));
    const memberHits = members
      .filter(member =>
        (member.name || '').toLowerCase().includes(trimmedQuery) &&
        !activeThreads.has(`dm:${member.user_id}`),
      )
      .map(member => {
        const name = member.name || 'Circle member';
        return {
          key: `dm:${member.user_id}`,
          thread: `dm:${member.user_id}`,
          kind: 'direct' as const,
          title: name,
          subtitle: 'Start direct message',
          avatarName: name,
        };
      });
    return [...circleHits, ...memberHits];
  }, [data?.circles, isSearching, matchingConversations, members, trimmedQuery]);

  const canStartChat = Boolean((data?.circles.length ?? 0) > 0 || members.length > 0);

  return (
    <Page
      headerTitle="Inbox"
      onSos={() => router.push('/sos')}
      onRefresh={() => void Promise.all([refresh(), loadAlerts()])}
      refreshing={refreshing}
      contentStyle={styles.body}
      scrollOnlyWhenNeeded
    >
      {/* Top segmented switch */}
      <SlidingPill
        count={2}
        activeIndex={view === 'Messages' ? 0 : 1}
        inset={4}
        containerStyle={styles.tabs}
        pillStyle={styles.tabSlider}
      >
        {(['Messages', 'Activity'] as const).map(tab => {
          const active = view === tab;
          return (
            <Pressable
              key={tab}
              accessibilityRole="tab"
              aria-selected={active}
              onPress={() => setView(tab)}
              style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
            >
              <Strong style={active ? styles.tabText : styles.tabMuted}>
                {tab === 'Messages' && unreadCount > 0 ? `Messages (${unreadCount})` : tab}
              </Strong>
            </Pressable>
          );
        })}
      </SlidingPill>

      <FocusSettle style={{ gap: 14 }}>

      <SessionNotice />

      {view === 'Messages' ? (
        <>
          {activeAlert ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => openSOSAlert(activeAlert)}
              style={({ pressed }) => [styles.activeAlert, pressed && styles.pressed]}
            >
              <View style={styles.alertIcon}>
                <Icon name="warning-outline" tint={color.red} size={18} />
              </View>
              <View style={styles.alertCopy}>
                <Strong style={styles.alertTitle}>SOS from {activeAlert.sender_name}</Strong>
                <Quiet style={styles.alertSub}>Active alert · Tap to view location</Quiet>
              </View>
              <Icon name="chevron-forward" tint={color.red} size={16} />
            </Pressable>
          ) : null}

          {notice ? (
            <View style={styles.notice} accessibilityLiveRegion="polite">
              <Quiet>{notice}</Quiet>
            </View>
          ) : null}

          {(conversations.length > 0 || canStartChat) ? (
            <View style={styles.searchBar}>
              <Icon name="search-outline" size={16} tint={color.muted} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search contacts or messages"
                placeholderTextColor={color.muted}
                accessibilityLabel="Search contacts or messages"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                style={styles.searchInput}
              />
              {isSearching ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  hitSlop={8}
                  onPress={() => setSearchQuery('')}
                  style={({ pressed }) => [styles.searchClear, pressed && styles.pressed]}
                >
                  <Icon name="close-circle-outline" size={18} tint={color.muted} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {isSearching ? (
            <View style={styles.searchResultsWrap}>
              {matchingConversations.length > 0 ? (
                <View style={styles.searchGroup}>
                  <Quiet style={styles.searchLabel}>CONVERSATIONS</Quiet>
                  <View style={styles.threadCard}>
                    {matchingConversations.map((item, idx) => (
                      <ConversationRow
                        key={item.id}
                        item={item}
                        divided={idx > 0}
                        onPressIn={() => { void prefetchThread(api, userId, item.thread); }}
                        onPress={() => {
                          if (isDemo && item.kind === 'circle' && item.title === 'Flatmates') {
                            setDemoRead(true);
                          }
                          openChat({
                            thread: item.thread,
                            title: item.title,
                            subtitle: item.subtitle,
                            avatarName: item.avatarName,
                          });
                        }}
                      />
                    ))}
                  </View>
                </View>
              ) : null}

              {matchingContacts.length > 0 ? (
                <View style={styles.searchGroup}>
                  <Quiet style={styles.searchLabel}>CONTACTS &amp; CIRCLES</Quiet>
                  <View style={styles.threadCard}>
                    {matchingContacts.map((hit, idx) => (
                      <Pressable
                        key={hit.key}
                        accessibilityRole="button"
                        accessibilityLabel={`Message ${hit.title}`}
                        onPressIn={() => { void prefetchThread(api, userId, hit.thread); }}
                        onPress={() => openChat({
                          thread: hit.thread,
                          title: hit.title,
                          subtitle: hit.kind === 'circle' ? 'Circle conversation' : 'Direct message',
                          avatarName: hit.avatarName,
                        })}
                        style={({ pressed }) => [styles.thread, idx > 0 && styles.divider, pressed && styles.pressed]}
                      >
                        <View style={styles.avatarBox}>
                          {hit.kind === 'circle' ? (
                            <View style={styles.circleAvatar}>
                              <Icon name="people-outline" tint={seasonal.accent} size={18} />
                            </View>
                          ) : (
                            <Avatar name={hit.title} size={42} />
                          )}
                        </View>
                        <View style={styles.threadCopy}>
                          <Strong style={styles.threadTitle}>{hit.title}</Strong>
                          <Text maxFontSizeMultiplier={1.1} numberOfLines={1} style={styles.threadDetail}>{hit.subtitle}</Text>
                        </View>
                        <Icon name="chevron-forward" size={16} tint={color.muted} />
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}

              {matchingConversations.length === 0 && matchingContacts.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Quiet style={styles.emptyCopy}>No contacts or messages matching “{searchQuery.trim()}”.</Quiet>
                  <Button label="Clear search" variant="link" onPress={() => setSearchQuery('')} />
                </View>
              ) : null}
            </View>
          ) : conversations.length > 0 ? (
            <>
              {/* Filter strip + clean compose action */}
              <View style={styles.toolbar}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.filters}
                >
                  {([
                    { id: 'all', label: 'All' },
                    { id: 'unread', label: unreadCount ? `Unread · ${unreadCount}` : 'Unread' },
                    { id: 'circles', label: 'Circles' },
                    { id: 'direct', label: 'Direct' },
                  ] as const).map(chip => {
                    const active = filter === chip.id;
                    return (
                      <Pressable
                        key={chip.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => setFilter(chip.id)}
                        style={({ pressed }) => [
                          styles.filterChip,
                          active && styles.filterChipActive,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Strong style={active ? styles.filterTextActive : styles.filterText}>
                          {chip.label}
                        </Strong>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="New message"
                  onPress={openCompose}
                  style={({ pressed }) => [styles.composeBtn, pressed && styles.pressed]}
                >
                  <Icon name="add" size={20} tint={color.white} />
                </Pressable>
              </View>

              {/* Conversations card */}
              {visibleConversations.length > 0 ? (
                <Animated.View
                  layout={LinearTransition.duration(210).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System)}
                  style={styles.threadCard}
                >
                  {visibleConversations.map((item, idx) => (
                    <StaggerIn key={item.id} index={idx}>
                      <ConversationRow
                        item={item}
                        divided={idx > 0}
                        onPressIn={() => { void prefetchThread(api, userId, item.thread); }}
                        onPress={() => {
                          if (isDemo && item.kind === 'circle' && item.title === 'Flatmates') {
                            setDemoRead(true);
                          }
                          openChat({
                            thread: item.thread,
                            title: item.title,
                            subtitle: item.subtitle,
                            avatarName: item.avatarName,
                          });
                        }}
                      />
                    </StaggerIn>
                  ))}
                </Animated.View>
              ) : (
                <View style={styles.emptyCard}>
                  <Quiet style={styles.emptyCopy}>
                    {filter === 'unread'
                      ? 'You’re all caught up.'
                      : `No ${filter === 'circles' ? 'circle' : 'direct'} conversations yet.`}
                  </Quiet>
                  <Button label="Show all" variant="link" onPress={() => setFilter('all')} />
                </View>
              )}
            </>
          ) : (
            <View style={styles.emptyHero}>
              <View style={styles.emptyIconCircle}>
                <Icon name="message-outline" size={26} tint={seasonal.accent} />
              </View>
              <Title compact>All quiet here.</Title>
              <Quiet style={styles.emptyHeroCopy}>
                {canStartChat
                  ? 'Start a message with a circle or someone close — conversations appear here as you chat.'
                  : 'Create or join a Circle of Care to message your people.'}
              </Quiet>

              {canStartChat && members.length > 0 ? (
                <View style={styles.quickAvatars}>
                  {members.slice(0, 5).map(member => {
                    const name = member.name || 'Member';
                    return (
                      <Pressable
                        key={member.user_id}
                        accessibilityRole="button"
                        accessibilityLabel={`Message ${name}`}
                        onPress={() => openChat({
                          thread: `dm:${member.user_id}`,
                          title: name,
                          subtitle: 'Direct message',
                          avatarName: name,
                        })}
                        style={({ pressed }) => [styles.quickAvatarItem, pressed && styles.pressed]}
                      >
                        <Avatar name={name} size={42} />
                        <Text maxFontSizeMultiplier={1.12} style={styles.quickAvatarName} numberOfLines={1}>
                          {name.split(' ')[0]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              <Button
                label={canStartChat ? 'New message' : 'Open Circles'}
                icon={canStartChat ? 'add' : 'people-outline'}
                onPress={canStartChat ? openCompose : () => router.navigate('/circles')}
              />
            </View>
          )}
        </>
      ) : (
        <InboxActivity
          alerts={latestAlerts}
          updates={data?.inbox ?? []}
          circles={data?.circles ?? []}
          error={alertError}
          ready={Boolean(data)}
        />
      )}

      {/* New message bottom sheet */}
      <Modal
        visible={composeOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setComposeOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalScrim} accessibilityLabel="Close" onPress={() => setComposeOpen(false)} />
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Title compact>New message</Title>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={() => setComposeOpen(false)}
                hitSlop={8}
                style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
              >
                <Icon name="close-circle-outline" size={24} tint={color.muted} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetScroll}>
              {(data?.circles.length ?? 0) > 0 ? (
                <View style={styles.sheetSection}>
                  <Quiet style={styles.sheetLabel}>CIRCLES</Quiet>
                  <View style={styles.sheetCard}>
                    {data?.circles.map((circle, idx) => {
                      const otherNames = circle.members
                        .filter(m => m.user_id !== data.me.id)
                        .map(m => m.name)
                        .filter(Boolean);
                      return (
                        <Pressable
                          key={circle.id}
                          accessibilityRole="button"
                          onPress={() => openChat({
                            thread: `circle:${circle.id}`,
                            title: circle.name,
                            subtitle: `${circle.members.length} ${circle.members.length === 1 ? 'member' : 'members'}`,
                          })}
                          style={({ pressed }) => [styles.sheetRow, idx > 0 && styles.divider, pressed && styles.pressed]}
                        >
                          {otherNames.length > 1
                            ? <AvatarStack names={otherNames.slice(0, 2)} size={26} />
                            : (
                              <View style={styles.circleAvatarSmall}>
                                <Icon name="people-outline" tint={seasonal.accent} size={16} />
                              </View>
                            )}
                          <View style={styles.sheetRowCopy}>
                            <Strong style={styles.rowTitle}>{circle.name}</Strong>
                            <Quiet style={styles.rowSub}>
                              {circle.members.length} {circle.members.length === 1 ? 'member' : 'members'}
                            </Quiet>
                          </View>
                          <Icon name="chevron-forward" size={16} tint={color.muted} />
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {members.length > 0 ? (
                <View style={styles.sheetSection}>
                  <Quiet style={styles.sheetLabel}>PEOPLE</Quiet>
                  <View style={styles.sheetCard}>
                    {members.map((member, idx) => {
                      const name = member.name || 'Circle member';
                      return (
                        <Pressable
                          key={member.user_id}
                          accessibilityRole="button"
                          onPress={() => openChat({
                            thread: `dm:${member.user_id}`,
                            title: name,
                            subtitle: 'Direct message',
                            avatarName: name,
                          })}
                          style={({ pressed }) => [styles.sheetRow, idx > 0 && styles.divider, pressed && styles.pressed]}
                        >
                          <Avatar name={name} size={36} />
                          <View style={styles.sheetRowCopy}>
                            <Strong style={styles.rowTitle}>{name}</Strong>
                            <Quiet style={styles.rowSub}>Direct message</Quiet>
                          </View>
                          <Icon name="chevron-forward" size={16} tint={color.muted} />
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {/* Optional phone dialer shortcut */}
              <View style={styles.sheetSection}>
                <View style={styles.sheetSectionHead}>
                  <Quiet style={styles.sheetLabel}>CALL A CONTACT</Quiet>
                  {callContacts === null ? (
                    <Button
                      label={loadingContacts ? 'Loading…' : 'Show numbers'}
                      variant="link"
                      disabled={loadingContacts || !api}
                      onPress={() => void loadCallContacts()}
                    />
                  ) : null}
                </View>
                {callContacts ? (
                  <View style={styles.sheetCard}>
                    {callContacts.length > 0 ? callContacts.map((contact, idx) => (
                      <Pressable
                        key={contact.id}
                        accessibilityRole="button"
                        onPress={() => dial(contact.phone_number)}
                        style={({ pressed }) => [styles.sheetRow, idx > 0 && styles.divider, pressed && styles.pressed]}
                      >
                        <Avatar name={contact.name} size={34} />
                        <View style={styles.sheetRowCopy}>
                          <Strong style={styles.rowTitle}>{contact.name}</Strong>
                          <Quiet style={styles.rowSub}>{contact.phone_number}</Quiet>
                        </View>
                        <Icon name="call-outline" size={18} tint={seasonal.accent} />
                      </Pressable>
                    )) : (
                      <View style={styles.sheetEmpty}>
                        <Quiet>No emergency phone numbers saved yet.</Quiet>
                      </View>
                    )}
                  </View>
                ) : null}
              </View>

              {!canStartChat ? (
                <Button
                  label="Create or join a Circle"
                  icon="people-outline"
                  onPress={() => {
                    setComposeOpen(false);
                    router.navigate('/circles');
                  }}
                />
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
      </FocusSettle>
    </Page>
  );
}

function ConversationRow({
  item,
  divided,
  onPressIn,
  onPress,
}: {
  item: ThreadItem;
  divided: boolean;
  onPressIn?: () => void;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[item.title, item.detail, item.time, item.unread ? 'Unread' : ''].filter(Boolean).join(', ')}
      onPressIn={onPressIn}
      onPress={onPress}
      style={({ pressed }) => [styles.thread, divided && styles.divider, pressed && styles.pressed]}
    >
      <View style={styles.avatarBox}>{item.leading}</View>
      <View style={styles.threadCopy}>
        <View style={styles.threadTopRow}>
          <Strong style={styles.threadTitle}>{item.title}</Strong>
          {item.time ? (
            <Quiet style={item.unread ? styles.timeUnread : styles.time}>{item.time}</Quiet>
          ) : null}
        </View>
        <View style={styles.threadBottomRow}>
          <Text maxFontSizeMultiplier={1.1}
            numberOfLines={1}
            style={item.unread ? styles.threadDetailUnread : styles.threadDetail}>
            {item.detail}
          </Text>
          {item.unread ? <View style={styles.unreadDot} /> : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  body: { gap: 14, paddingBottom: 24 },
  tabs: { flexDirection: 'row', backgroundColor: '#EEE8F3', borderRadius: 15, padding: 4 },
  tab: { flex: 1, minHeight: 42, justifyContent: 'center', alignItems: 'center', borderRadius: 12 },
  tabSelected: { backgroundColor: color.white, boxShadow: '0 1px 3px rgba(48, 19, 51, 0.11)' },
  tabSlider: { borderRadius: 11, backgroundColor: color.white, boxShadow: '0 1px 3px rgba(48, 19, 51, 0.11)' },
  tabText: { fontSize: 14, color: color.ink },
  tabMuted: { fontSize: 14, color: color.muted, fontFamily: 'DMSans_400Regular' },
  activeAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#EFC6C3',
    backgroundColor: color.rose,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  alertIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertCopy: { flex: 1, gap: 1 },
  alertTitle: { fontSize: 14.5, color: color.red },
  alertSub: { fontSize: 12, color: '#8F2D27' },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E5DAEE',
    backgroundColor: '#FFFCFA',
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontFamily: 'DMSans_400Regular',
    fontSize: 14.5,
    color: color.ink,
    paddingVertical: 8,
  },
  searchClear: { padding: 2 },
  searchResultsWrap: { gap: 14 },
  searchGroup: { gap: 6 },
  searchLabel: {
    fontSize: 11,
    letterSpacing: 0.9,
    fontFamily: 'DMSans_700Bold',
    color: color.muted,
    paddingLeft: 2,
  },
  filters: { gap: 7, paddingVertical: 2, paddingRight: 4 },
  filterChip: {
    minHeight: 36,
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    justifyContent: 'center',
  },
  filterChipActive: {
    backgroundColor: color.violet,
    borderColor: color.violet,
  },
  filterText: { fontSize: 12.5, color: '#5E536E' },
  filterTextActive: { fontSize: 12.5, color: color.white },
  composeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.violet,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 4px 12px rgba(79, 43, 232, 0.25)',
  },
  threadCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E5DAEE',
    backgroundColor: '#FFFCFA',
    paddingHorizontal: 13,
    overflow: 'hidden',
  },
  thread: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 70, paddingVertical: 11 },
  divider: { borderTopWidth: 1, borderColor: '#EFE7F2' },
  avatarBox: { width: 46, alignItems: 'center', justifyContent: 'center' },
  circleAvatar: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: color.lilac,
    borderWidth: 1,
    borderColor: '#DECFF2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleAvatarSmall: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: color.lilac,
    alignItems: 'center',
    justifyContent: 'center',
  },
  threadCopy: { flex: 1, minWidth: 0, gap: 3 },
  threadTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  threadTitle: { flex: 1, fontSize: 15.5, color: color.ink },
  time: { fontSize: 11.5, color: color.muted },
  timeUnread: { fontSize: 11.5, color: color.violet, fontFamily: 'DMSans_700Bold' },
  threadBottomRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  threadDetail: { flex: 1, fontFamily: 'DMSans_400Regular', fontSize: 13, color: color.muted },
  threadDetailUnread: { flex: 1, fontFamily: 'DMSans_700Bold', fontSize: 13, color: color.ink },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.violet },
  emptyHero: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E5DAEE',
    backgroundColor: '#FFFCFA',
    padding: 22,
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: color.lilac,
    borderWidth: 1,
    borderColor: '#DDD0F2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyHeroCopy: { textAlign: 'center', maxWidth: 280, lineHeight: 20 },
  quickAvatars: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 14, paddingVertical: 6 },
  quickAvatarItem: { alignItems: 'center', gap: 4, width: 52 },
  quickAvatarName: { fontFamily: 'DMSans_700Bold', fontSize: 11, color: '#4F4460' },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5DAEE',
    backgroundColor: '#FFFCFA',
    padding: 18,
    alignItems: 'center',
    gap: 4,
  },
  emptyCopy: { textAlign: 'center' },
  notice: { backgroundColor: color.lilac, borderRadius: 12, padding: 12 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#1C153A66' },
  modalScrim: { flex: 1 },
  sheet: {
    maxHeight: '84%',
    backgroundColor: '#FFFCFA',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: color.line,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 10,
  },
  closeBtn: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  sheetScroll: { paddingHorizontal: 20, paddingBottom: 34, gap: 16 },
  sheetSection: { gap: 7 },
  sheetSectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetLabel: { fontSize: 11, letterSpacing: 0.9, fontFamily: 'DMSans_700Bold', color: color.muted },
  sheetCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5DAEE',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 13,
  },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 11 },
  sheetRowCopy: { flex: 1, minWidth: 0, gap: 1 },
  rowTitle: { fontSize: 14.5, color: color.ink },
  rowSub: { fontSize: 12, color: color.muted },
  sheetEmpty: { paddingVertical: 12 },
  pressed: { opacity: 0.7 },
});
