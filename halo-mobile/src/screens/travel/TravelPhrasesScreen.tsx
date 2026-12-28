import { requireOptionalNativeModule } from 'expo';
import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { TravelGlyph, TravelHeader } from '../../components/TravelChrome';
import { Icon, Quiet, Strong, color } from '../../components/ui';
import {
  PHRASE_CATEGORIES,
  type PhraseCategory,
  type PhraseEntry,
} from '../../country-packs';
import { useTravelMode } from '../../travel-mode';

import { s, sf } from '../../layout';
function parseCategory(raw?: string): PhraseCategory {
  if (raw === 'lost' || raw === 'police' || raw === 'directions' || raw === 'stay') {
    return raw;
  }
  return 'medical';
}

export function TravelPhrasesScreen() {
  const params = useLocalSearchParams<{ category?: string; phraseId?: string }>();
  return <TravelPhrasesContent key={`${params.category ?? ''}:${params.phraseId ?? ''}`} params={params} />;
}

function speechLangFor(code: string): string {
  const upper = code.toUpperCase();
  if (upper === 'PT') return 'pt-PT';
  if (upper === 'IN') return 'hi-IN';
  return 'en-US';
}

function TravelPhrasesContent({
  params,
}: {
  params: { category?: string; phraseId?: string };
}) {
  const router = useRouter();
  const { palette, countryPack } = useTravelMode();

  const initialCategory = useMemo(() => {
    if (params.phraseId) {
      const matched = countryPack.phrases.find(p => p.id === params.phraseId);
      if (matched) return matched.category;
    }
    return parseCategory(params.category);
  }, [countryPack.phrases, params.category, params.phraseId]);

  const [category, setCategory] = useState<PhraseCategory>(initialCategory);
  const [selectedId, setSelectedId] = useState<string | null>(params.phraseId ?? null);
  const [fullScreenPhrase, setFullScreenPhrase] = useState<PhraseEntry | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const stopSpeech = () => {
    try {
      if (!requireOptionalNativeModule('ExpoSpeech')) return;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Speech: typeof import('expo-speech') = require('expo-speech');
      void Speech.stop();
    } catch {
      // Ignore if native speech module isn't linked yet.
    }
    setSpeakingId(null);
  };

  const speakPhrase = (entry: PhraseEntry, rate = 0.92) => {
    try {
      if (!requireOptionalNativeModule('ExpoSpeech')) return;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Speech: typeof import('expo-speech') = require('expo-speech');
      void Speech.stop();
      setSpeakingId(entry.id);
      Speech.speak(entry.local, {
        language: speechLangFor(countryPack.code),
        rate,
        onDone: () => setSpeakingId(null),
        onStopped: () => setSpeakingId(null),
        onError: () => setSpeakingId(null),
      });
    } catch {
      setSpeakingId(null);
    }
  };

  useEffect(() => {
    return () => {
      try {
        if (requireOptionalNativeModule('ExpoSpeech')) {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const Speech: typeof import('expo-speech') = require('expo-speech');
          void Speech.stop();
        }
      } catch {
        // Ignore on unmount.
      }
    };
  }, []);

  const availableCategories = useMemo(
    () =>
      PHRASE_CATEGORIES.filter(cat =>
        countryPack.phrases.some(phrase => phrase.category === cat.id),
      ),
    [countryPack.phrases],
  );

  const activeCategory = availableCategories.some(c => c.id === category)
    ? category
    : (availableCategories[0]?.id ?? 'medical');

  const phrases = useMemo(
    () => countryPack.phrases.filter(p => p.category === activeCategory),
    [activeCategory, countryPack.phrases],
  );

  const featured =
    phrases.find(p => p.id === selectedId) ?? phrases[0] ?? null;
  const secondary = phrases.filter(p => p.id !== featured?.id);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag="WORKS OFFLINE"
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
          <Text maxFontSizeMultiplier={1.1} style={styles.headline}>Say it for me.</Text>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.pillRow}
        >
          {availableCategories.map(cat => {
            const active = cat.id === activeCategory;
            return (
              <Pressable
                key={cat.id}
                onPress={() => {
                  setCategory(cat.id);
                  setSelectedId(null);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={({ pressed }) => [
                  styles.categoryPill,
                  active && { backgroundColor: palette.accent, borderColor: palette.accent },
                  pressed && { opacity: 0.78 },
                ]}
              >
                <Text maxFontSizeMultiplier={1.2} style={[styles.categoryText, active && { color: color.white }]}>
                  {cat.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {featured ? (
          <View style={styles.heroCard}>
            <Text maxFontSizeMultiplier={1.12} style={styles.langTag}>{countryPack.languageName.toUpperCase()}</Text>
            <Text maxFontSizeMultiplier={1.2} style={styles.heroPhrase}>{featured.local}</Text>
            <Text maxFontSizeMultiplier={1.2} style={styles.heroEnglish}>{featured.english}</Text>
            <Quiet style={styles.heroPhonetic}>{featured.phonetic}</Quiet>
            <View style={styles.heroActions}>
              <Pressable
                onPress={() => setFullScreenPhrase(featured)}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.expandBtn,
                  { backgroundColor: palette.accent },
                  pressed && { opacity: 0.82 },
                ]}
              >
                <TravelGlyph name="expand" tint={color.white} size={15} />
                <Strong style={{ color: color.white, fontSize: 14.5 }}>
                  Show full screen
                </Strong>
              </Pressable>
              <Pressable
                onPress={() => {
                  if (speakingId === featured.id) stopSpeech();
                  else speakPhrase(featured, 0.9);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Listen to ${featured.english}`}
                style={({ pressed }) => [
                  styles.listenBtn,
                  { backgroundColor: palette.mist },
                  pressed && { opacity: 0.8 },
                ]}
              >
                <TravelGlyph
                  name={speakingId === featured.id ? 'stop' : 'speaker'}
                  tint={palette.mistInk}
                  size={18}
                />
              </Pressable>
            </View>
          </View>
        ) : null}

        {secondary.length > 0 ? (
          <View style={styles.moreSection}>
            <Text maxFontSizeMultiplier={1.12} style={styles.sectionLabel}>
              ALSO FOR {availableCategories.find(c => c.id === activeCategory)?.label.toUpperCase()}
            </Text>
            <View style={styles.listPanel}>
              {secondary.map((item, idx) => (
                <Pressable
                  key={item.id}
                  onPress={() => setSelectedId(item.id)}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.row,
                    idx === secondary.length - 1 && styles.lastRow,
                    pressed && { opacity: 0.72 },
                  ]}
                >
                  <View style={styles.rowCopy}>
                    <Strong style={styles.rowLocal}>{item.local}</Strong>
                    <Quiet style={styles.rowEnglish}>{item.english}</Quiet>
                  </View>
                  <Pressable
                    onPress={() => setFullScreenPhrase(item)}
                    accessibilityLabel={`Show ${item.english} full screen`}
                    style={styles.fullIconBtn}
                  >
                    <TravelGlyph name="expand" tint={color.muted} size={15} />
                  </Pressable>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>

      <Modal
        visible={Boolean(fullScreenPhrase)}
        animationType="fade"
        onRequestClose={() => setFullScreenPhrase(null)}
      >
        <SafeAreaView edges={['top', 'bottom']} style={styles.fullModal}>
          <View style={styles.fullTop}>
            <Text maxFontSizeMultiplier={1.12} style={styles.langTag}>{countryPack.languageName.toUpperCase()}</Text>
            <Pressable
              onPress={() => setFullScreenPhrase(null)}
              accessibilityRole="button"
              style={styles.closeBtn}
            >
              <Icon name="close-circle-outline" size={22} tint={color.ink} />
            </Pressable>
          </View>

          {fullScreenPhrase ? (
            <View style={styles.fullBody}>
              <Text maxFontSizeMultiplier={1.2} style={styles.fullPhrase}>{fullScreenPhrase.local}</Text>
              <Text maxFontSizeMultiplier={1.2} style={styles.fullEnglish}>{fullScreenPhrase.english}</Text>
              <Text maxFontSizeMultiplier={1.2} style={styles.fullPhonetic}>{fullScreenPhrase.phonetic}</Text>
              <View style={styles.fullAudioRow}>
                <Pressable
                  onPress={() => {
                    if (speakingId === fullScreenPhrase.id) stopSpeech();
                    else speakPhrase(fullScreenPhrase, 0.92);
                  }}
                  accessibilityRole="button"
                  style={[styles.fullAudioPill, { backgroundColor: palette.mist }]}
                >
                  <TravelGlyph
                    name={speakingId === fullScreenPhrase.id ? 'stop' : 'speaker'}
                    tint={palette.mistInk}
                    size={17}
                  />
                  <Strong style={{ color: palette.mistInk, fontSize: 14.5 }}>
                    {speakingId === fullScreenPhrase.id ? 'Stop' : 'Play'}
                  </Strong>
                </Pressable>
                <Pressable
                  onPress={() => speakPhrase(fullScreenPhrase, 0.65)}
                  accessibilityRole="button"
                  style={[styles.fullAudioPill, { backgroundColor: color.paper, borderWidth: 1, borderColor: color.line }]}
                >
                  <Strong style={{ fontSize: 14.5 }}>Slow</Strong>
                </Pressable>
              </View>
            </View>
          ) : null}

          <Pressable
            onPress={() => {
              stopSpeech();
              setFullScreenPhrase(null);
            }}
            style={styles.fullDoneBtn}
          >
            <Strong style={{ fontSize: 15 }}>Done</Strong>
          </Pressable>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(26),
    gap: s(15),
  },
  titleBlock: { gap: s(4) },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(34),
    lineHeight: sf(38),
    letterSpacing: -1,
    color: color.ink,
  },
  pillRow: { gap: s(8), paddingVertical: 2 },
  categoryPill: {
    paddingHorizontal: s(14),
    paddingVertical: s(8),
    borderRadius: 999,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
  },
  categoryText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(13),
    color: color.ink,
  },
  heroCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(22),
    padding: s(20),
    gap: s(10),
  },
  langTag: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.1,
    color: color.muted,
  },
  heroPhrase: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(32),
    lineHeight: sf(38),
    letterSpacing: -0.7,
    color: color.ink,
  },
  heroEnglish: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(15.5),
    color: color.ink,
  },
  heroPhonetic: { fontSize: sf(13.5), lineHeight: sf(19) },
  heroActions: {
    marginTop: s(6),
    flexDirection: 'row',
    gap: s(9),
    alignItems: 'center',
  },
  expandBtn: {
    flex: 1,
    minHeight: s(48),
    borderRadius: s(14),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
  },
  listenBtn: {
    width: s(48),
    height: s(48),
    borderRadius: s(14),
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullAudioRow: {
    flexDirection: 'row',
    gap: s(10),
    marginTop: s(4),
  },
  fullAudioPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(7),
    paddingHorizontal: s(18),
    paddingVertical: s(11),
    borderRadius: 999,
  },
  moreSection: { gap: s(8), marginTop: 2 },
  sectionLabel: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.1,
    color: color.muted,
  },
  listPanel: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(18),
    paddingHorizontal: s(14),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    paddingVertical: s(14),
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  lastRow: { borderBottomWidth: 0 },
  rowCopy: { flex: 1, gap: 2 },
  rowLocal: { fontSize: sf(15) },
  rowEnglish: { fontSize: sf(12.5) },
  fullIconBtn: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullModal: {
    flex: 1,
    backgroundColor: '#FFFCFA',
    paddingHorizontal: s(26),
    paddingVertical: s(18),
    justifyContent: 'space-between',
  },
  fullTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closeBtn: {
    width: s(40),
    height: s(40),
    borderRadius: s(20),
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullBody: { gap: s(18) },
  fullPhrase: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(44),
    lineHeight: sf(52),
    letterSpacing: -1,
    color: color.ink,
  },
  fullEnglish: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(22),
    lineHeight: sf(30),
    color: color.ink,
  },
  fullPhonetic: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(17),
    lineHeight: sf(24),
    color: color.muted,
  },
  fullDoneBtn: {
    minHeight: s(52),
    borderRadius: s(15),
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
