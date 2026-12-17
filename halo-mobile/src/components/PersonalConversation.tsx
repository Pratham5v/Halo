import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { CircleMessage } from '../api';
import { formatTime, useAction, useSession } from '../session';
import { Avatar, Button, color, Icon, Loading, Notice, Quiet, Strong } from './ui';

const sosQuickMessages = [
  "Can't talk right now, please call me",
  "I'm in a cab — watch my location",
  'Please come meet me',
  "I'm safe right now, stay on with me",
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
  const { api } = useSession();
  const [messages, setMessages] = useState<CircleMessage[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [body, setBody] = useState('');
  const [detectedSos, setDetectedSos] = useState(false);
  const action = useAction();
  const scroll = useRef<ScrollView>(null);
  const isGroup = thread.startsWith('circle:');
  const sosActive = sosActiveProp ?? detectedSos;

  const load = useCallback(async () => {
    if (!api) return;
    try {
      const items = await api.messageThread(thread);
      setMessages(items);
      setLoadError('');
    } catch {
      setLoadError('Couldn’t load messages. Pull or retry in a moment.');
    }
  }, [api, thread]);

  useEffect(() => {
    let active = true;
    const fetchThread = () => {
      if (!api) return;
      void api.messageThread(thread).then(items => {
        if (active) {
          setMessages(items);
          setLoadError('');
        }
      }).catch(() => {
        if (active) setLoadError('Couldn’t load messages. Pull or retry in a moment.');
      });
    };
    fetchThread();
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
  }, [api, thread, sosActiveProp]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => listener.remove();
  }, [onBack]);

  function send(override?: string) {
    const text = (override ?? body).trim();
    if (!text || !api) return;
    void action.run(async () => {
      const created = await api.sendMessage(thread, text);
      if (!override) setBody('');
      setMessages(prev => [...(prev ?? []), created]);
      onSent?.();
    });
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} style={s.page}>
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.header}>
          <Pressable style={s.back} accessibilityRole="button" accessibilityLabel="Back" onPress={onBack}>
            <Icon name="chevron-back" />
          </Pressable>
          <View style={s.flex}>
            <Strong>{title}</Strong>
            <Quiet style={{ fontSize: 12 }}>{subtitle}</Quiet>
          </View>
          {avatarName ? <Avatar name={avatarName} size={38} /> : null}
        </View>
        <Quiet style={s.hint}>
          {isGroup ? 'Visible to active members of this circle.' : 'Private conversation between you two.'}
        </Quiet>
        <ScrollView
          ref={scroll}
          style={s.scroll}
          contentContainerStyle={s.list}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
          keyboardShouldPersistTaps="handled"
        >
          {!messages && !loadError ? <Loading /> : null}
          {messages && !messages.length ? <Quiet>No messages yet. Say hello.</Quiet> : null}
          {messages?.map(m => (
            <View key={m.id} style={[s.bubble, m.mine && s.mine]}>
              {isGroup && !m.mine ? <Strong style={s.sender}>{m.sender_name}</Strong> : null}
              <Text style={[s.text, m.mine && { color: 'white' }]}>{m.body}</Text>
              <Quiet style={{ color: m.mine ? '#EEE8FF' : color.muted, fontSize: 11 }}>{formatTime(m.sent_at)}</Quiet>
            </View>
          ))}
        </ScrollView>
        {loadError ? <Notice text={loadError} onRetry={() => void load()} /> : null}
        <Notice text={action.error} />
        <View style={s.composer}>
          {sosActive ? (
            <View style={s.quickSection}>
              <Quiet style={s.quickLabel}>Quick messages</Quiet>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.quickRow}>
                {sosQuickMessages.map(msg => (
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
          <TextInput
            multiline
            maxLength={1000}
            editable={!action.busy}
            style={[s.input, { maxHeight: 110 }]}
            accessibilityLabel="Write message"
            value={body}
            onChangeText={setBody}
            placeholder={`Message ${title}…`}
            placeholderTextColor={color.muted}
          />
          <Button label="Send message" busy={action.busy} disabled={!body.trim()} onPress={() => send()} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper, paddingHorizontal: 18, paddingVertical: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -8 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  hint: { marginVertical: 10, fontSize: 13 },
  scroll: { flex: 1, minHeight: 0 },
  list: { gap: 12, paddingVertical: 10 },
  bubble: { maxWidth: '85%', alignSelf: 'flex-start', borderRadius: 18, borderBottomLeftRadius: 4, backgroundColor: '#EEE9F8', padding: 13, gap: 4 },
  mine: { alignSelf: 'flex-end', borderBottomLeftRadius: 18, borderBottomRightRadius: 4, backgroundColor: color.violet },
  sender: { fontSize: 12, color: color.lilacText },
  text: { fontFamily: 'DMSans_400Regular', fontSize: 15, color: color.ink, lineHeight: 21 },
  composer: { gap: 8, paddingTop: 8 },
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
  input: { fontFamily: 'DMSans_400Regular', color: color.ink, fontSize: 15, minHeight: 48, backgroundColor: 'white', borderRadius: 16, borderWidth: 1, borderColor: color.line, padding: 12 },
});
