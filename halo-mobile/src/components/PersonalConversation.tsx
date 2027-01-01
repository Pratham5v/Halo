import { trackEvent } from '../analytics';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Image, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, Vibration, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ChatMedia, CircleMessage, MessageReaction, PostcardReaction } from '../api';
import {
  getCachedBlobIds,
  getCachedThread,
  mergeThreadMessages,
  sameThreadSnapshot,
  setCachedThread,
} from '../chat-cache';
import { ChatPhoto, ChatVoiceMessage, ChatVoiceRecorder, pickChatPhoto } from './ChatAttachments';
import { ChatInfoView } from './ChatInfoSheet';
import {
  MessageTicks,
  QUICK_EMOJI_REACTIONS,
  QuotedReply,
  SwipeableMessageRow,
} from './ChatMessageBubble';
import { markThreadSeen } from '../inbox-unread';
import { normalizePostcardImage } from '../postcard-image';
import { useSeasonalTheme } from '../seasonal-theme';
import { formatTime, useAction, useSession } from '../session';
import { DEFAULT_SOS_QUICK_MESSAGES, readQuickMessages } from '../user-preferences';
import {
  FestiveSnowBurst,
  WinterPostcardStamp,
  isFestiveMessageText,
  isFestivePostcard,
} from './ChristmasDecor';
import { hapticLight } from '../haptics';
import { Avatar, Button, color, Icon, Loading, Notice, Quiet, Strong } from './ui';




import { s as scale, sf } from '../layout';
async function triggerPingAlert(senderName: string, body: string) {
  if (Platform.OS === 'web') return;
  Vibration.vibrate([0, 260, 140, 260, 140, 420]);
  if (Platform.OS === 'android') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const notifications: typeof import('expo-notifications') = require('expo-notifications');
    if ((await notifications.getPermissionsAsync()).granted) {
      await notifications.scheduleNotificationAsync({
        content: {
          title: `${senderName} pinged you`,
          body,
          data: { kind: 'circle_ping' },
        },
        trigger: { channelId: 'halo-sos-v1' },
      }).catch(() => undefined);
    }
  }
}

const POSTCARD_REACTIONS: { id: PostcardReaction; label: string }[] = [
  { id: 'heart', label: '♥' },
  { id: 'safe_travels', label: 'Safe travels' },
  { id: 'call_soon', label: 'Call soon' },
];

