import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Platform, StyleSheet, useWindowDimensions, View, type PanResponderGestureState } from 'react-native';

import { FONT_SCALE, s, sf } from '../layout';
import { useSession } from '../session';
import { ActiveSosButton } from './ActiveSosButton';
import { color } from './ui';

type Placement = { edge: 'left' | 'right'; vertical: number };
const preferenceKey = 'halo.journey.sos-placement';
const defaultPlacement: Placement = { edge: 'right', vertical: 1 };
const dragThreshold = 7;
const sideInset = 14;
const topInset = 70;
const webGestureStyle = Platform.OS === 'web' ? { touchAction: 'none' } : {};

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

async function readPlacement(): Promise<Placement> {
  const saved = Platform.OS === 'web' ? globalThis.localStorage?.getItem(preferenceKey)
    : await SecureStore.getItemAsync(preferenceKey);
  const value: unknown = saved && JSON.parse(saved);
  if (value && typeof value === 'object' && 'edge' in value && 'vertical' in value &&
    (value.edge === 'left' || value.edge === 'right') && typeof value.vertical === 'number' && Number.isFinite(value.vertical)) {
    return { edge: value.edge, vertical: clamp(value.vertical, 0, 1) };
  }
  return defaultPlacement;
}

async function savePlacement(placement: Placement) {
  const json = JSON.stringify(placement);
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(preferenceKey, json);
  else await SecureStore.setItemAsync(preferenceKey, json);
}

export function FloatingSOS({ mapHeight, bottomClearance, onPress, onEdgeChange, onHoldChange }: {
  onEdgeChange?: (edge: Placement['edge']) => void;
  mapHeight: number; bottomClearance: number; onPress: () => void; onHoldChange: (held: boolean) => void;
}) {
  const { displaySosActive, displaySosStartedAt } = useSession();
  const { fontScale } = useWindowDimensions();
  const cappedScale = Math.min(fontScale || 1, FONT_SCALE.chrome);
  const basePillWidth = Math.max(80, 46 + Math.ceil(32 * cappedScale));
  const pillWidth = displaySosActive ? Math.max(126, basePillWidth + 46) : basePillWidth;
  const pillHeight = Math.max(44, 24 + Math.ceil(18 * cappedScale));
  const [width, setWidth] = useState(0);
  const [placement, setPlacement] = useState(defaultPlacement);
  const [position] = useState(() => new Animated.ValueXY());
  const [holding, setHolding] = useState(false);
  const movedByUser = useRef(false);
  const gesture = useRef({ x: 0, y: 0, moved: false });
  const right = Math.max(sideInset, width - sideInset - pillWidth);
  const bottom = Math.max(topInset, mapHeight - bottomClearance - pillHeight);
  const x = placement.edge === 'left' ? sideInset : right;
  const y = topInset + placement.vertical * (bottom - topInset);
  const hasLayout = width > 0;
  useEffect(() => { onEdgeChange?.(placement.edge); }, [placement.edge, onEdgeChange]);

  useEffect(() => {
    let current = true;
    void readPlacement().then(saved => {
      if (current && !movedByUser.current) setPlacement(saved);
    }).catch(() => {});
    return () => { current = false; };
  }, []);

  useEffect(() => {
    if (!holding) {
      const animation = Animated.spring(position, {
        toValue: { x, y }, speed: 24, bounciness: 0, useNativeDriver: Platform.OS !== 'web',
      });
      animation.start();
      return () => animation.stop();
    }
  }, [holding, position, x, y]);

  const begin = useCallback(() => {
    position.stopAnimation();
    gesture.current = { x, y, moved: false };
    setHolding(true);
    onHoldChange(true);
  }, [position, x, y, onHoldChange]);

  const move = useCallback(({ dx, dy }: PanResponderGestureState) => {
    const start = gesture.current;
    start.moved ||= Math.hypot(dx, dy) >= dragThreshold;
    if (start.moved) {
      position.setValue({ x: clamp(start.x + dx, sideInset, right), y: clamp(start.y + dy, topInset, bottom) });
    }
  }, [position, right, bottom]);

  const end = useCallback(() => {
    setHolding(false);
    onHoldChange(false);
  }, [onHoldChange]);

  const drop = useCallback(({ dx, dy }: PanResponderGestureState) => {
    end();
    const start = gesture.current;
    if (!start.moved && Math.hypot(dx, dy) < dragThreshold) {
      onPress();
      return;
    }
    const droppedX = clamp(start.x + dx, sideInset, right);
    const droppedY = clamp(start.y + dy, topInset, bottom);
    const next: Placement = {
      edge: droppedX - sideInset < right - droppedX ? 'left' : 'right',
      vertical: bottom === topInset ? 1 : (droppedY - topInset) / (bottom - topInset),
    };
    movedByUser.current = true;
    setPlacement(next);
    void savePlacement(next).catch(() => {});
  }, [end, onPress, right, bottom]);

  // PanResponder registers these callbacks. The gesture ref is read after a touch begins.
  // eslint-disable-next-line react-hooks/refs
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponderCapture: () => hasLayout,
    onPanResponderGrant: begin,
    onPanResponderMove: (_, state) => move(state),
    onPanResponderRelease: (_, state) => drop(state),
    onPanResponderTerminate: end,
    onPanResponderTerminationRequest: () => false,
  }), [hasLayout, begin, move, drop, end]);

  return <View pointerEvents="box-none" style={[styles.bounds, { bottom: bottomClearance }]} onLayout={event => {
    const nextWidth = event.nativeEvent.layout.width;
    if (nextWidth > 0 && nextWidth !== width) {
      position.setValue({ x: placement.edge === 'left' ? sideInset : Math.max(sideInset, nextWidth - sideInset - pillWidth), y });
      setWidth(nextWidth);
    }
  }}>
    {hasLayout ? <Animated.View {...pan.panHandlers} style={[
      styles.floating, { width: pillWidth, height: pillHeight, transform: position.getTranslateTransform() },
    ]}>
      <ActiveSosButton
        active={displaySosActive}
        startedAt={displaySosStartedAt}
        held={holding}
        onPress={onPress}
      />
    </Animated.View> : null}
  </View>;
}

const styles = StyleSheet.create({
  bounds: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
  floating: { position: 'absolute', top: 0, left: 0, ...webGestureStyle },
  pill: { flex: 1, borderRadius: s(26), backgroundColor: '#AE301D', borderWidth: 1, borderColor: '#872717',
    elevation: 4, shadowColor: '#492016', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.2, shadowRadius: 4,
    alignItems: 'center', justifyContent: 'center' },
  held: { backgroundColor: '#842817' },
  label: { color: color.white, fontSize: sf(14), lineHeight: sf(19) },
});
