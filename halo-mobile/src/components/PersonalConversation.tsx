import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, Vibration, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ChatMedia, CircleMessage, PostcardReaction } from '../api';
import { ChatPhoto, ChatVoiceMessage, ChatVoiceRecorder, pickChatPhoto } from './ChatAttachments';
import { ChatInfoView } from './ChatInfoSheet';
import { markThreadSeen } from '../inbox-unread';
import { normalizePostcardImage } from '../postcard-image';
import { formatTime, useAction, useSession } from '../session';
import { DEFAULT_SOS_QUICK_MESSAGES, readQuickMessages } from '../user-preferences';
import { Avatar, Button, color, Icon, Loading, Notice, Quiet, Strong } from './ui';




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
  const [quickMessages, setQuickMessages] = useState<string[]>(DEFAULT_SOS_QUICK_MESSAGES);
  const [messages, setMessages] = useState<CircleMessage[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [body, setBody] = useState('');
  const [pendingMedia, setPendingMedia] = useState<ChatMedia | null>(null);
  const [recording, setRecording] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [detectedSos, setDetectedSos] = useState(false);
  const [pingCooldown, setPingCooldown] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const lastPingId = useRef<number | null>(null);
  const pingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const action = useAction();

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 40);
    });
    return () => {
      sub.remove();
      if (pingTimerRef.current) clearTimeout(pingTimerRef.current);
    };
  }, []);
  const scroll = useRef<ScrollView>(null);
  const nearBottom = useRef(true);
  const isGroup = thread.startsWith('circle:');
  const myUserId = data?.me.id;
  const sosActive = sosActiveProp ?? detectedSos;

  const load = useCallback(async () => {
    if (!api) return;
    try {
      const items = await api.messageThread(thread);
      setMessages(items);
      setLoadError('');
      const last = items[items.length - 1];
      if (last && myUserId !== undefined) {
        void markThreadSeen(myUserId, thread, last.id);
      }
    } catch {
      setLoadError('Couldn’t load messages. Pull or retry in a moment.');
    }
  }, [api, myUserId, thread]);

  useEffect(() => {
    let active = true;
    const fetchThread = () => {
      if (!api) return;
      void api.messageThread(thread).then(items => {
        if (!active) return;
        const newestIncomingPing = [...items].reverse().find(m => m.is_ping && !m.mine);
        if (lastPingId.current === null) {
          lastPingId.current = newestIncomingPing?.id ?? 0;
        } else if (newestIncomingPing && newestIncomingPing.id > lastPingId.current) {
          lastPingId.current = newestIncomingPing.id;
          void triggerPingAlert(newestIncomingPing.sender_name, newestIncomingPing.body);
        }
        const last = items[items.length - 1];
        if (last && data?.me.id !== undefined) {
          void markThreadSeen(data.me.id, thread, last.id);
        }
        setMessages(prev => {
          if (
            prev &&
            prev.length === items.length &&
            prev[prev.length - 1]?.id === items[items.length - 1]?.id &&
            prev.every((m, idx) => JSON.stringify(m.reactions ?? {}) === JSON.stringify(items[idx]?.reactions ?? {}))
          ) {
            return prev;
          }
          return items;
        });
        setLoadError('');
      }).catch(() => {
        if (active) setLoadError('Couldn’t load messages. Pull or retry in a moment.');
      });
    };
    fetchThread();
    if (data?.me.id !== undefined) {
      void readQuickMessages(data.me.id).then(items => { if (active) setQuickMessages(items); });
    }
    if (sosActiveProp === undefined && api) {
      void api.sosIncidents().then(items => {
        if (active) setDetectedSos(items.some(item => item.status === 'active'));
      }).catch(() => undefined);
    }
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') fetchThread();
    }, 8_000);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') fetchThread();
    });
    return () => {
      active = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [api, data?.me.id, thread, sosActiveProp]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (infoOpen) {
        setInfoOpen(false);
        return true;
      }
      onBack();
      return true;
    });
    return () => listener.remove();
  }, [infoOpen, onBack]);

  function send(override?: string, isPing = false) {
    const text = (override ?? body).trim();
    const attachment = !override && !isPing ? pendingMedia ?? undefined : undefined;
    if ((!text && !isPing && !attachment) || !api) return;
    void action.run(async () => {
      const created = await api.sendMessage(thread, text || (isPing ? 'Pinged to get your attention' : ''), isPing, attachment);
      if (!override && !isPing) {
        setBody('');
        setPendingMedia(null);
      }
      if (isPing) {
        setPingCooldown(true);
        if (pingTimerRef.current) clearTimeout(pingTimerRef.current);
        pingTimerRef.current = setTimeout(() => setPingCooldown(false), 5000);
      }
      nearBottom.current = true;
      setMessages(prev => [...(prev ?? []), created]);
      onSent?.();
    });
  }

  async function toggleReaction(message: CircleMessage, reaction: PostcardReaction) {
    if (!api || data?.me.id === undefined) return;
    const myKey = String(data.me.id);
    const current = message.reactions ?? {};
    const nextReaction = current[myKey] === reaction ? '' : reaction;
    const optimistic: Record<string, string> = { ...current };
    if (nextReaction) optimistic[myKey] = nextReaction;
    else delete optimistic[myKey];
    setMessages(prev =>
      prev ? prev.map(item => (item.id === message.id ? { ...item, reactions: optimistic } : item)) : prev,
    );
    try {
      const updated = await api.reactToMessage(message.id, nextReaction);
      setMessages(prev =>
        prev ? prev.map(item => (item.id === updated.id ? updated : item)) : prev,
      );
    } catch {
      // Revert cleanly if offline or failed.
      setMessages(prev =>
        prev ? prev.map(item => (item.id === message.id ? message : item)) : prev,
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
              <Text style={s.headerTitle} numberOfLines={1}>{title}</Text>
              <Quiet style={s.headerSubtitle}>{subtitle}</Quiet>
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ping to get attention"
            disabled={action.busy || pingCooldown}
            onPress={() => send('', true)}
            style={({ pressed }) => [s.pingBtn, (pressed || action.busy || pingCooldown) && { opacity: 0.65 }]}
          >
            <Icon name="radio-wave" size={18} tint={color.violet} />
            <Text style={s.pingBtnText}>{pingCooldown ? 'Sent' : 'Ping'}</Text>
          </Pressable>
        </View>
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
            <Fragment key={m.id}>
              {(index === 0 || messageDay(messages[index - 1].sent_at) !== messageDay(m.sent_at)) ? (
                <View style={s.dayDivider}><Text style={s.dayText}>{messageDay(m.sent_at)}</Text></View>
              ) : null}
              {m.is_ping ? (
            <View style={[s.pingEvent, m.mine && s.pingEventMine]}>
              <Icon name="radio-wave" size={16} tint={color.red} />
              <Strong style={s.pingEventText}>{m.mine ? 'You sent a ping' : `${m.sender_name} pinged you`}</Strong>
              <Quiet style={{ fontSize: 11 }}>{formatTime(m.sent_at)}</Quiet>
            </View>
          ) : m.media ? (
            <View style={[s.mediaBubble, m.media.kind === 'photo' && s.mediaPhotoBubble, m.mine && s.mediaMine]}>
              {isGroup && !m.mine ? <Strong style={s.sender}>{m.sender_name}</Strong> : null}
              {m.media.kind === 'photo' ? <ChatPhoto media={m.media} /> : <ChatVoiceMessage media={m.media} id={m.id} />}
              {m.body && m.body !== 'Photo' && m.body !== 'Voice message' ? <Text style={s.text}>{m.body}</Text> : null}
              <Text style={[s.messageTime, m.mine && s.mineTime]}>{formatTime(m.sent_at)}</Text>
            </View>
          ) : m.postcard ? (
            <View style={[s.postcard, m.postcard.photo_data_url && s.postcardWithPhoto, m.mine && s.postcardMine]}>
              {m.postcard.photo_data_url ? (
                <PostcardPhoto uri={m.postcard.photo_data_url} />
              ) : null}
              <View style={s.postcardBody}>
                <Text style={s.postcardMeta} numberOfLines={1}>
                  {[
                    m.mine ? 'You' : m.sender_name,
                    m.postcard.area || null,
                    m.postcard.local_time || formatTime(m.sent_at),
                  ].filter(Boolean).join(' · ')}
                </Text>
                {m.postcard.moment ? (
                  <Text style={s.postcardMoment}>{m.postcard.moment}</Text>
                ) : null}
                {m.postcard.note ? (
                  <Text style={s.postcardNote}>{m.postcard.note}</Text>
                ) : null}
                <View style={s.reactionRow}>
                  {POSTCARD_REACTIONS.map(opt => {
                    const reactionMap = m.reactions ?? {};
                    const count = Object.values(reactionMap).filter(v => v === opt.id).length;
                    const active = data?.me.id !== undefined && reactionMap[String(data.me.id)] === opt.id;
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
                        <Text style={[s.reactionText, active && s.reactionTextActive]}>
                          {opt.label}{count > 0 ? ` ${count}` : ''}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>
          ) : (
            <View style={[s.bubble, m.mine && s.mine]}>
              {isGroup && !m.mine ? <Strong style={s.sender}>{m.sender_name}</Strong> : null}
              <Text style={s.text}>{m.body}</Text>
              <Text style={[s.messageTime, m.mine && s.mineTime]}>{formatTime(m.sent_at)}</Text>
            </View>
              )}
            </Fragment>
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
                multiline
                maxLength={1000}
                editable={!action.busy}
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
    </SafeAreaView>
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
    flexDirection: 'row', alignItems: 'center', gap: 9,
    paddingHorizontal: 12, paddingVertical: 10,
    backgroundColor: '#FFFCFA', borderBottomWidth: 1, borderColor: color.line,
  },
  back: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  groupAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: color.lilac, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, minWidth: 0, gap: 1 },
  headerTitle: { fontFamily: 'DMSans_700Bold', fontSize: 17, color: color.ink },
  headerSubtitle: { fontSize: 12, lineHeight: 16 },
  scroll: { flex: 1, minHeight: 0, backgroundColor: '#F8F2F4' },
  list: { paddingHorizontal: 16, paddingVertical: 14, gap: 7, flexGrow: 1, justifyContent: 'flex-end' },
  dayDivider: { alignSelf: 'center', marginVertical: 10, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14, backgroundColor: '#EDE3EF' },
  dayText: { fontFamily: 'DMSans_700Bold', fontSize: 11, color: color.muted },
  bubble: { maxWidth: '83%', alignSelf: 'flex-start', borderRadius: 17, borderBottomLeftRadius: 4, backgroundColor: '#FFFCFA', paddingHorizontal: 12, paddingTop: 9, paddingBottom: 6, gap: 2, borderWidth: 1, borderColor: color.line },
  mine: { alignSelf: 'flex-end', borderBottomLeftRadius: 17, borderBottomRightRadius: 4, backgroundColor: '#E4D9FF', borderColor: '#D9C9F5' },
  sender: { fontSize: 12, color: color.violet },
  text: { fontFamily: 'DMSans_400Regular', fontSize: 15.5, color: color.ink, lineHeight: 22 },
  messageTime: { alignSelf: 'flex-end', fontFamily: 'DMSans_400Regular', fontSize: 10.5, color: color.muted, marginTop: 2 },
  mineTime: { color: '#60488A' },
  postcard: {
    maxWidth: '88%',
    alignSelf: 'flex-start',
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 20,
    overflow: 'hidden',
    boxShadow: '0 6px 16px rgba(48, 19, 51, 0.06)',
  },
  postcardWithPhoto: {
    width: 264,
  },
  postcardMine: {
    alignSelf: 'flex-end',
    borderColor: '#D9CBE8',
  },
  postcardPhotoFrame: {
    width: '100%',
    height: 165,
    backgroundColor: '#EFEAF6',
    overflow: 'hidden',
  },
  postcardPhotoFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  postcardBody: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 3,
  },
  postcardMeta: {
    fontFamily: 'DMSans_700Bold',
    fontSize: 11.5,
    color: color.muted,
  },
  postcardMoment: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: 19,
    lineHeight: 24,
    letterSpacing: -0.3,
    color: color.ink,
  },
  postcardNote: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 14,
    lineHeight: 19,
    color: color.ink,
  },
  reactionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 7,
    paddingTop: 7,
    borderTopWidth: 1,
    borderColor: 'rgba(231, 220, 232, 0.7)',
  },
  reactionPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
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
    fontSize: 11.5,
    color: color.muted,
  },
  reactionTextActive: {
    color: color.violet,
  },
  composer: { gap: 8, paddingHorizontal: 12, paddingTop: 9, paddingBottom: 8, backgroundColor: '#FFFCFA', borderTopWidth: 1, borderColor: color.line },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  attachButton: { width: 44, height: 46, alignItems: 'center', justifyContent: 'center' },
  composerField: {
    flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-end',
    backgroundColor: color.paper, borderRadius: 24, borderWidth: 1, borderColor: color.line,
    paddingRight: 5,
  },
  fieldAction: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  attachmentPreview: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, borderRadius: 14, backgroundColor: color.lilac },
  mediaBubble: { alignSelf: 'flex-start', maxWidth: '83%', backgroundColor: '#FFFCFA', borderRadius: 17, padding: 8, gap: 4 },
  mediaPhotoBubble: { width: 264 },
  mediaMine: { alignSelf: 'flex-end', backgroundColor: '#E4D9FF' },
  sendButton: { width: 46, height: 46, borderRadius: 23, backgroundColor: color.violet, alignItems: 'center', justifyContent: 'center' },
  sendDisabled: { backgroundColor: color.lilac },
  quickSection: { gap: 6 },
  quickLabel: { fontSize: 12, color: color.red },
  quickRow: { gap: 8, paddingRight: 8 },
  quickChip: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: color.rose,
    borderWidth: 1,
    borderColor: '#E5BFC3',
  },
  quickText: { fontSize: 13, color: color.red },
  pingBtn: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', gap: 1 },
  pingBtnText: { fontFamily: 'DMSans_700Bold', fontSize: 10, color: color.violet },
  pingEvent: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 15, backgroundColor: color.rose },
  pingEventMine: { alignSelf: 'center' },
  pingEventText: { fontSize: 12, color: color.red },
  headerProfileTap: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { flex: 1, minWidth: 0, fontFamily: 'DMSans_400Regular', color: color.ink, fontSize: 16, minHeight: 44, maxHeight: 110, paddingLeft: 15, paddingRight: 3, paddingVertical: 10, textAlignVertical: 'center' },

});
