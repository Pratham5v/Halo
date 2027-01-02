import { router, usePathname } from 'expo-router';
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput,
  type StyleProp, type TextInputProps, type TextStyle, View, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import Svg, { Path, SvgXml } from 'react-native-svg';

import { portraits } from '../avatars';
import { FestiveButtonTrim, FestiveGarland } from './ChristmasDecor';
import { useSeasonalTheme } from '../seasonal-theme';
import { useSession } from '../session';
import { ActiveSosButton } from './ActiveSosButton';
import { hapticTap, hapticWarn } from '../haptics';
import { FONT_SCALE, s, sf, useResponsiveLayout } from '../layout';

export const color = {
  paper: '#FFF9F7', ink: '#301333', muted: '#705D73', line: '#E7DCE8',
  violet: '#4720EA', lilac: '#EEE6FA', lilacText: '#532C73',
  red: '#972B33', rose: '#F9E7E8', white: '#FFFFFF',
};

const paths = {
  'radio-wave': 'M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4 M8 8q-3 4 0 8 M16 8q3 4 0 8 M5 5q-6 7 0 14 M19 5q6 7 0 14',
  'calendar': 'M4 20V5h16v15H4 M8 3v4m8-4v4M4 10h16',
  'arrow-forward': 'M4 12h15m-6-6 6 6-6 6',
  'route-outline': 'M7 18h10a3 3 0 0 0 0-6H7a3 3 0 0 1 0-6h10M7 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM21 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  metro: 'M6 5a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V5Zm0 6h12M9.5 14h.01M14.5 14h.01M8 21l2-4m6 4-2-4',
  'chevron-back': 'm15 5-7 7 7 7',
  'chevron-forward': 'm9 5 7 7-7 7',
  'chevron-down': 'm5 9 7 7 7-7',
  'chevron-up': 'm5 15 7-7 7 7',
  'document-text-outline': 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Zm0 0v5h5M9 13h6M9 17h4',
  'home-outline': 'm3 10 9-7 9 7m-16-1v11h14V9m-9 11v-6h4v6',
  'locate-outline': 'M12 2v4m0 12v4M2 12h4m12 0h4m-2-0a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM12 10v4m-2-2h4',
  'directions-outline': 'm3 11 18-8-8 18-2.5-7.5L3 11Z',
  'pin-outline': 'M8 3h8l-1 6 3 4H6l3-4-1-6Zm4 10v8',
  'pencil-outline': 'm4 16-1 5 5-1L20 8l-4-4L4 16Zm10-10 4 4',
  'battery-outline': 'M3 6h16v12H3zM22 10v4M6 9h9v6H6z',
  'warning-outline': 'M12 3 2.5 20h19zM12 9v4m0 3h.01',
  checkmark: 'm5 12 4 4L19 6',
  'checkmark-circle': 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l3 3 5-6',
  'checkmark-circle-outline': 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l3 3 5-6',
  'close-circle-outline': 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM9 9l6 6m0-6-6 6',
  'person-circle-outline': 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 18a4 4 0 0 1 8 0m-.9-8a3.1 3.1 0 1 1-6.2 0 3.1 3.1 0 0 1 6.2 0Z',
  'people-outline': 'M3 20v-2a4 4 0 0 1 4-4h3a4 4 0 0 1 4 4v2m2-6a4 4 0 0 1 4 4v2M11.5 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm4-3a3 3 0 1 1 0 6',
  'message-outline': 'M20 4H4a1 1 0 0 0-1 1v15l5-4h12a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1Z',
  'attach-outline': 'M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.48l8.49-8.49a4 4 0 1 1 5.66 5.66l-8.49 8.48a2 2 0 0 1-2.83-2.83l7.79-7.78',
  'camera-outline': 'M4 7h4l2-3h4l2 3h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm8 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  'image-outline': 'M3 5h18v14H3z M4 16l5-5 4 4 3-3 5 5 M16 8h.01',
  'microphone-outline': 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0V5Zm-3 5v1a6 6 0 0 0 12 0v-1m-6 7v4m-3 0h6',
  'briefcase-outline': 'M3 7h18v13H3zM8 7V4h8v3M7 7v13m10-13v13',
  'person-add-outline': 'M3 20v-2a4 4 0 0 1 4-4h3a4 4 0 0 1 4 4v2M11.5 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM18 8v6m-3-3h6',
  'book-outline': 'M12 6c-3-2-6-3-9-2v15c3-1 6 0 9 2 3-2 6-3 9-2V4c-3-1-6 0-9 2Zm0 0v15',
  'mail-outline': 'M3 6h18v12H3zM3 7l9 6 9-6',
  'mail-open-outline': 'm3 10 9-6 9 6v10H3zM3 10l9 6 9-6',
  'call-outline': 'M8 4H4v3a13 13 0 0 0 13 13h3v-4l-5-2-2 2a10 10 0 0 1-5-5l2-2z',
  'time-outline': 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  'radio-button-off': 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  'radio-button-on': 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-5 0a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  'lock-closed-outline': 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  'copy-outline': 'M9 9h10v11H9zM5 15H4V4h11v1',
  'open-outline': 'M14 4h6v6M20 4l-9 9M10 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4',
  'bookmark-outline': 'M6 4h12a1 1 0 0 1 1 1v16l-7-4-7 4V5a1 1 0 0 1 1-1Z',
  'trash-outline': 'M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M10 11v6M14 11v6',
  'reply-outline': 'M9 17 4 12l5-5M4 12h11a5 5 0 0 1 5 5v2',
  'search-outline': 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.35-4.35',
  'refresh-outline': 'M21 12a9 9 0 1 1-2.64-6.36L21 8M21 3v5h-5',
  'volume-high-outline': 'M11 5 6 9H3v6h3l5 4V5Zm4.5 3.5a5 5 0 0 1 0 7m2.8-9.8a9 9 0 0 1 0 12.6',
  'qr-code-outline': 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z',
  'download-outline': 'M12 4v11m0 0-4-4m4 4 4-4M5 19h14',
  'more-outline': 'M5 12h.01M12 12h.01M19 12h.01',
  add: 'M12 5v14M5 12h14',
};
export type IconName = keyof typeof paths;
export function Icon({ name, size = 20, tint = color.ink }: { name: IconName; size?: number; tint?: string }) {
  const scaled = s(size);
  return (
    <Svg width={scaled} height={scaled} viewBox="0 0 24 24" aria-hidden>
      <Path d={paths[name]} stroke={tint} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function Copy({
  children, style, numberOfLines, ellipsizeMode,
}: {
  children: ReactNode; style?: TextStyle; numberOfLines?: number; ellipsizeMode?: 'head' | 'middle' | 'tail' | 'clip';
}) {
  return <Text maxFontSizeMultiplier={FONT_SCALE.body} numberOfLines={numberOfLines} ellipsizeMode={ellipsizeMode} style={[styleSheet.copy, style]}>{children}</Text>;
}

export function Quiet({
  children, style, selectable, numberOfLines, ellipsizeMode,
}: {
  children: ReactNode; style?: TextStyle; selectable?: boolean; numberOfLines?: number; ellipsizeMode?: 'head' | 'middle' | 'tail' | 'clip';
}) {
  return <Text maxFontSizeMultiplier={FONT_SCALE.body} selectable={selectable} numberOfLines={numberOfLines} ellipsizeMode={ellipsizeMode} style={[styleSheet.quiet, style]}>{children}</Text>;
}

export function Strong({
  children, style, numberOfLines, ellipsizeMode, adjustsFontSizeToFit, minimumFontScale,
}: {
  children: ReactNode; style?: TextStyle; numberOfLines?: number; ellipsizeMode?: 'head' | 'middle' | 'tail' | 'clip';
  adjustsFontSizeToFit?: boolean; minimumFontScale?: number;
}) {
  return (
    <Text
      maxFontSizeMultiplier={FONT_SCALE.ui}
      numberOfLines={numberOfLines}
      ellipsizeMode={ellipsizeMode}
      adjustsFontSizeToFit={adjustsFontSizeToFit}
      minimumFontScale={minimumFontScale}
      style={[styleSheet.strong, style]}
    >
      {children}
    </Text>
  );
}

export function Title({ children, compact = false, time, tint }: { children: ReactNode; compact?: boolean; time?: string; tint?: string }) {
  const { narrow, tight } = useResponsiveLayout();
  const timeParts = time?.match(/^(.*?)\s*(AM|PM)$/i);
  return <Text accessibilityRole="header" maxFontSizeMultiplier={FONT_SCALE.display} style={[
    styleSheet.title,
    narrow && { fontSize: 39, lineHeight: 45, letterSpacing: -1.6 },
    tight && { fontSize: 35, lineHeight: 41, letterSpacing: -1.4 },
    compact && { fontSize: tight ? 30 : narrow ? 33 : 37, lineHeight: tight ? 36 : narrow ? 39 : 44, letterSpacing: narrow ? -1.3 : -1.8 },
    tint && { color: tint },
  ]}>{children}{timeParts ? <>{timeParts[1]}<Text maxFontSizeMultiplier={FONT_SCALE.display} style={[styleSheet.meridiem, narrow && { fontSize: 16 }]}>{`\u00a0${timeParts[2]}.`}</Text></> : time ? `${time}.` : null}</Text>;
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'link';
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  festiveTrim?: boolean;
  style?: ViewStyle;
};

export function Button({ label, onPress, variant = 'primary', icon, busy, disabled, festiveTrim = false, style }: ButtonProps) {
  const seasonal = useSeasonalTheme();
  const solid = variant === 'primary' || variant === 'danger';
  const tint = solid ? color.white : variant === 'link' ? seasonal.accent : color.ink;
  const pressScale = useSharedValue(1);
  const scaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.get() }],
  }));
  const isDisabled = Boolean(disabled || busy);
  return (
    <Animated.View style={scaleStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: isDisabled, busy: Boolean(busy) }}
        disabled={isDisabled}
        onPressIn={() => {
          if (variant !== 'link') {
            if (variant === 'danger') hapticWarn();
            else if (variant === 'primary') hapticTap();
            pressScale.set(withSpring(0.972, { damping: 18, stiffness: 320, reduceMotion: ReduceMotion.System }));
          }
        }}
        onPressOut={() => {
          if (variant !== 'link') {
            pressScale.set(withSpring(1, { damping: 16, stiffness: 280, reduceMotion: ReduceMotion.System }));
          }
        }}
        onPress={onPress}
        style={({ pressed }) => [
          styleSheet.button,
          variant === 'primary' && { backgroundColor: seasonal.accent },
          festiveTrim && variant === 'primary' && {
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: 'rgba(230, 196, 114, 0.44)',
          },
          variant === 'danger' && { backgroundColor: color.red },
          variant === 'secondary' && { borderWidth: 1, borderColor: seasonal.isChristmas ? seasonal.accentBorder : '#BBA7C4' },
          variant === 'link' && { paddingHorizontal: 4 },
          (pressed || isDisabled) && { opacity: variant === 'link' ? 0.65 : isDisabled ? 0.65 : 0.92 },
          style,
        ]}
      >
        {festiveTrim && variant === 'primary' ? <FestiveButtonTrim /> : null}
        {busy ? <ActivityIndicator color={tint} /> : icon && icon !== 'arrow-forward' ? <Icon name={icon} tint={tint} /> : null}
        <Strong style={{ color: tint, fontSize: sf(16), textAlign: 'center', flexShrink: 1 }} numberOfLines={2}>{label}</Strong>
        {!busy && icon === 'arrow-forward' ? <Icon name={icon} tint={tint} /> : null}
      </Pressable>
    </Animated.View>
  );
}