export function PersonalConversation({
  thread,
  title,
  subtitle,
  avatarName,
  sosActive: sosActiveProp,
  onBack,
  onSent,
}: {
  thread: string;
  title: string;
  subtitle: string;
  avatarName?: string;
  sosActive?: boolean;
  onBack: () => void;
  onSent?: () => void;
}) {
  const { api, data } = useSession();
  const seasonal = useSeasonalTheme();
  const { height: windowHeight } = useWindowDimensions();
  const [snowBurstKey, setSnowBurstKey] = useState(0);
  const lastFestiveId = useRef<number | null>(null);
  const myUserId = data?.me.id;
  const [quickMessages, setQuickMessages] = useState<string[]>(DEFAULT_SOS_QUICK_MESSAGES);
  const [messages, setMessages] = useState<CircleMessage[] | null>(() => getCachedThread(myUserId, thread));
  const [loadError, setLoadError] = useState('');
  const [body, setBody] = useState('');
  const [pendingMedia, setPendingMedia] = useState<ChatMedia | null>(null);
  const [recording, setRecording] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [detectedSos, setDetectedSos] = useState(false);
  const [pingCooldown, setPingCooldown] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [replyTo, setReplyTo] = useState<CircleMessage | null>(null);
  const [reactionTarget, setReactionTarget] = useState<{ message: CircleMessage; pageY: number } | null>(null);
  const [highlightedId, setHighlightedId] = useState<number | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const lastPingId = useRef<number | null>(null);
  const pingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messageOffsets = useRef<Map<number, number>>(new Map());
  const inputRef = useRef<TextInput>(null);
  const searchInputRef = useRef<TextInput>(null);
  const messagesRef = useRef<CircleMessage[] | null>(messages);
  const action = useAction();

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 40);
    });
    return () => {
      sub.remove();
      if (pingTimerRef.current) clearTimeout(pingTimerRef.current);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);
  const scroll = useRef<ScrollView>(null);
  const nearBottom = useRef(true);
  const isGroup = thread.startsWith('circle:');
  const sosActive = sosActiveProp ?? detectedSos;

  const commitMessages = useCallback((updater: (prev: CircleMessage[] | null) => CircleMessage[]) => {
    setMessages(prev => {
      const next = updater(prev);
      setCachedThread(myUserId, thread, next.filter(m => m.id > 0));
      return next;
    });
  }, [myUserId, thread]);

  const applyIncoming = useCallback((items: CircleMessage[]) => {
    const prev = messagesRef.current ?? getCachedThread(myUserId, thread);
    const merged = mergeThreadMessages(prev, items);
    setCachedThread(myUserId, thread, merged.filter(m => m.id > 0));
    setMessages(current => (sameThreadSnapshot(current, merged) ? current : merged));
    const newestIncomingPing = [...merged].reverse().find(m => m.is_ping && !m.mine && m.id > 0);
    if (lastPingId.current === null) {
      lastPingId.current = newestIncomingPing?.id ?? 0;
    } else if (newestIncomingPing && newestIncomingPing.id > lastPingId.current) {
      lastPingId.current = newestIncomingPing.id;
      void triggerPingAlert(newestIncomingPing.sender_name, newestIncomingPing.body);
    }
    const newestFestive = [...merged]
      .reverse()
      .find(
        m =>
          m.id > 0 &&
          (isFestiveMessageText(m.body) ||
            isFestivePostcard(m.postcard, m.sent_at, seasonal.isChristmas)),
      );
    if (lastFestiveId.current === null) {
      lastFestiveId.current = newestFestive?.id ?? 0;
    } else if (newestFestive && newestFestive.id > lastFestiveId.current) {
      lastFestiveId.current = newestFestive.id;
      setSnowBurstKey(k => k + 1);
    }
    const last = merged.filter(m => m.id > 0).at(-1);
    if (last && myUserId !== undefined) {
      void markThreadSeen(myUserId, thread, last.id);
    }
    setLoadError('');
  }, [myUserId, seasonal.isChristmas, thread]);

  const load = useCallback(async () => {
    if (!api) return;
    try {
      const skipIds = getCachedBlobIds(myUserId, thread);
      const items = await api.messageThread(thread, skipIds);
      applyIncoming(items);
    } catch {
      if (!messagesRef.current?.length) {
        setLoadError('Couldn’t load messages. Pull or retry in a moment.');
      }
    }
  }, [api, applyIncoming, myUserId, thread]);

  useEffect(() => {
    let active = true;
    const fetchThread = () => {
      if (!api) return;
      const skipIds = getCachedBlobIds(myUserId, thread);
      void api.messageThread(thread, skipIds).then(items => {
        if (!active) return;
        applyIncoming(items);
      }).catch(() => {
        if (active && !messagesRef.current?.length) {
          setLoadError('Couldn’t load messages. Pull or retry in a moment.');
        }
      });
    };
    fetchThread();
    if (myUserId !== undefined) {
      void readQuickMessages(myUserId).then(items => { if (active) setQuickMessages(items); });
    }
    if (sosActiveProp === undefined && api) {
      void api.sosIncidents().then(items => {
        if (active) setDetectedSos(items.some(item => item.status === 'active'));
      }).catch(() => undefined);
    }
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') fetchThread();
    }, 5_000);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') fetchThread();
    });
    return () => {
      active = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [api, applyIncoming, myUserId, thread, sosActiveProp]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (reactionTarget) {
        setReactionTarget(null);
        return true;
      }
      if (searchOpen) {
        setSearchOpen(false);
        setSearchQuery('');
        return true;
      }
      if (infoOpen) {
        setInfoOpen(false);
        return true;
      }
      onBack();
      return true;
    });
    return () => listener.remove();
  }, [infoOpen, onBack, reactionTarget, searchOpen]);

  const startReply = useCallback((message: CircleMessage) => {
    if (message.id < 0) return;
    setReplyTo(message);
    setTimeout(() => inputRef.current?.focus(), 60);
  }, []);

  const jumpToMessage = useCallback((id: number) => {
    const y = messageOffsets.current.get(id);
    if (y !== undefined) {
      scroll.current?.scrollTo({ y: Math.max(0, y - 60), animated: true });
      setHighlightedId(id);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = setTimeout(() => setHighlightedId(null), 1100);
    }
  }, []);

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const searchMatchIds = useMemo(() => {
    if (!searchOpen || !normalizedSearch || !messages) return [];
    const hits: number[] = [];
    for (const m of messages) {
      const haystacks = [
        m.body,
        m.sender_name,
        m.postcard?.moment,
        m.postcard?.note,
        m.postcard?.area,
      ];
      if (haystacks.some(h => h && h.toLowerCase().includes(normalizedSearch))) {
        hits.push(m.id);
      }
    }
    return hits;
  }, [messages, normalizedSearch, searchOpen]);

  const safeMatchIdx = searchMatchIds.length
    ? Math.min(activeMatchIdx, searchMatchIds.length - 1)
    : 0;

  useEffect(() => {
    if (!searchOpen || !normalizedSearch || !searchMatchIds.length) return;
    const targetId = searchMatchIds[safeMatchIdx];
    if (targetId !== undefined) jumpToMessage(targetId);
  }, [jumpToMessage, normalizedSearch, safeMatchIdx, searchMatchIds, searchOpen]);

  const stepSearchMatch = (delta: -1 | 1) => {
    if (!searchMatchIds.length) return;
    setActiveMatchIdx((safeMatchIdx + delta + searchMatchIds.length) % searchMatchIds.length);
  };

  function send(override?: string, isPing = false) {
    const text = (override ?? body).trim();
    const attachment = !override && !isPing ? pendingMedia ?? undefined : undefined;
    const replySnapshot = !override && !isPing ? replyTo : null;
    if ((!text && !isPing && !attachment) || !api) return;

    const finalBody = text || (attachment?.kind === 'photo' ? 'Photo' : attachment?.kind === 'voice' ? 'Voice message' : isPing ? 'Pinged to get your attention' : '');
    const tempId = -Date.now();
    const optimistic: CircleMessage = {
      id: tempId,
      thread,
      body: finalBody,
      sender_id: myUserId ?? 0,
      sender_name: data?.me.first_name || 'You',
      is_ping: isPing,
      media: attachment ?? null,
      postcard: null,
      reactions: {},
      reply_to: replySnapshot
        ? {
          id: replySnapshot.id,
          sender_name: replySnapshot.mine ? 'You' : replySnapshot.sender_name,
          body: replySnapshot.body,
          media_kind: replySnapshot.media?.kind ?? (replySnapshot.postcard ? 'postcard' : null),
        }
        : null,
      receipt: 'sending',
      mine: true,
      sent_at: new Date().toISOString(),
    };

    if (!override && !isPing) {
      setBody('');
      setPendingMedia(null);
      setReplyTo(null);
    }
    nearBottom.current = true;
    commitMessages(prev => [...(prev ?? []), optimistic]);
    if (isFestiveMessageText(finalBody)) {
      setSnowBurstKey(k => k + 1);
    }

    void api.sendMessage(thread, finalBody, isPing, attachment, replySnapshot?.id ?? null)
      .then(created => {
        const threadType = thread.startsWith('circle:') ? 'circle' : 'dm';
        if (isPing) {
          trackEvent('quick_update_sent', { kind: 'ping', thread_type: threadType });
        } else if (attachment?.kind === 'voice') {
          trackEvent('voice_note_sent', { thread_type: threadType });
        } else {
          trackEvent('message_sent', { thread_type: threadType, has_photo: attachment?.kind === 'photo' });
        }
        if (isPing) {
          setPingCooldown(true);
          if (pingTimerRef.current) clearTimeout(pingTimerRef.current);
          pingTimerRef.current = setTimeout(() => setPingCooldown(false), 5000);
        }
        commitMessages(prev =>
          (prev ?? []).map(item => (item.id === tempId ? created : item)),
        );
        if (myUserId !== undefined) {
          void markThreadSeen(myUserId, thread, created.id);
        }
        onSent?.();
      })
      .catch(() => {
        commitMessages(prev =>
          (prev ?? []).map(item => (item.id === tempId ? { ...item, receipt: 'failed' } : item)),
        );
      });
  }

  const hasPendingTranscript = useMemo(
    () => Boolean(messages?.some(m => m.transcript_status === 'pending')),
    [messages],
  );

  useEffect(() => {
    if (!hasPendingTranscript || !api) return;
    const pollTimer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      const skipIds = getCachedBlobIds(myUserId, thread);
      void api.messageThread(thread, skipIds).then(items => {
        applyIncoming(items);
      }).catch(() => undefined);
    }, 1500);
    return () => clearInterval(pollTimer);
  }, [api, applyIncoming, hasPendingTranscript, myUserId, thread]);

  const requestTranscription = useCallback(async (message: CircleMessage) => {
    if (!api || message.id < 0) return;
    commitMessages(prev =>
      prev ? prev.map(item => (item.id === message.id ? { ...item, transcript_status: 'pending' } : item)) : [],
    );
    try {
      const updated = await api.transcribeMessage(message.id);
      commitMessages(prev =>
        prev
          ? prev.map(item => (
            item.id === updated.id
              ? {
                ...item,
                transcript: updated.transcript,
                transcript_status: updated.transcript_status,
                can_transcribe: updated.can_transcribe,
              }
              : item
          ))
          : [],
      );
    } catch {
      commitMessages(prev =>
        prev ? prev.map(item => (item.id === message.id ? { ...item, transcript_status: 'failed' } : item)) : [],
      );
    }
  }, [api, commitMessages]);

  async function toggleReaction(message: CircleMessage, reaction: MessageReaction) {
    if (!api || myUserId === undefined || message.id < 0) return;
    const myKey = String(myUserId);
    const current = message.reactions ?? {};
    const nextReaction = current[myKey] === reaction ? '' : reaction;
    const optimistic: Record<string, string> = { ...current };
    if (nextReaction) optimistic[myKey] = nextReaction;
    else delete optimistic[myKey];
    commitMessages(prev =>
      prev ? prev.map(item => (item.id === message.id ? { ...item, reactions: optimistic } : item)) : [],
    );
    try {
      const updated = await api.reactToMessage(message.id, nextReaction);
      commitMessages(prev =>
        prev
          ? prev.map(item => (item.id === updated.id ? { ...item, reactions: updated.reactions ?? optimistic } : item))
          : [],
      );
    } catch {
      commitMessages(prev =>
        prev ? prev.map(item => (item.id === message.id ? message : item)) : [],
      );
    }
  }

  async function attachPhoto(source: 'library' | 'camera' = 'library') {
    setMediaError('');
    try {
      const photo = await pickChatPhoto(source);
      if (photo) setPendingMedia(photo);
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Could not select photo.');
    }
  }

  if (infoOpen) {
    return (
      <ChatInfoView
        thread={thread}
        title={title}
        subtitle={subtitle}
        avatarName={avatarName}
        messages={messages}
        onBack={() => setInfoOpen(false)}
        onPing={() => send('', true)}
        pingDisabled={action.busy || pingCooldown}
      />
    );
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} style={s.page}>
      <KeyboardAvoidingView style={s.flex} behavior="padding">
        <View style={s.header}>
          <Pressable style={s.back} accessibilityRole="button" accessibilityLabel="Back" onPress={onBack}>
            <Icon name="chevron-back" size={21} tint={color.violet} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`View ${isGroup ? 'circle' : 'contact'} info for ${title}`}
            onPress={() => { Keyboard.dismiss(); setInfoOpen(true); }}
            style={({ pressed }) => [s.headerProfileTap, pressed && { opacity: 0.72 }]}
          >
            {isGroup ? (
              <View style={s.groupAvatar}><Icon name="people-outline" size={23} tint={color.violet} /></View>
            ) : <Avatar name={avatarName ?? title} size={42} />}
            <View style={s.flex}>
              <Text maxFontSizeMultiplier={1.1} style={s.headerTitle} numberOfLines={1}>{title}</Text>
              <Quiet style={s.headerSubtitle}>{subtitle}</Quiet>
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search messages in chat"
            onPress={() => {
              if (searchOpen) {
                setSearchOpen(false);
                setSearchQuery('');
              } else {
                setSearchOpen(true);
                setActiveMatchIdx(0);
                setTimeout(() => searchInputRef.current?.focus(), 60);
              }
            }}
            style={({ pressed }) => [s.searchHeaderBtn, pressed && { opacity: 0.65 }]}
          >
            <Icon name="search-outline" size={19} tint={searchOpen ? color.violet : color.muted} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ping to get attention"
            disabled={action.busy || pingCooldown}
            onPress={() => send('', true)}
            style={({ pressed }) => [s.pingBtn, (pressed || action.busy || pingCooldown) && { opacity: 0.65 }]}
          >
            <Icon name="radio-wave" size={18} tint={color.violet} />
            <Text maxFontSizeMultiplier={1.12} style={s.pingBtnText}>{pingCooldown ? 'Sent' : 'Ping'}</Text>
          </Pressable>
        </View>
        {searchOpen ? (
          <View style={s.chatSearchBar}>
            <Icon name="search-outline" size={15} tint={color.muted} />
            <TextInput
              ref={searchInputRef}
              value={searchQuery}
              onChangeText={text => {
                setSearchQuery(text);
                setActiveMatchIdx(0);
              }}
              placeholder="Search in chat…"
              placeholderTextColor={color.muted}
              accessibilityLabel="Search messages in chat"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={() => stepSearchMatch(-1)}
              style={s.chatSearchInput}
            />
            {normalizedSearch ? (
              <View style={s.chatSearchMeta}>
                <Quiet style={s.chatSearchCount}>
                  {searchMatchIds.length ? `${safeMatchIdx + 1}/${searchMatchIds.length}` : '0'}
                </Quiet>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Previous match"
                  disabled={!searchMatchIds.length}
                  onPress={() => stepSearchMatch(-1)}
                  hitSlop={6}
                  style={({ pressed }) => [s.chatSearchArrow, { transform: [{ rotate: '180deg' }] }, pressed && { opacity: 0.6 }]}
                >
                  <Icon name="chevron-down" size={15} tint={searchMatchIds.length ? color.ink : '#C6BACE'} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Next match"
                  disabled={!searchMatchIds.length}
                  onPress={() => stepSearchMatch(1)}
                  hitSlop={6}
                  style={({ pressed }) => [s.chatSearchArrow, pressed && { opacity: 0.6 }]}
                >
                  <Icon name="chevron-down" size={15} tint={searchMatchIds.length ? color.ink : '#C6BACE'} />
                </Pressable>
              </View>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close chat search"
              hitSlop={8}
              onPress={() => {
                setSearchOpen(false);
                setSearchQuery('');
              }}
            >
              <Icon name="close-circle-outline" size={19} tint={color.muted} />
            </Pressable>
          </View>
        ) : null}
        <ScrollView
          ref={scroll}
          style={s.scroll}
          contentContainerStyle={s.list}
          onScroll={event => {
            const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
            nearBottom.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 80;
          }}
          scrollEventThrottle={16}
          onContentSizeChange={() => {
            if (nearBottom.current) scroll.current?.scrollToEnd({ animated: false });
          }}
          keyboardShouldPersistTaps="handled"
        >
          {!messages && !loadError ? <Loading /> : null}
          {messages && !messages.length ? <Quiet>No messages yet. Say hello.</Quiet> : null}
          {messages?.map((m, index) => (
            <View
              key={m.id}
              onLayout={event => {
                if (m.id > 0) messageOffsets.current.set(m.id, event.nativeEvent.layout.y);
              }}
            >
              {(index === 0 || messageDay(messages[index - 1].sent_at) !== messageDay(m.sent_at)) ? (
                <View style={s.dayDivider}><Text maxFontSizeMultiplier={1.2} style={s.dayText}>{messageDay(m.sent_at)}</Text></View>
              ) : null}
              {m.is_ping ? (
                <View style={[s.pingEvent, m.mine && s.pingEventMine]}>
                  <Icon name="radio-wave" size={16} tint={color.red} />
                  <Strong style={s.pingEventText}>{m.mine ? 'You sent a ping' : `${m.sender_name} pinged you`}</Strong>
                  <Quiet style={{ fontSize: 11 }}>{formatTime(m.sent_at)}</Quiet>
                  <MessageTicks receipt={m.receipt} mine={m.mine} />
                </View>
              ) : (
                <SwipeableMessageRow
                  message={m}
                  myUserId={myUserId}
                  highlighted={highlightedId === m.id}
                  onReply={startReply}
                  onLongPress={(msg, pageY) => setReactionTarget({ message: msg, pageY })}
                  onToggleReaction={(msg, r) => void toggleReaction(msg, r)}
                >
                  {m.media ? (
                    <View style={[
                      s.mediaBubble,
                      m.media.kind === 'photo' && s.mediaPhotoBubble,
                      m.media.kind === 'voice' && s.mediaVoiceBubble,
                      m.mine && s.mediaMine,
                    ]}>
                      {isGroup && !m.mine ? <Strong style={s.sender}>{m.sender_name}</Strong> : null}
                      {m.reply_to ? (
                        <QuotedReply
                          senderName={m.reply_to.sender_name}
                          body={m.reply_to.body}
                          mediaKind={m.reply_to.media_kind}
                          mine={m.mine}
                          onPress={() => jumpToMessage(m.reply_to!.id)}
                        />
                      ) : null}
                      {m.media.kind === 'photo' ? (
                        <ChatPhoto media={m.media} />
                      ) : (
                        <ChatVoiceMessage
                          media={m.media}
                          id={m.id}
                          mine={m.mine}
                          transcript={m.transcript}
                          transcriptStatus={m.transcript_status}
                          canTranscribe={Boolean(m.can_transcribe && m.id > 0)}
                          onTranscribe={() => void requestTranscription(m)}
                          timestamp={!(m.body && m.body !== 'Photo' && m.body !== 'Voice message') ? formatTime(m.sent_at) : undefined}
                          receiptTicks={!(m.body && m.body !== 'Photo' && m.body !== 'Voice message') ? (
                            <MessageTicks receipt={m.receipt} mine={m.mine} />
                          ) : undefined}
                        />
                      )}
                      {m.body && m.body !== 'Photo' && m.body !== 'Voice message' ? (
                        <Text maxFontSizeMultiplier={1.2} style={s.text}>
                          <HighlightedText text={m.body} query={searchOpen ? normalizedSearch : ''} />
                        </Text>
                      ) : null}
                      {m.media.kind !== 'voice' || Boolean(m.body && m.body !== 'Photo' && m.body !== 'Voice message') ? (
                        <View style={s.metaRow}>
                          <Text maxFontSizeMultiplier={1.12} style={[s.messageTime, m.mine && s.mineTime]}>{formatTime(m.sent_at)}</Text>
                          <MessageTicks receipt={m.receipt} mine={m.mine} />
                        </View>
                      ) : null}
                    </View>
                  ) : m.postcard ? (() => {
                    const winterCard = isFestivePostcard(m.postcard, m.sent_at, seasonal.isChristmas);
                    return (
                      <Pressable
                        onPress={winterCard ? () => { hapticLight(); setSnowBurstKey(k => k + 1); } : undefined}
                        style={[
                          s.postcard,
                          m.postcard.photo_data_url && s.postcardWithPhoto,
                          m.mine && s.postcardMine,
                          winterCard && s.postcardWinterOuter,
                        ]}
                      >
                        <View style={winterCard ? s.postcardWinterInner : undefined}>
                          {m.postcard.photo_data_url ? (
                            <View style={winterCard ? s.postcardWinterPhotoPad : undefined}>
                              <View style={winterCard ? s.postcardWinterPhotoClip : undefined}>
                                <PostcardPhoto uri={m.postcard.photo_data_url} />
                              </View>
                            </View>
                          ) : null}
                          <View style={[s.postcardBody, winterCard && { position: 'relative' }]}>
                            {winterCard ? (
                              <WinterPostcardStamp size={44} style={s.winterStampChat} />
                            ) : null}
                            <Text maxFontSizeMultiplier={1.1}
                              style={[s.postcardMeta, winterCard && { color: '#9B7526', paddingRight: 52 }]}
                              numberOfLines={1}>
                              {[
                                m.mine ? 'You' : m.sender_name,
                                m.postcard.area || null,
                                m.postcard.local_time || formatTime(m.sent_at),
                              ].filter(Boolean).join(' · ')}
                            </Text>
                            {m.postcard.moment ? (
                              <Text maxFontSizeMultiplier={1.2} style={[s.postcardMoment, winterCard && { paddingRight: 44 }]}>{m.postcard.moment}</Text>
                            ) : null}
                            {m.postcard.note ? (
                              <Text maxFontSizeMultiplier={1.2} style={s.postcardNote}>{m.postcard.note}</Text>
                            ) : null}
                            <View style={[s.reactionRow, winterCard && { borderColor: 'rgba(223, 196, 135, 0.5)' }]}>
                              {POSTCARD_REACTIONS.map(opt => {
                                const reactionMap = m.reactions ?? {};
                                const count = Object.values(reactionMap).filter(v => v === opt.id).length;
                                const active = myUserId !== undefined && reactionMap[String(myUserId)] === opt.id;
                                return (
                                  <Pressable
                                    key={opt.id}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected: active }}
                                    accessibilityLabel={`React with ${opt.label}`}
                                    onPress={() => void toggleReaction(m, opt.id)}
                                    style={({ pressed }) => [
                                      s.reactionPill,
                                      active && s.reactionPillActive,
                                      pressed && { opacity: 0.72 },
                                    ]}
                                  >
                                    <Text maxFontSizeMultiplier={1.2} style={[s.reactionText, active && s.reactionTextActive]}>
                                      {opt.label}{count > 0 ? ` ${count}` : ''}
                                    </Text>
                                  </Pressable>
                                );
                              })}
                            </View>
                          </View>
                        </View>
                      </Pressable>
                    );
                  })() : (
                    <Pressable
                      onPress={isFestiveMessageText(m.body) ? () => { hapticLight(); setSnowBurstKey(k => k + 1); } : undefined}
                      style={[s.bubble, m.mine && s.mine, m.receipt === 'failed' && s.bubbleFailed]}
                    >
                      {isGroup && !m.mine ? <Strong style={s.sender}>{m.sender_name}</Strong> : null}
                      {m.reply_to ? (
                        <QuotedReply
                          senderName={m.reply_to.sender_name}
                          body={m.reply_to.body}
                          mediaKind={m.reply_to.media_kind}
                          mine={m.mine}
                          onPress={() => jumpToMessage(m.reply_to!.id)}
                        />
                      ) : null}
                      <Text maxFontSizeMultiplier={1.2} style={s.text}>
                        <HighlightedText text={m.body} query={searchOpen ? normalizedSearch : ''} />
                      </Text>
                      <View style={s.metaRow}>
                        <Text maxFontSizeMultiplier={1.12} style={[s.messageTime, m.mine && s.mineTime]}>
                          {m.receipt === 'failed' ? 'Not sent' : formatTime(m.sent_at)}
                        </Text>
                        <MessageTicks receipt={m.receipt} mine={m.mine} />
                      </View>
                    </Pressable>
                  )}
                </SwipeableMessageRow>
              )}
            </View>
          ))}
        </ScrollView>
        {loadError ? <Notice text={loadError} onRetry={() => void load()} /> : null}
        <Notice text={action.error} />
        <View style={s.composer}>
          {sosActive && quickMessages.length ? (
            <View style={s.quickSection}>
              <Quiet style={s.quickLabel}>Quick messages</Quiet>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.quickRow}>
                {quickMessages.map(msg => (
                  <Pressable
                    key={msg}
                    accessibilityRole="button"
                    accessibilityLabel={`Send quick message: ${msg}`}
                    disabled={action.busy}
                    onPress={() => send(msg)}
                    style={({ pressed }) => [s.quickChip, (pressed || action.busy) && { opacity: 0.65 }]}
                  >
                    <Strong style={s.quickText}>{msg}</Strong>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : null}
          {mediaError ? <Notice text={mediaError} /> : null}
          {replyTo ? (
            <View style={s.replyBar}>
              <View style={s.replyBarAccent} />
              <View style={s.flex}>
                <Strong style={s.replyBarSender}>
                  Replying to {replyTo.mine ? 'yourself' : replyTo.sender_name}
                </Strong>
                <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={s.replyBarText}>
                  {replyTo.media?.kind === 'photo' && (!replyTo.body || replyTo.body === 'Photo')
                    ? 'Photo'
                    : replyTo.media?.kind === 'voice' && (!replyTo.body || replyTo.body === 'Voice message')
                      ? 'Voice message'
                      : replyTo.body}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel reply"
                hitSlop={8}
                onPress={() => setReplyTo(null)}
                style={s.replyBarClose}
              >
                <Icon name="close-circle-outline" tint={color.muted} size={20} />
              </Pressable>
            </View>
          ) : null}
          {pendingMedia ? (
            <View style={s.attachmentPreview}>
              <View style={s.flex}>
                <Strong>{pendingMedia.kind === 'photo' ? 'Photo attached' : 'Voice message ready'}</Strong>
                <Quiet style={{ fontSize: 12 }}>Add a caption or send when ready.</Quiet>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Remove attachment" onPress={() => setPendingMedia(null)} style={s.attachButton}>
                <Icon name="close-circle-outline" tint={color.muted} size={21} />
              </Pressable>
            </View>
          ) : null}
          {recording ? (
            <ChatVoiceRecorder
              onCancel={() => setRecording(false)}
              onReady={media => { setPendingMedia(media); setRecording(false); }}
            />
          ) : <View style={s.composerRow}>
            <View style={s.composerField}>
              <TextInput
                ref={inputRef}
                multiline
                maxLength={1000}
                style={s.input}
                accessibilityLabel="Write message"
                value={body}
                onChangeText={setBody}
                placeholder="Message"
                placeholderTextColor={color.muted}
              />
              <Pressable accessibilityRole="button" accessibilityLabel="Attach photo from library" disabled={action.busy}
                onPress={() => void attachPhoto('library')} style={s.fieldAction} hitSlop={3}>
                <Icon name="attach-outline" tint={color.muted} size={19} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Take a photo" disabled={action.busy}
                onPress={() => void attachPhoto('camera')} style={s.fieldAction} hitSlop={3}>
                <Icon name="camera-outline" tint={color.muted} size={22} />
              </Pressable>
            </View>
            {!body.trim() && !pendingMedia ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Record voice message" disabled={action.busy}
                onPress={() => { setMediaError(''); setRecording(true); }} style={s.sendButton}>
                <Icon name="microphone-outline" size={22} tint={color.white} />
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel="Send message" disabled={action.busy}
                onPress={() => send()} style={[s.sendButton, action.busy && s.sendDisabled]}>
                <Icon name="arrow-forward" size={21} tint={color.white} />
              </Pressable>
            )}
          </View>}
        </View>
      </KeyboardAvoidingView>

      {reactionTarget ? (
        <Modal transparent animationType="fade" visible onRequestClose={() => setReactionTarget(null)}>
          <Pressable style={s.reactionBackdrop} onPress={() => setReactionTarget(null)}>
            <View
              style={[
                s.reactionPickerWrap,
                {
                  top: Math.max(76, Math.min(windowHeight - 170, reactionTarget.pageY - 68)),
                  alignSelf: reactionTarget.message.mine ? 'flex-end' : 'flex-start',
                },
              ]}
            >
              <View style={s.emojiBar}>
                {QUICK_EMOJI_REACTIONS.map(emoji => {
                  const selected =
                    myUserId !== undefined &&
                    (reactionTarget.message.reactions ?? {})[String(myUserId)] === emoji;
                  return (
                    <Pressable
                      key={emoji}
                      accessibilityRole="button"
                      accessibilityLabel={`React with ${emoji}`}
                      onPress={() => {
                        const target = reactionTarget.message;
                        setReactionTarget(null);
                        void toggleReaction(target, emoji);
                      }}
                      style={({ pressed }) => [
                        s.emojiOption,
                        selected && s.emojiOptionSelected,
                        pressed && { transform: [{ scale: 1.18 }] },
                      ]}
                    >
                      <Text maxFontSizeMultiplier={1.2} style={s.emojiOptionText}>{emoji}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Reply to message"
                onPress={() => {
                  const target = reactionTarget.message;
                  setReactionTarget(null);
                  startReply(target);
                }}
                style={({ pressed }) => [s.quickReplyAction, pressed && { opacity: 0.72 }]}
              >
                <Icon name="reply-outline" size={16} tint={color.ink} />
                <Strong style={s.quickReplyText}>Reply</Strong>
              </Pressable>
            </View>
          </Pressable>
        </Modal>
      ) : null}
      <FestiveSnowBurst trigger={snowBurstKey} />
    </SafeAreaView>
  );
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const lower = text.toLowerCase();
  const parts: { text: string; hit: boolean }[] = [];
  let start = 0;
  let idx = lower.indexOf(query, start);
  while (idx !== -1) {
    if (idx > start) parts.push({ text: text.slice(start, idx), hit: false });
    parts.push({ text: text.slice(idx, idx + query.length), hit: true });
    start = idx + query.length;
    idx = lower.indexOf(query, start);
  }
  if (start < text.length) parts.push({ text: text.slice(start), hit: false });
  return (
    <>
      {parts.map((part, i) =>
        part.hit ? (
          <Text maxFontSizeMultiplier={1.12} key={i} style={s.searchHit}>{part.text}</Text>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

function messageDay(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function PostcardPhoto({ uri }: { uri: string }) {
  const [width, setWidth] = useState(0);
  const [failed, setFailed] = useState(false);
  const source = normalizePostcardImage(uri);

  return (
    <View
      style={s.postcardPhotoFrame}
      onLayout={event => setWidth(Math.round(event.nativeEvent.layout.width))}
    >
      {failed ? (
        <View style={s.postcardPhotoFallback}>
          <Quiet>Photo could not be displayed.</Quiet>
          <Button label="Try again" variant="link" onPress={() => setFailed(false)} />
        </View>
      ) : width > 0 ? (
        <Image
          source={{ uri: source }}
          style={{ width, height: 165 }}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: scale(9),
    paddingHorizontal: scale(12), paddingVertical: scale(10),
    backgroundColor: '#FFFCFA', borderBottomWidth: 1, borderColor: color.line,
  },
  back: { width: scale(36), height: scale(44), alignItems: 'center', justifyContent: 'center' },
  groupAvatar: { width: scale(42), height: scale(42), borderRadius: scale(21), backgroundColor: color.lilac, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, minWidth: 0, gap: 1 },
  headerTitle: { fontFamily: 'DMSans_700Bold', fontSize: sf(17), color: color.ink },
  headerSubtitle: { fontSize: sf(12), lineHeight: sf(16) },
  scroll: { flex: 1, minHeight: 0, backgroundColor: '#F8F2F4' },
  list: { paddingHorizontal: scale(16), paddingVertical: scale(14), gap: scale(7), flexGrow: 1, justifyContent: 'flex-end' },
  dayDivider: { alignSelf: 'center', marginVertical: scale(10), paddingHorizontal: scale(12), paddingVertical: scale(5), borderRadius: scale(14), backgroundColor: '#EDE3EF' },
  dayText: { fontFamily: 'DMSans_700Bold', fontSize: sf(11), color: color.muted },
  bubble: { maxWidth: '83%', alignSelf: 'flex-start', borderRadius: scale(17), borderBottomLeftRadius: scale(4), backgroundColor: '#FFFCFA', paddingHorizontal: scale(12), paddingTop: scale(9), paddingBottom: scale(6), gap: 2, borderWidth: 1, borderColor: color.line },
  mine: { alignSelf: 'flex-end', borderBottomLeftRadius: scale(17), borderBottomRightRadius: scale(4), backgroundColor: '#E4D9FF', borderColor: '#D9C9F5' },
  bubbleFailed: { borderColor: color.red, backgroundColor: color.rose },
  sender: { fontSize: sf(12), color: color.violet },
  text: { fontFamily: 'DMSans_400Regular', fontSize: sf(15.5), color: color.ink, lineHeight: sf(22) },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: scale(4), marginTop: 2 },
  messageTime: { fontFamily: 'DMSans_400Regular', fontSize: sf(10.5), color: color.muted },
  mineTime: { color: '#60488A' },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(10),
    backgroundColor: '#F6F2FA',
    borderRadius: scale(12),
    paddingVertical: scale(8),
    paddingHorizontal: scale(10),
    borderWidth: 1,
    borderColor: '#E6DCEE',
  },
  replyBarAccent: {
    width: scale(3),
    alignSelf: 'stretch',
    borderRadius: 2,
    backgroundColor: color.violet,
  },
  replyBarSender: { fontSize: sf(12), lineHeight: sf(15), color: color.violet },
  replyBarText: { fontFamily: 'DMSans_400Regular', fontSize: sf(13), lineHeight: sf(17), color: color.muted },
  replyBarClose: { padding: scale(4) },
  reactionBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(28, 21, 58, 0.22)',
    paddingHorizontal: scale(16),
  },
  reactionPickerWrap: {
    position: 'absolute',
    gap: scale(6),
    marginHorizontal: scale(16),
  },
  emojiBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(4),
    paddingHorizontal: scale(8),
    paddingVertical: scale(6),
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6DCEE',
    boxShadow: '0 8px 22px rgba(35, 19, 64, 0.18)',
  },
  emojiOption: {
    width: scale(40),
    height: scale(40),
    borderRadius: scale(20),
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiOptionSelected: {
    backgroundColor: color.lilac,
  },
  emojiOptionText: {
    fontSize: sf(23),
    lineHeight: sf(27),
  },
  quickReplyAction: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(6),
    paddingHorizontal: scale(13),
    paddingVertical: scale(8),
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6DCEE',
    boxShadow: '0 4px 12px rgba(35, 19, 64, 0.12)',
  },
  quickReplyText: {
    fontSize: sf(13),
    color: color.ink,
  },
  postcard: {
    maxWidth: '88%',
    alignSelf: 'flex-start',
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: scale(20),
    overflow: 'hidden',
    boxShadow: '0 6px 16px rgba(48, 19, 51, 0.06)',
  },
  postcardWithPhoto: {
    width: scale(264),
  },
  postcardMine: {
    alignSelf: 'flex-end',
    borderColor: '#D9CBE8',
  },
  postcardWinterOuter: {
    backgroundColor: '#FCF7EE',
    borderColor: '#E5CFA0',
    padding: scale(6),
    borderRadius: scale(22),
    boxShadow: '0 8px 20px rgba(84, 58, 24, 0.10)',
  },
  postcardWinterInner: {
    borderRadius: scale(16),
    borderWidth: 1,
    borderColor: 'rgba(200, 155, 60, 0.42)',
    backgroundColor: '#FFFDFA',
    overflow: 'hidden',
  },
  postcardWinterPhotoPad: {
    padding: scale(6),
    paddingBottom: 0,
  },
  postcardWinterPhotoClip: {
    borderRadius: scale(10),
    overflow: 'hidden',
  },
  winterStampChat: {
    position: 'absolute',
    top: 8,
    right: 4,
    zIndex: 2,
  },
  postcardPhotoFrame: {
    width: '100%',
    height: scale(165),
    backgroundColor: '#EFEAF6',
    overflow: 'hidden',
  },
  postcardPhotoFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: scale(4),
  },
  postcardBody: {
    paddingHorizontal: scale(14),
    paddingVertical: scale(12),
    gap: scale(3),
  },
  postcardMeta: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
    color: color.muted,
  },
  postcardMoment: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(19),
    lineHeight: sf(24),
    letterSpacing: -0.3,
    color: color.ink,
  },
  postcardNote: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(14),
    lineHeight: sf(19),
    color: color.ink,
  },
  reactionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: scale(6),
    marginTop: scale(7),
    paddingTop: scale(7),
    borderTopWidth: 1,
    borderColor: 'rgba(231, 220, 232, 0.7)',
  },
  reactionPill: {
    paddingHorizontal: scale(9),
    paddingVertical: scale(4),
    borderRadius: 999,
    backgroundColor: color.paper,
    borderWidth: 1,
    borderColor: color.line,
  },
  reactionPillActive: {
    backgroundColor: '#EEE6FA',
    borderColor: color.violet,
  },
  reactionText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
    color: color.muted,
  },
  reactionTextActive: {
    color: color.violet,
  },
  composer: { gap: scale(8), paddingHorizontal: scale(12), paddingTop: scale(9), paddingBottom: scale(8), backgroundColor: '#FFFCFA', borderTopWidth: 1, borderColor: color.line },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: scale(8) },
  attachButton: { width: scale(44), height: scale(46), alignItems: 'center', justifyContent: 'center' },
  composerField: {
    flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-end',
    backgroundColor: color.paper, borderRadius: scale(24), borderWidth: 1, borderColor: color.line,
    paddingRight: scale(5),
  },
  fieldAction: { width: scale(36), height: scale(44), alignItems: 'center', justifyContent: 'center' },
  attachmentPreview: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: scale(12), borderRadius: scale(14), backgroundColor: color.lilac },
  mediaBubble: { alignSelf: 'flex-start', maxWidth: '85%', backgroundColor: '#FFFCFA', borderRadius: scale(17), borderWidth: 1, borderColor: color.line, paddingHorizontal: scale(10), paddingTop: scale(9), paddingBottom: scale(6), gap: scale(4) },
  mediaPhotoBubble: { width: scale(264), padding: scale(8) },
  mediaVoiceBubble: { width: scale(268), maxWidth: '86%', paddingHorizontal: scale(11), paddingTop: scale(10), paddingBottom: scale(7) },
  mediaMine: { alignSelf: 'flex-end', backgroundColor: '#E4D9FF', borderColor: '#D9C9F5' },
  sendButton: { width: scale(46), height: scale(46), borderRadius: scale(23), backgroundColor: color.violet, alignItems: 'center', justifyContent: 'center' },
  sendDisabled: { backgroundColor: color.lilac },
  quickSection: { gap: scale(6) },
  quickLabel: { fontSize: sf(12), color: color.red },
  quickRow: { gap: scale(8), paddingRight: scale(8) },
  quickChip: {
    minHeight: scale(40),
    justifyContent: 'center',
    paddingHorizontal: scale(13),
    paddingVertical: scale(8),
    borderRadius: scale(20),
    backgroundColor: color.rose,
    borderWidth: 1,
    borderColor: '#E5BFC3',
  },
  quickText: { fontSize: sf(13), color: color.red },
  pingBtn: { minHeight: scale(44), minWidth: scale(44), alignItems: 'center', justifyContent: 'center', gap: 1 },
  pingBtnText: { fontFamily: 'DMSans_700Bold', fontSize: sf(10), color: color.violet },
  searchHeaderBtn: { width: scale(36), height: scale(44), alignItems: 'center', justifyContent: 'center' },
  chatSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(8),
    paddingHorizontal: scale(14),
    paddingVertical: scale(7),
    backgroundColor: '#FFFCFA',
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  chatSearchInput: {
    flex: 1,
    minWidth: 0,
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(14.5),
    color: color.ink,
    paddingVertical: scale(5),
  },
  chatSearchMeta: { flexDirection: 'row', alignItems: 'center', gap: scale(4) },
  chatSearchCount: { fontSize: sf(12), color: color.muted, marginRight: 2 },
  chatSearchArrow: { padding: scale(4) },
  searchHit: { backgroundColor: '#FFF0A8', color: color.ink },
  pingEvent: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: scale(7), paddingHorizontal: scale(12), paddingVertical: scale(7), borderRadius: scale(15), backgroundColor: color.rose },
  pingEventMine: { alignSelf: 'center' },
  pingEventText: { fontSize: sf(12), color: color.red },
  headerProfileTap: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: scale(10) },
  input: { flex: 1, minWidth: 0, fontFamily: 'DMSans_400Regular', color: color.ink, fontSize: sf(16), minHeight: scale(44), maxHeight: scale(110), paddingLeft: scale(15), paddingRight: scale(3), paddingVertical: scale(10), textAlignVertical: 'center' },

});
