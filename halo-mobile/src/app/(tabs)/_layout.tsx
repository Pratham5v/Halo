import { Tabs } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { CircleMessage, SOSAlert } from '../../api';
import {
  getCachedPreviews,
  readCachedPreviews,
  setCachedPreviews,
  subscribeMessagePreviews,
} from '../../chat-cache';
import { BreathingDot } from '../../components/Motion';
import { Icon, type IconName, color } from '../../components/ui';
import { hapticTap } from '../../haptics';
import {
  hasActiveSOSAlert,
  hasAnyUnread,
  hasUnreadActivity,
  readSeenActivityAt,
  readSeenThreads,
  subscribeActivitySeen,
  subscribeInboxSeen,
  type SeenThreadsMap,
} from '../../inbox-unread';
import { FONT_SCALE, s, sf } from '../../layout';
import { useSeasonalTheme } from '../../seasonal-theme';
import { useSession } from '../../session';
import { useTravelMode } from '../../travel-mode';
import { useWorkMode } from '../../work-mode';

const tabs = [
  { name: 'index', title: 'Daybook', icon: 'book-outline' },
  { name: 'circles', title: 'Circles', icon: 'people-outline' },
  { name: 'inbox', title: 'Inbox', icon: 'mail-outline' },
  { name: 'account', title: 'You', icon: 'person-circle-outline' },
] as const satisfies { name: string; title: string; icon: IconName }[];

export default function TabLayout() {
  const { api, data, employee } = useSession();
  const { mode } = useWorkMode();
  const { travelActive, palette } = useTravelMode();
  const seasonal = useSeasonalTheme();
  const userId = data?.me.id;
  const [previewState, setPreviewState] = useState<{ userId: number; items: CircleMessage[] } | null>(null);
  const [alerts, setAlerts] = useState<SOSAlert[]>([]);
  const [seen, setSeen] = useState<SeenThreadsMap>({});
  const [seenActivityAt, setSeenActivityAt] = useState(0);
  const useTravelPalette = travelActive && mode === 'personal' && !employee;
  const accent = useTravelPalette ? palette.accent : seasonal.isChristmas ? seasonal.accent : color.violet;
  const mist = useTravelPalette ? palette.mist : seasonal.isChristmas ? seasonal.accentSoft : color.lilac;
  const unreadTint = hasActiveSOSAlert(alerts) ? color.red : accent;
  const barBg = seasonal.isChristmas && !useTravelPalette ? seasonal.paper : color.paper;
  const { bottom } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();

  useEffect(() => {
    let active = true;
    if (!api || userId === undefined || mode !== 'personal') return;
    if (!getCachedPreviews(userId)) {
      void readCachedPreviews(userId).then(stored => {
        if (active && stored) {
          setPreviewState(prev => (prev?.userId === userId ? prev : { userId, items: stored }));
        }
      });
    }
    const poll = () => {
      void Promise.all([
        api.messagePreviews().catch(() => null),
        api.sosAlerts().catch(() => null),
        readSeenThreads(userId),
        readSeenActivityAt(userId),
      ])
        .then(([msgs, sosAlerts, map, activityTs]) => {
          if (!active) return;
          if (msgs !== null) {
            setCachedPreviews(userId, msgs);
            setPreviewState({ userId, items: msgs });
          }
          if (sosAlerts !== null) setAlerts(sosAlerts);
          setSeen(map);
          setSeenActivityAt(activityTs);
        })
        .catch(() => undefined);
    };
    poll();
    const unsubPreviews = subscribeMessagePreviews((uid, next) => {
      if (active && uid === userId) setPreviewState({ userId, items: next });
    });
    const unsub = subscribeInboxSeen((uid, map) => {
      if (active && uid === userId) setSeen(map);
    });
    const unsubActivity = subscribeActivitySeen((uid, ts) => {
      if (active && uid === userId) setSeenActivityAt(ts);
    });
    const timer = setInterval(poll, 20_000);
    return () => {
      active = false;
      unsubPreviews();
      unsub();
      unsubActivity();
      clearInterval(timer);
    };
  }, [api, mode, userId]);

  const previews = userId === undefined
    ? []
    : (previewState?.userId === userId ? previewState.items : (getCachedPreviews(userId) ?? []));
  const inboxHasUnread = mode === 'personal' && (hasAnyUnread(previews, seen) || hasUnreadActivity(alerts, data?.inbox ?? [], seenActivityAt));
  const visibleTabs = tabs.map(tab => {
    if (mode !== 'work') return tab;
    if (employee && tab.name === 'index') return { ...tab, title:'Commute', icon:'route-outline' as const };
    if (employee && tab.name === 'circles') return { ...tab, title:'My shift', icon:'briefcase-outline' as const };
    if (tab.name === 'index') return { ...tab, title: 'Journeys', icon: 'route-outline' as const };
    if (tab.name === 'circles') return { ...tab, title: 'Teams' };
    return tab;
  });
  return (
    <Tabs
      backBehavior="firstRoute"
      tabBar={({ state, navigation }) => (
        <AnimatedTabBar
          state={state}
          navigation={navigation}
          tabs={visibleTabs}
          accent={accent}
          mist={mist}
          unreadTint={unreadTint}
          barBg={barBg}
          inboxHasUnread={inboxHasUnread}
          bottom={bottom}
          fontScale={fontScale}
        />
      )}
      screenOptions={{ headerShown: false }}
    >
      {visibleTabs.map(tab => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarAccessibilityLabel: tab.title,
          }}
        />
      ))}
    </Tabs>
  );
}