export function Avatar({ name, size = 38, portrait }: { name?: string; size?: number; portrait?: string }) {
  const seasonal = useSeasonalTheme();
  const { memberAvatars } = useSession();
  const scaled = s(size);
  const synced = !portrait && name ? memberAvatars[name.trim().toLowerCase()] : undefined;
  const resolved = portrait ?? synced;
  const isUri = Boolean(resolved && /^(file|content|https?|data):/i.test(resolved));
  const xml = isUri || resolved === 'initial' ? undefined : portraits[(resolved ?? name ?? '').trim().toLowerCase()];
  return (
    <View accessible={false} style={{ width: scaled, height: scaled, borderRadius: scaled / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: seasonal.accentSoft }}>
      {isUri ? (
        <Image source={{ uri: resolved }} style={{ width: scaled, height: scaled }} />
      ) : xml ? (
        <SvgXml xml={xml} width={scaled} height={scaled} />
      ) : (
        <Strong>{name?.trim()[0]?.toUpperCase() || 'H'}</Strong>
      )}
    </View>
  );
}

export function AvatarStack({ names, size = 38 }: { names: string[]; size?: number }) {
  const scaled = s(size);
  return (
    <View style={{ flexDirection: 'row', paddingLeft: 1, alignItems: 'center' }}>
      {names.slice(0, 3).map((name, index) => (
        <View key={index} style={{ marginLeft: index ? s(-10) : 0, borderWidth: 2, borderColor: color.paper, borderRadius: (scaled + 4) / 2 }}>
          <Avatar name={name} size={size} />
        </View>
      ))}
    </View>
  );
}

