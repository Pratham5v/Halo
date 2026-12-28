import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import {
  TravelGlyph,
  TravelHeader,
  type TravelGlyphName,
} from '../../components/TravelChrome';
import { AvatarStack, Icon, Quiet, Strong, color } from '../../components/ui';
import { useTravelAudience, useTravelMode } from '../../travel-mode';

import { s, sf } from '../../layout';
type HelpOption = {
  id: 'breakdown' | 'fuel' | 'flat-tyre' | 'passport' | 'phone' | 'stranded' | 'unwell' | 'unsafe' | 'other';
  label: string;
  glyph: TravelGlyphName;
};

const ROAD_OPTIONS: HelpOption[] = [
  { id: 'breakdown', label: 'Breakdown', glyph: 'car' },
  { id: 'fuel', label: 'Out of fuel', glyph: 'fuel' },
  { id: 'flat-tyre', label: 'Flat tyre', glyph: 'tyre' },
  { id: 'unwell', label: 'Feeling unwell', glyph: 'medical' },
  { id: 'unsafe', label: 'Feeling unsafe', glyph: 'shield' },
  { id: 'other', label: 'Something else', glyph: 'dots' },
];

const ABROAD_OPTIONS: HelpOption[] = [
  { id: 'passport', label: 'Lost passport or wallet', glyph: 'lock' },
  { id: 'phone', label: 'Phone lost or stolen', glyph: 'phone' },
  { id: 'unsafe', label: 'Feeling unsafe', glyph: 'shield' },
  { id: 'unwell', label: 'Feeling unwell', glyph: 'medical' },
  { id: 'stranded', label: 'Lost or stranded', glyph: 'navigation' },
  { id: 'other', label: 'Something else', glyph: 'dots' },
];

export function TravelHelpScreen() {
  const router = useRouter();
  const { palette, tripScope, destinationPlace } = useTravelMode();
  const { audience } = useTravelAudience();

  const options = tripScope === 'abroad' ? ABROAD_OPTIONS : ROAD_OPTIONS;

  const handlePick = (option: HelpOption) => {
    if (option.id === 'fuel') {
      router.push('/travel-disruption');
      return;
    }
    if (option.id === 'passport' || option.id === 'phone') {
      router.push({ pathname: '/travel-walkthrough', params: { kind: option.id } });
      return;
    }
    if (option.id === 'stranded') {
      router.push('/travel-stay');
      return;
    }
    router.push({ pathname: '/travel-issue', params: { kind: option.id } });
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag={`TRAVEL · ${destinationPlace.name.toUpperCase()}`}
        palette={palette}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        onSos={() => router.push('/sos')}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.titleBlock}>
          <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>NEED A HAND?</Text>
          <Text maxFontSizeMultiplier={1.1} style={styles.headline}>What’s going on?</Text>
          <Quiet style={styles.lede}>Pick one. We’ll walk you through it.</Quiet>
        </View>

        <View style={styles.grid}>
          {options.map(option => (
            <Pressable
              key={option.id}
              onPress={() => handlePick(option)}
              accessibilityRole="button"
              accessibilityLabel={option.label}
              style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
            >
              <View style={[styles.tileIcon, { backgroundColor: palette.mist }]}>
                <TravelGlyph name={option.glyph} tint={palette.mistInk} size={20} />
              </View>
              <Strong style={styles.tileLabel}>{option.label}</Strong>
            </Pressable>
          ))}
        </View>

        <View style={styles.reassureCard}>
          {audience.names.length > 0 ? (
            <AvatarStack names={audience.names} size={32} />
          ) : (
            <View style={[styles.tileIcon, { backgroundColor: palette.mist }]}>
              <Icon name="people-outline" tint={palette.mistInk} size={17} />
            </View>
          )}
          <Text maxFontSizeMultiplier={1.2} style={styles.reassureText}>
            <Strong style={{ fontSize: 13.5 }}>
              {audience.peopleCount > 0 ? `${audience.title} hear first,` : 'You stay in control,'}
            </Strong>{' '}
            {audience.peopleCount > 0
              ? 'so someone can help from home without sharing your whole trip.'
              : 'and you can add someone in your trip circle anytime.'}
          </Text>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Pressable
          onPress={() => router.push('/sos')}
          accessibilityRole="button"
          style={({ pressed }) => [styles.sosOutlineBtn, pressed && { opacity: 0.78 }]}
        >
          <Strong style={styles.sosOutlineText}>In danger right now? Use SOS</Strong>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(20),
    gap: s(18),
  },
  titleBlock: { gap: s(4) },
  eyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.2,
    color: color.muted,
    marginBottom: s(4),
  },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(34),
    lineHeight: sf(38),
    letterSpacing: -1,
    color: color.ink,
  },
  lede: {
    fontSize: sf(14.5),
    lineHeight: sf(20),
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(11),
  },
  tile: {
    width: '48%',
    flexGrow: 1,
    minHeight: s(112),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(19),
    paddingHorizontal: s(15),
    paddingVertical: s(16),
    justifyContent: 'space-between',
    gap: s(14),
  },
  tilePressed: {
    opacity: 0.78,
    transform: [{ scale: 0.99 }],
  },
  tileIcon: {
    width: s(40),
    height: s(40),
    borderRadius: s(20),
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileLabel: {
    fontSize: sf(15),
    letterSpacing: -0.2,
  },
  reassureCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(17),
    paddingHorizontal: s(14),
    paddingVertical: s(13),
  },
  reassureText: {
    flex: 1,
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(13),
    lineHeight: sf(19),
    color: color.muted,
  },
  footer: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(14),
    backgroundColor: color.paper,
    borderTopWidth: 1,
    borderColor: color.line,
  },
  sosOutlineBtn: {
    minHeight: s(50),
    borderRadius: s(15),
    borderWidth: 1.5,
    borderColor: '#D9A8A1',
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: s(16),
  },
  sosOutlineText: {
    color: '#972B33',
    fontSize: sf(14.5),
  },
});