function AnimatedTabBar({
  state,
  navigation,
  tabs: visibleTabs,
  accent,
  mist,
  unreadTint,
  barBg,
  inboxHasUnread,
  bottom,
  fontScale,
}: {
  state: { index: number; routes: { key: string; name: string }[] };
  navigation: { emit: (e: { type: 'tabPress'; target?: string; canPreventDefault: true }) => { defaultPrevented: boolean }; navigate: (name: string) => void };
  tabs: readonly { name: string; title: string; icon: IconName }[];
  accent: string;
  mist: string;
  unreadTint: string;
  barBg: string;
  inboxHasUnread: boolean;
  bottom: number;
  fontScale: number;
}) {
  const [barWidth, setBarWidth] = useState(0);
  const slotWidth = barWidth > 0 ? barWidth / visibleTabs.length : 0;
  const pillX = useSharedValue(0);

  useEffect(() => {
    if (slotWidth <= 0) return;
    pillX.set(
      withSpring(state.index * slotWidth + (slotWidth - s(48)) / 2, {
        damping: 28,
        stiffness: 220,
        mass: 0.9,
        reduceMotion: ReduceMotion.System,
      }),
    );
  }, [pillX, slotWidth, state.index]);

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.get() }],
  }));

  return (
    <View
      onLayout={e => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - barWidth) > 0.5) setBarWidth(w);
      }}
      style={[
        styles.bar,
        styles.customBar,
        {
          backgroundColor: barBg,
          height: s(68) + bottom + Math.max(0, Math.min(fontScale, FONT_SCALE.chrome) - 1) * 14,
          paddingBottom: Math.max(6, bottom),
        },
      ]}
    >
      {slotWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.slidingPill, { backgroundColor: mist }, pillStyle]}
        />
      ) : null}
      {visibleTabs.map((tab, idx) => {
        const route = state.routes[idx];
        const focused = state.index === idx;
        return (
          <Pressable
            key={tab.name}
            accessibilityRole="tab"
            accessibilityLabel={tab.title}
            accessibilityState={{ selected: focused }}
            onPress={() => {
              if (!route) return;
              const event = navigation.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!focused && !event.defaultPrevented) {
                hapticTap();
                navigation.navigate(route.name);
              }
            }}
            style={styles.tabItem}
          >
            <View style={styles.icon}>
              <Icon name={tab.icon} tint={focused ? accent : color.muted} size={21} />
              {tab.name === 'inbox' && inboxHasUnread ? (
                <View style={styles.unreadDot}>
                  <BreathingDot size={7} color={unreadTint} duration={2600} />
                </View>
              ) : null}
            </View>
            <Text
              maxFontSizeMultiplier={FONT_SCALE.chrome}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
              style={[styles.label, { color: focused ? accent : color.muted }]}
            >
              {tab.title}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: color.paper, borderTopColor: color.line, paddingTop: s(4) },
  customBar: { flexDirection: 'row', borderTopWidth: 1, paddingTop: s(8), position: 'relative' },
  slidingPill: { position: 'absolute', top: 8, left: 0, width: s(48), height: s(30), borderRadius: s(15) },
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'flex-start', gap: s(3) },
  iconSlot: { width: s(44), height: s(29), marginBottom: s(3) },
  icon: { width: s(44), height: s(29), borderRadius: s(15), alignItems: 'center', justifyContent: 'center', position: 'relative' },
  unreadDot: {
    position: 'absolute',
    top: 3,
    right: 9,
    width: s(7),
    height: s(7),
    borderRadius: s(3.5),
    borderWidth: 1.5,
    borderColor: color.paper,
  },
  selected: { backgroundColor: color.lilac },
  label: { fontFamily: 'DMSans_700Bold', fontSize: sf(12), lineHeight: sf(17), textAlign: 'center' },
});