export function Page({
  children, onSos, onBack, onRefresh, refreshing = false, profile, onProfilePress, footer, contentStyle, brandAccessory, headerAccessory,
  onViewportHeight, scrollOnlyWhenNeeded = false, showBrand = false, headerTitle, profileIconOnly = false, profileAvatar,
}: {
  children: ReactNode; onSos?: () => void; onBack?: () => void;
  onRefresh?: () => void; refreshing?: boolean; profile?: string; profileIconOnly?: boolean; profileAvatar?: string | null; onProfilePress?: () => void; footer?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  brandAccessory?: ReactNode;
  headerAccessory?: ReactNode;
  onViewportHeight?: (height: number) => void;
  scrollOnlyWhenNeeded?: boolean;
  showBrand?: boolean;
  headerTitle?: string;
}) {
  const seasonal = useSeasonalTheme();
  const { displaySosActive, displaySosStartedAt } = useSession();
  const pathname = usePathname();
  const onSosRoute = pathname === '/sos' || pathname.startsWith('/sos-alert/');
  const showActiveSos = displaySosActive && !onSosRoute;
  const { narrow, compact } = useResponsiveLayout();
  const [viewportHeight, setViewportHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const scrollEnabled = !scrollOnlyWhenNeeded || viewportHeight === 0 || contentHeight > viewportHeight + 1;
  const hasTrailingDot = Boolean(headerTitle && headerTitle.endsWith('.'));
  const headerBase = headerTitle && hasTrailingDot ? headerTitle.slice(0, -1) : headerTitle;
  const compactHeader = !showBrand && !headerTitle && Boolean(onBack);
  const subscreenHeader = Boolean(onBack) && Boolean(headerTitle);
  const showFestiveGarland =
    seasonal.isChristmas &&
    (showBrand || headerTitle === 'Circles.' || headerTitle === 'Inbox.' || headerTitle === 'You.');
  return (
    <SafeAreaView edges={onBack && !footer ? ['top', 'bottom'] : ['top']} style={[styleSheet.page, { backgroundColor: seasonal.paper }]}>
      <View style={[styleSheet.header, compactHeader && styleSheet.headerCompact, subscreenHeader && styleSheet.headerSubscreen, showFestiveGarland && styleSheet.headerFestive, narrow && styleSheet.headerNarrow]}>
        {showFestiveGarland ? <FestiveGarland /> : null}
        <View style={styleSheet.brandGroup}>
          {onBack ? (
            <Pressable onPress={onBack} accessibilityLabel="Go back" accessibilityRole="button" style={styleSheet.back}>
              <Icon name="chevron-back" size={22} />
            </Pressable>
          ) : null}
          {showBrand ? (
            <>
              <Text maxFontSizeMultiplier={FONT_SCALE.chrome} style={[styleSheet.brand, narrow && styleSheet.brandNarrow]}>halo<Text maxFontSizeMultiplier={FONT_SCALE.chrome} style={{ color: seasonal.isChristmas ? seasonal.goldInk : color.violet }}>.</Text></Text>
              {brandAccessory}
            </>
          ) : headerTitle ? (
            <Text accessibilityRole={subscreenHeader ? 'header' : undefined} maxFontSizeMultiplier={subscreenHeader ? FONT_SCALE.ui : FONT_SCALE.display} adjustsFontSizeToFit={subscreenHeader} minimumFontScale={0.85} style={[styleSheet.headerTitle, narrow && styleSheet.headerTitleNarrow, subscreenHeader && styleSheet.headerTitleSubscreen, subscreenHeader && narrow && styleSheet.headerTitleSubscreenNarrow]} numberOfLines={1}>
              {headerBase}
              {hasTrailingDot ? <Text maxFontSizeMultiplier={FONT_SCALE.display} style={{ color: seasonal.isChristmas ? seasonal.goldInk : color.violet }}>.</Text> : null}
            </Text>
          ) : null}
        </View>
        {onSos || showActiveSos ? (
          <ActiveSosButton
            active={showActiveSos}
            startedAt={displaySosStartedAt}
            compact={Boolean(onBack && headerTitle)}
            onPress={onSos ?? (() => router.push('/sos'))}
          />
        ) : (
          <View style={styleSheet.headerRightGroup}>
            {headerAccessory}
            {profile ? (
              onProfilePress ? (
                <Pressable onPress={onProfilePress} accessibilityRole="button" accessibilityLabel={`Open profile for ${profile}`}
                  hitSlop={8} style={({ pressed }) => [styleSheet.profile, profileIconOnly && styleSheet.profileIconOnly, pressed && { opacity: 0.65 }]}>
                  <Avatar name={profile} size={narrow ? 32 : 35} portrait={profileAvatar ?? undefined} />
                  {profileIconOnly ? null : <Strong numberOfLines={1}>{profile}</Strong>}
                </Pressable>
              ) : (
                <View style={[styleSheet.profile, profileIconOnly && styleSheet.profileIconOnly]}><Avatar name={profile} size={narrow ? 32 : 35} portrait={profileAvatar ?? undefined} />{profileIconOnly ? null : <Strong numberOfLines={1}>{profile}</Strong>}</View>
              )
            ) : null}
          </View>
        )}
      </View>
      <ScrollView
        style={styleSheet.scroll}
        contentContainerStyle={[styleSheet.body, narrow && styleSheet.bodyNarrow, compact && styleSheet.bodyCompact, contentStyle]}
        onLayout={scrollOnlyWhenNeeded || onViewportHeight ? event => {
          const height = event.nativeEvent.layout.height;
          if (scrollOnlyWhenNeeded) setViewportHeight(height);
          onViewportHeight?.(height);
        } : undefined}
        onContentSizeChange={scrollOnlyWhenNeeded ? (_, height) => setContentHeight(height) : undefined}
        scrollEnabled={scrollEnabled}
        bounces={scrollOnlyWhenNeeded ? scrollEnabled : undefined}
        overScrollMode={scrollOnlyWhenNeeded ? 'never' : undefined}
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={seasonal.accent} /> : undefined}
      >
        {children}
      </ScrollView>
      {footer}
    </SafeAreaView>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Strong>{label}</Strong>
      <TextInput maxFontSizeMultiplier={FONT_SCALE.ui} accessibilityLabel={label} placeholderTextColor={color.muted} style={styleSheet.field} {...props} />
    </View>
  );
}

