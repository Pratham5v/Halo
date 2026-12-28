import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import type { CircleMessage, MessageReaction, MessageReceipt } from '../api';
import { hapticLight, hapticTick } from '../haptics';
import { color, Icon, Strong } from './ui';

import { s, sf } from '../layout';
export const QUICK_EMOJI_REACTIONS: readonly MessageReaction[] = [
  '❤️',
  '👍',
  '😂',
  '😮',
  '🙏',
  '😢',
];

const LEGACY_REACTION_LABELS: Record<string, string> = {
  heart: '❤️',
  safe_travels: 'Safe travels',
  call_soon: 'Call soon',
};

const SWIPE_THRESHOLD = 52;
const MAX_SWIPE = 74;

export function formatReactionLabel(raw: string): string {
  return LEGACY_REACTION_LABELS[raw] ?? raw;
}

export function MessageTicks({
  receipt,
  mine,
}: {
  receipt?: MessageReceipt | null;
  mine: boolean;
}) {
  if (!mine) return null;
  const state = receipt ?? 'sent';
  if (state === 'sending') {
    return (
      <Svg width={13} height={13} viewBox="0 0 16 16" accessibilityLabel="Sending">
        <Circle cx={8} cy={8} r={5.5} stroke="#7A6894" strokeWidth={1.3} fill="none" />
        <Path d="M8 5v3l2 1.2" stroke="#7A6894" strokeWidth={1.3} strokeLinecap="round" fill="none" />
      </Svg>
    );
  }
  if (state === 'failed') {
    return (
      <Svg width={13} height={13} viewBox="0 0 16 16" accessibilityLabel="Failed to send">
        <Circle cx={8} cy={8} r={6} stroke={color.red} strokeWidth={1.4} fill="none" />
        <Path d="M8 4.8v4M8 11.2h.01" stroke={color.red} strokeWidth={1.5} strokeLinecap="round" />
      </Svg>
    );
  }
  const stroke = state === 'read' ? '#1D9BF0' : '#73618C';
  if (state === 'sent') {
    return (
      <Svg width={14} height={12} viewBox="0 0 16 12" accessibilityLabel="Sent">
        <Path
          d="M3.2 6.5 6.3 9.6 12.8 2.8"
          stroke={stroke}
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </Svg>
    );
  }
  return (
    <Svg
      width={17}
      height={12}
      viewBox="0 0 20 12"
      accessibilityLabel={state === 'read' ? 'Read' : 'Delivered'}
    >
      <Path
        d="M1.8 6.5 4.9 9.6 11.4 2.8"
        stroke={stroke}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Path
        d="M7.2 6.5 10.3 9.6 16.8 2.8"
        stroke={stroke}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

export function SwipeableMessageRow({
  message,
  myUserId,
  disabled = false,
  onReply,
  onLongPress,
  onToggleReaction,
  highlighted = false,
  children,
}: {
  message: CircleMessage;
  myUserId: number | undefined;
  disabled?: boolean;
  onReply: (message: CircleMessage) => void;
  onLongPress: (message: CircleMessage, pageY: number) => void;
  onToggleReaction: (message: CircleMessage, reaction: MessageReaction) => void;
  highlighted?: boolean;
  children: ReactNode;
}) {
  const [translateX] = useState(() => new Animated.Value(0));
  const crossed = useRef(false);
  const messageRef = useRef(message);
  const onReplyRef = useRef(onReply);
  const disabledRef = useRef(disabled);
  useEffect(() => {
    messageRef.current = message;
    onReplyRef.current = onReply;
    disabledRef.current = disabled;
  });

  const [panHandlers, setPanHandlers] = useState<ReturnType<typeof PanResponder.create>['panHandlers']>({});
  useEffect(() => {
    const responder = PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        !disabledRef.current &&
        gesture.dx > 10 &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
      onPanResponderGrant: () => {
        crossed.current = false;
      },
      onPanResponderMove: (_, gesture) => {
        const clamped = Math.max(0, Math.min(MAX_SWIPE, gesture.dx * 0.85));
        translateX.setValue(clamped);
        if (clamped >= SWIPE_THRESHOLD && !crossed.current) {
          crossed.current = true;
          hapticTick();
        } else if (clamped < SWIPE_THRESHOLD - 6 && crossed.current) {
          crossed.current = false;
        }
      },
      onPanResponderRelease: () => {
        const shouldReply = crossed.current;
        crossed.current = false;
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
          damping: 20,
          stiffness: 260,
        }).start();
        if (shouldReply) {
          onReplyRef.current(messageRef.current);
        }
      },
      onPanResponderTerminate: () => {
        crossed.current = false;
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
          damping: 20,
          stiffness: 260,
        }).start();
      },
    });
    setPanHandlers(responder.panHandlers);
  }, [translateX]);

  const iconOpacity = translateX.interpolate({
    inputRange: [0, 18, SWIPE_THRESHOLD],
    outputRange: [0, 0.45, 1],
    extrapolate: 'clamp',
  });
  const iconScale = translateX.interpolate({
    inputRange: [0, SWIPE_THRESHOLD, MAX_SWIPE],
    outputRange: [0.6, 1.05, 1.15],
    extrapolate: 'clamp',
  });

  // Group non-empty reactions for display (skip legacy postcard labels on postcards which render inline).
  const grouped = useMemo(() => {
    const reactions = message.reactions ?? {};
    const map = new Map<string, { raw: string; display: string; count: number; mine: boolean }>();
    for (const [uid, raw] of Object.entries(reactions)) {
      if (!raw) continue;
      if (message.postcard && raw in LEGACY_REACTION_LABELS) continue;
      const display = formatReactionLabel(raw);
      const prev = map.get(display);
      const isMine = myUserId !== undefined && uid === String(myUserId);
      if (prev) {
        prev.count += 1;
        if (isMine) prev.mine = true;
      } else {
        map.set(display, { raw, display, count: 1, mine: isMine });
      }
    }
    return Array.from(map.values());
  }, [message.reactions, message.postcard, myUserId]);

  return (
    <View style={[styles.outer, highlighted && styles.highlighted]} {...panHandlers}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.replyIndicator,
          { opacity: iconOpacity, transform: [{ scale: iconScale }] },
        ]}
      >
        <Icon name="reply-outline" size={16} tint={color.violet} />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX }] }}>
        <Pressable
          delayLongPress={240}
          onLongPress={event => {
            if (disabled || message.id < 0) return;
            hapticLight();
            onLongPress(message, event.nativeEvent.pageY);
          }}
        >
          {children}
        </Pressable>
        {grouped.length > 0 ? (
          <View style={[styles.reactionStrip, message.mine ? styles.stripMine : styles.stripOther]}>
            {grouped.map(item => (
              <Pressable
                key={item.display}
                accessibilityRole="button"
                accessibilityLabel={`Reaction ${item.display}, ${item.count}`}
                onPress={() => onToggleReaction(message, item.raw as MessageReaction)}
                style={({ pressed }) => [
                  styles.reactionChip,
                  item.mine && styles.reactionChipMine,
                  pressed && { opacity: 0.72 },
                ]}
              >
                <Text maxFontSizeMultiplier={1.2} style={styles.reactionEmoji}>{item.display}</Text>
                {item.count > 1 ? (
                  <Strong style={{ ...styles.reactionCount, color: item.mine ? color.violet : color.muted }}>
                    {item.count}
                  </Strong>
                ) : null}
              </Pressable>
            ))}
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

export function QuotedReply({
  senderName,
  body,
  mediaKind,
  mine,
  onPress,
}: {
  senderName: string;
  body: string;
  mediaKind?: string | null;
  mine: boolean;
  onPress?: () => void;
}) {
  const preview =
    mediaKind === 'photo' && (!body || body === 'Photo')
      ? 'Photo'
      : mediaKind === 'voice' && (!body || body === 'Voice message')
        ? 'Voice message'
        : body;
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.quoteBox,
        mine ? styles.quoteMine : styles.quoteOther,
        pressed && { opacity: 0.75 },
      ]}
    >
      <Strong style={styles.quoteSender}>{senderName}</Strong>
      <Text maxFontSizeMultiplier={1.2} numberOfLines={2} style={styles.quoteBody}>{preview}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  outer: {
    position: 'relative',
    borderRadius: s(16),
  },
  highlighted: {
    backgroundColor: 'rgba(71, 32, 234, 0.1)',
    paddingVertical: 2,
    marginVertical: -2,
  },
  replyIndicator: {
    position: 'absolute',
    left: 2,
    top: '50%',
    marginTop: s(-15),
    width: s(30),
    height: s(30),
    borderRadius: s(15),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DFD2F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactionStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(4),
    marginTop: s(-6),
    marginBottom: 2,
    paddingHorizontal: s(6),
  },
  stripMine: {
    justifyContent: 'flex-end',
  },
  stripOther: {
    justifyContent: 'flex-start',
  },
  reactionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(3),
    paddingHorizontal: s(7),
    paddingVertical: s(2.5),
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5DAEB',
    boxShadow: '0 2px 6px rgba(48, 19, 51, 0.08)',
  },
  reactionChipMine: {
    backgroundColor: '#EEE6FA',
    borderColor: '#CBB8EE',
  },
  reactionEmoji: {
    fontSize: sf(13.5),
    lineHeight: sf(17),
  },
  reactionCount: {
    fontSize: sf(11),
    lineHeight: sf(14),
  },
  quoteBox: {
    borderLeftWidth: 3,
    borderLeftColor: color.violet,
    borderRadius: s(8),
    paddingHorizontal: s(8),
    paddingVertical: s(5),
    marginBottom: s(4),
    gap: 1,
  },
  quoteMine: {
    backgroundColor: 'rgba(255, 255, 255, 0.55)',
  },
  quoteOther: {
    backgroundColor: '#F3EEF9',
  },
  quoteSender: {
    fontSize: sf(11.5),
    lineHeight: sf(14),
    color: color.violet,
  },
  quoteBody: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12.5),
    lineHeight: sf(16),
    color: color.muted,
  },
});
