import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { hapticTick } from '../haptics';
import { color } from './ui';

import { s, sf } from '../layout';
const ITEM_HEIGHT = 38;
const VISIBLE_ROWS = 5;
const WHEEL_HEIGHT = ITEM_HEIGHT * VISIBLE_ROWS;
const PAD_COUNT = Math.floor(VISIBLE_ROWS / 2);

const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
const PERIODS = ['AM', 'PM'];

function WheelItem({
  label,
  index,
  scrollY,
  selected,
}: {
  label: string;
  index: number;
  scrollY: Animated.Value;
  selected: boolean;
}) {
  const center = index * ITEM_HEIGHT;
  const inputRange = [
    center - ITEM_HEIGHT * 2.5,
    center - ITEM_HEIGHT * 2,
    center - ITEM_HEIGHT,
    center,
    center + ITEM_HEIGHT,
    center + ITEM_HEIGHT * 2,
    center + ITEM_HEIGHT * 2.5,
  ];

  const opacity = scrollY.interpolate({
    inputRange,
    outputRange: [0.1, 0.24, 0.56, 1, 0.56, 0.24, 0.1],
    extrapolate: 'clamp',
  });

  const scale = scrollY.interpolate({
    inputRange,
    outputRange: [0.7, 0.78, 0.9, 1.06, 0.9, 0.78, 0.7],
    extrapolate: 'clamp',
  });

  const rotateX = scrollY.interpolate({
    inputRange,
    outputRange: ['58deg', '44deg', '22deg', '0deg', '-22deg', '-44deg', '-58deg'],
    extrapolate: 'clamp',
  });

  return (
    <Animated.View
      style={[
        styles.item,
        {
          opacity,
          transform: [{ perspective: 420 }, { rotateX }, { scale }],
        },
      ]}
    >
      <Text maxFontSizeMultiplier={1.2} style={[styles.itemText, selected && styles.itemTextSelected]}>{label}</Text>
    </Animated.View>
  );
}

function WheelColumn({
  values,
  selectedIndex,
  onSelectIndex,
  width,
}: {
  values: string[];
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
  width: number;
}) {
  const scrollRef = useRef<ScrollView>(null);
  const [scrollY] = useState(() => new Animated.Value(selectedIndex * ITEM_HEIGHT));
  const mounted = useRef(false);
  const lastCommittedIndex = useRef(selectedIndex);

  useEffect(() => {
    const offset = selectedIndex * ITEM_HEIGHT;
    if (!mounted.current) {
      mounted.current = true;
      lastCommittedIndex.current = selectedIndex;
      requestAnimationFrame(() => {
        scrollRef.current?.scrollTo({ y: offset, animated: false });
        scrollY.setValue(offset);
      });
      return;
    }
    if (lastCommittedIndex.current !== selectedIndex) {
      lastCommittedIndex.current = selectedIndex;
      scrollRef.current?.scrollTo({ y: offset, animated: true });
    }
  }, [scrollY, selectedIndex]);

  const commitOffset = (y: number) => {
    const clamped = Math.max(0, Math.min(values.length - 1, Math.round(y / ITEM_HEIGHT)));
    if (clamped !== selectedIndex) {
      lastCommittedIndex.current = clamped;
      hapticTick();
      onSelectIndex(clamped);
    }
  };

  return (
    <View style={[styles.column, { width }]}>
      <Animated.ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_HEIGHT}
        decelerationRate="fast"
        nestedScrollEnabled
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingVertical: ITEM_HEIGHT * PAD_COUNT }}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: true },
        )}
        onMomentumScrollEnd={e => commitOffset(e.nativeEvent.contentOffset.y)}
        onScrollEndDrag={e => {
          const vy = Math.abs(e.nativeEvent.velocity?.y ?? 0);
          if (vy < 0.05) commitOffset(e.nativeEvent.contentOffset.y);
        }}
      >
        {values.map((val, idx) => (
          <WheelItem
            key={val}
            label={val}
            index={idx}
            scrollY={scrollY}
            selected={idx === selectedIndex}
          />
        ))}
      </Animated.ScrollView>
    </View>
  );
}

export function TimeWheelPicker({
  timestamp,
  onChange,
}: {
  timestamp: number;
  onChange: (nextTimestamp: number) => void;
}) {
  const date = new Date(timestamp);
  const rawHour = date.getHours();
  const isPm = rawHour >= 12;
  const hour12 = rawHour % 12 === 0 ? 12 : rawHour % 12;
  const minute = date.getMinutes();

  const applyTime = (nextHour12: number, nextMinute: number, nextIsPm: boolean) => {
    const nextDate = new Date(timestamp);
    let h24 = nextHour12 % 12;
    if (nextIsPm) h24 += 12;
    nextDate.setHours(h24, nextMinute, 0, 0);
    // Keep chosen arrival time in the future (bump to tomorrow if already passed today)
    const now = Date.now();
    if (nextDate.getTime() < now + 60_000) {
      nextDate.setDate(nextDate.getDate() + 1);
    } else if (nextDate.getTime() - now > 86_400_000) {
      nextDate.setDate(nextDate.getDate() - 1);
    }
    onChange(nextDate.getTime());
  };

  return (
    <View style={styles.container}>
      {/* Soft center selection band */}
      <View pointerEvents="none" style={styles.selectionBand} />
      <View style={styles.columnsRow}>
        <WheelColumn
          values={HOURS}
          selectedIndex={hour12 - 1}
          width={64}
          onSelectIndex={idx => applyTime(idx + 1, minute, isPm)}
        />
        <WheelColumn
          values={MINUTES}
          selectedIndex={minute}
          width={64}
          onSelectIndex={idx => applyTime(hour12, idx, isPm)}
        />
        <WheelColumn
          values={PERIODS}
          selectedIndex={isPm ? 1 : 0}
          width={64}
          onSelectIndex={idx => applyTime(hour12, minute, idx === 1)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: WHEEL_HEIGHT,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    backgroundColor: 'transparent',
    borderRadius: s(14),
  },
  selectionBand: {
    position: 'absolute',
    left: 10,
    right: 10,
    top: ITEM_HEIGHT * PAD_COUNT,
    height: ITEM_HEIGHT,
    borderRadius: s(11),
    backgroundColor: '#F1ECF6',
  },
  columnsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
  },
  column: {
    height: WHEEL_HEIGHT,
  },
  item: {
    height: ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemText: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(19),
    color: color.muted,
    fontVariant: ['tabular-nums'],
  },
  itemTextSelected: {
    fontFamily: 'DMSans_700Bold',
    color: color.ink,
  },
});