export function Notice({ text, onRetry }: { text?: string | null; onRetry?: () => void }) {
  if (!text) return null;
  return (
    <View style={styleSheet.notice}>
      <Copy style={{ color: color.red }}><Text accessibilityLiveRegion="polite">{text}</Text></Copy>
      {onRetry ? <Button label="Try again" onPress={onRetry} variant="link" style={{ alignSelf: 'flex-start' }} /> : null}
    </View>
  );
}

export function Loading() {
  const seasonal = useSeasonalTheme();
  return <ActivityIndicator color={seasonal.accent} style={{ marginTop: 42 }} accessibilityLabel="Loading" />;
}

export function Dock({ children, aboveTabs = false }: { children: ReactNode; aboveTabs?: boolean }) {
  const seasonal = useSeasonalTheme();
  const { narrow, compact } = useResponsiveLayout();
  return (
    <SafeAreaView
      edges={aboveTabs ? [] : ['bottom']}
      style={[
        styleSheet.dock,
        narrow && styleSheet.dockNarrow,
        compact && styleSheet.dockCompact,
        { backgroundColor: seasonal.paper, borderColor: seasonal.isChristmas ? seasonal.cardBorder : color.line },
      ]}
    >
      {children}
    </SafeAreaView>
  );
}

export function Section({ title, children, panel = false }: { title: string; children: ReactNode; panel?: boolean }) {
  return <View style={styleSheet.section}>
    <Text accessibilityRole="header" maxFontSizeMultiplier={FONT_SCALE.ui} style={styleSheet.sectionTitle}>{title}</Text>
    {panel ? <View style={styleSheet.panel}>{children}</View> : children}
  </View>;
}

export function Disclosure({ title, icon, children }: { title: string; icon: IconName; children: ReactNode }) {
  const seasonal = useSeasonalTheme();
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={styleSheet.disclosure}>
      <Pressable accessibilityRole="button" accessibilityLabel={title} aria-expanded={expanded} onPress={() => setExpanded(open => !open)}
        style={({ pressed }) => [styleSheet.disclosureHeader, pressed && { backgroundColor: seasonal.accentSoft }]}>
        <Icon name={icon} tint={seasonal.accentText} size={19} />
        <Strong style={{ flex: 1 }}>{title}</Strong>
        <View style={expanded ? styleSheet.expandedChevron : undefined}><Icon name="chevron-down" tint={color.muted} size={17} /></View>
      </Pressable>
      {expanded ? <View style={styleSheet.disclosureBody}>{children}</View> : null}
    </View>
  );
}

export function Row({
  title, detail, leading, trailing, onPress, selected, expanded,
}: {
  title: string; detail?: string; leading?: ReactNode; trailing?: ReactNode; onPress?: () => void; selected?: boolean; expanded?: boolean;
}) {
  const content = (
    <>
      {leading}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Strong>{title}</Strong>
        {detail ? <Quiet>{detail}</Quiet> : null}
      </View>
      {trailing ?? (onPress ? <Icon name="chevron-forward" tint={color.muted} size={17} /> : null)}
    </>
  );
  return onPress
    ? <Pressable accessibilityRole="button" aria-selected={selected} aria-expanded={expanded} onPress={onPress} style={({ pressed }) => [styleSheet.row, pressed && { opacity: 0.65 }]}>{content}</Pressable>
    : <View style={styleSheet.row}>{content}</View>;
}

export function Status({ label, detail, icon, urgent = false }: { label: string; detail?: string; icon: IconName; urgent?: boolean }) {
  const seasonal = useSeasonalTheme();
  const tint = urgent ? color.red : seasonal.accentText;
  return (
    <View style={[styleSheet.status, { backgroundColor: urgent ? color.rose : seasonal.accentSoft }]}>
      <Icon name={icon} tint={tint} size={22} />
      <View style={{ flex: 1, gap: 2 }}>
        <Strong style={{ color: tint }}>{label}</Strong>
        {detail ? <Quiet>{detail}</Quiet> : null}
      </View>
    </View>
  );
}

const styleSheet = StyleSheet.create({
  copy: { fontFamily: 'DMSans_400Regular', color: color.ink, fontSize: sf(16), lineHeight: sf(23) },
  quiet: { fontFamily: 'DMSans_400Regular', color: color.muted, fontSize: sf(14), lineHeight: sf(20) },
  strong: { fontFamily: 'DMSans_700Bold', color: color.ink, fontSize: sf(15), lineHeight: sf(20) },
  title: { fontFamily: 'PlayfairDisplay_700Bold', color: color.ink, fontSize: sf(47), lineHeight: sf(53), letterSpacing: -2.1 },
  meridiem: { fontFamily: 'DMSans_700Bold', fontSize: sf(18), letterSpacing: 0 },
  page: { flex: 1, backgroundColor: color.paper },
  header: { paddingHorizontal: s(22), minHeight: s(64), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(10), position: 'relative', zIndex: 2 },
  headerCompact: { minHeight: s(54) },
  headerSubscreen: { minHeight: s(58) },
  headerFestive: { paddingTop: s(16), minHeight: s(74) },
  headerNarrow: { paddingHorizontal: s(18), minHeight: s(58), gap: s(8) },
  brandGroup: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: s(4), zIndex: 2 },
  brand: { fontFamily: 'PlayfairDisplay_800ExtraBold', fontSize: sf(38), lineHeight: sf(46), color: color.ink, letterSpacing: -2 },
  brandNarrow: { fontSize: sf(33), lineHeight: sf(40), letterSpacing: -1.6 },
  headerTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(34), lineHeight: sf(40), color: color.ink, letterSpacing: -1.4, flexShrink: 1 },
  headerTitleNarrow: { fontSize: sf(29), lineHeight: sf(35), letterSpacing: -1.2 },
  headerTitleSubscreen: { fontSize: sf(26), lineHeight: sf(32), letterSpacing: -0.9 },
  headerTitleSubscreenNarrow: { fontSize: sf(22), lineHeight: sf(28), letterSpacing: -0.6 },
  back: { minWidth: s(44), minHeight: s(44), alignItems: 'center', justifyContent: 'center', marginLeft: s(-10) },
  sos: { minWidth: s(84), minHeight: s(44), paddingHorizontal: s(18), borderRadius: s(22),
    alignItems: 'center', justifyContent: 'center', zIndex: 2,
    backgroundColor: '#B52E1C', boxShadow: '0 8px 17px rgba(181, 46, 28, 0.28)' },
  sosNarrow: { minWidth: s(74), minHeight: s(42), paddingHorizontal: s(14) },
  sosPressed: { backgroundColor: '#972717' },
  sosLabel: { fontFamily: 'DMSans_700Bold', color: color.white, fontSize: sf(17), lineHeight: sf(22), letterSpacing: 1.6 },
  sosLabelNarrow: { fontSize: sf(15), lineHeight: sf(20), letterSpacing: 1.3 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: s(7), flexShrink: 1, paddingLeft: s(12) },
  headerRightGroup: { flexDirection: 'row', alignItems: 'center', gap: s(8), flexShrink: 0 },
  profileIconOnly: { paddingLeft: 0, marginRight: s(15) },
  scroll: { flex: 1, minHeight: 0 },
  body: { paddingHorizontal: s(22), paddingTop: s(10), paddingBottom: s(28), gap: s(16) },
  bodyNarrow: { paddingHorizontal: s(18) },
  bodyCompact: { paddingTop: s(8), paddingBottom: s(22), gap: s(13) },
  dock: { flexShrink: 0, gap: s(8), backgroundColor: color.paper, paddingHorizontal: s(22), paddingTop: s(10), paddingBottom: s(10), borderTopWidth: 1, borderColor: color.line },
  dockNarrow: { paddingHorizontal: s(18) },
  dockCompact: { paddingTop: s(8), paddingBottom: s(8) },
  button: { minHeight: s(50), borderRadius: s(13), paddingHorizontal: s(15), paddingVertical: s(9), flexDirection: 'row', gap: s(9), alignItems: 'center', justifyContent: 'center' },
  field: { fontFamily: 'DMSans_400Regular', minHeight: s(48), fontSize: sf(16), color: color.ink, borderRadius: s(10), borderColor: '#CBBACF', borderWidth: 1, paddingHorizontal: s(12), paddingVertical: s(8) },
  notice: { padding: s(12), borderRadius: s(10), backgroundColor: color.rose },
  section: { gap: s(8), marginTop: 2 },
  sectionTitle: { fontFamily: 'DMSans_700Bold', color: color.ink, fontSize: sf(15), lineHeight: sf(20) },
  panel: { backgroundColor: '#FFFCFA', borderRadius: s(14), borderWidth: 1, borderColor: color.line, paddingHorizontal: s(13) },
  disclosure: { borderRadius: s(14), borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', overflow: 'hidden' },
  disclosureHeader: { flexDirection: 'row', alignItems: 'center', gap: s(9), minHeight: s(49), paddingHorizontal: s(13), paddingVertical: s(8) },
  disclosureBody: { paddingHorizontal: s(13), paddingBottom: s(5), borderTopWidth: 1, borderColor: color.line },
  expandedChevron: { transform: [{ rotate: '180deg' }] },
  row: { flexDirection: 'row', gap: s(11), alignItems: 'center', minHeight: s(56), paddingVertical: s(9), borderBottomWidth: 1, borderColor: color.line },
  status: { flexDirection: 'row', gap: s(10), alignItems: 'center', padding: s(13), borderRadius: s(11) },
});
