import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSampleData, type JourneySummary } from '../api';
import { TravelGlyph } from '../components/TravelChrome';
import { AvatarStack, Button, Icon, Quiet, Strong, color } from '../components/ui';
import { HALO_LOG_CHAPTERS } from '../halo-log-data';
import { useSession } from '../session';

import { s, sf } from '../layout';
export function HaloLogScreen() {
  const router = useRouter();
  const { api, data } = useSession();
  const { width } = useWindowDimensions();
  const chapterWidth = Math.max(250, Math.min(width, 520) - 68);
  const firstName = data?.me.first_name || 'Your';
  const [myJourneys, setMyJourneys] = useState<JourneySummary[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(useSampleData);

  useEffect(() => {
    if (useSampleData) return;
    if (!api) return;
    let active = true;
    void api.journeyHistory(true)
      .then(result => {
        if (active) setMyJourneys(result.journeys);
      })
      .catch(() => {
        if (active) setMyJourneys([]);
      })
      .finally(() => {
        if (active) setHistoryLoaded(true);
      });
    return () => { active = false; };
  }, [api]);

  if (!useSampleData) {
    const arrivedCount = myJourneys.filter(j => j.status === 'arrived').length;
    const checkinCount = myJourneys.filter(j => j.is_checkin && j.status === 'arrived').length;
    const savedCount = data?.trips.length ?? 0;
    const circles = data?.circles ?? [];
    const recentCircleId = myJourneys.find(j => circles.some(c => c.id === j.circle_id))?.circle_id;
    const primaryCircle =
      circles.find(c => c.id === recentCircleId) ??
      circles.find(c => c.members.some(m => m.user_id !== data?.me.id));
    const circleNames = primaryCircle?.members
      .filter(m => m.user_id !== data?.me.id)
      .map(m => m.name || 'Member') ?? [];
    const hasHistory = myJourneys.length > 0;

    return (
      <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
        <View style={styles.header}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={styles.backBtn}
          >
            <Icon name="chevron-back" size={20} tint={color.ink} />
          </Pressable>
          <Text maxFontSizeMultiplier={1.12} style={styles.headerTag}>YOUR HALO LOG</Text>
          <View style={styles.backSpacer} />
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.heroCard}>
            <View style={styles.heroGlow} />
            <Text maxFontSizeMultiplier={1.12} style={styles.heroEyebrow}>
              {data?.me.first_name ? `${data.me.first_name.toUpperCase()}’S HALO LOG` : 'YOUR HALO LOG'}
            </Text>
            <Text maxFontSizeMultiplier={1.1} style={styles.heroTitle}>
              {!historyLoaded
                ? 'Loading your\nHalo log…'
                : hasHistory
                  ? `${arrivedCount} ${arrivedCount === 1 ? 'journey' : 'journeys'}.\nSafely home.`
                  : 'Your story\nstarts here.'}
            </Text>
            <Text maxFontSizeMultiplier={1.2} style={styles.heroSub}>
              {hasHistory
                ? 'Every ordinary commute, check-in, and trip away — quietly remembered.'
                : 'Once you complete your first trip or check-in, Halo turns your quiet, safe days into a personal log.'}
            </Text>
            <View style={styles.heroBadge}>
              <TravelGlyph name="check" tint="#9AE3C8" size={13} />
              <Text maxFontSizeMultiplier={1.12} style={styles.heroBadgeText}>
                {hasHistory ? 'Memories kept · Live trail cleared' : 'Private to you · Zero tracking'}
              </Text>
            </View>
          </View>

          {hasHistory ? (
            <>
              <View style={styles.statsGrid}>
                <View style={[styles.statTile, { backgroundColor: '#F2ECFB' }]}>
                  <Text maxFontSizeMultiplier={1.12} style={[styles.statNumber, { color: color.violet }]}>{arrivedCount}</Text>
                  <Text maxFontSizeMultiplier={1.12} style={styles.statLabel}>safe arrivals</Text>
                </View>
                <View style={[styles.statTile, { backgroundColor: '#E8F3EE' }]}>
                  <Text maxFontSizeMultiplier={1.12} style={[styles.statNumber, { color: '#166D56' }]}>{checkinCount}</Text>
                  <Text maxFontSizeMultiplier={1.12} style={styles.statLabel}>quick check-ins</Text>
                </View>
                <View style={[styles.statTile, { backgroundColor: '#FBF0E4' }]}>
                  <Text maxFontSizeMultiplier={1.12} style={[styles.statNumber, { color: '#8C4E19' }]}>{savedCount}</Text>
                  <Text maxFontSizeMultiplier={1.12} style={styles.statLabel}>saved routes</Text>
                </View>
                <View style={[styles.statTile, { backgroundColor: '#EAEFF8' }]}>
                  <Text maxFontSizeMultiplier={1.12} style={[styles.statNumber, { color: '#273E6B' }]}>{data?.circles.length ?? 0}</Text>
                  <Text maxFontSizeMultiplier={1.12} style={styles.statLabel}>circles of care</Text>
                </View>
              </View>

              {circleNames.length > 0 ? (
                <View style={styles.rhythmCard}>
                  <View style={styles.rhythmRow}>
                    <View style={styles.rhythmCopy}>
                      <Text maxFontSizeMultiplier={1.12} style={styles.rhythmLabel}>Who looked out for you</Text>
                      <Strong style={styles.rhythmValue}>
                        {primaryCircle?.name} · {circleNames.slice(0, 3).join(', ')}
                      </Strong>
                    </View>
                    <AvatarStack names={circleNames.slice(0, 3)} size={30} />
                  </View>
                </View>
              ) : null}
            </>
          ) : (
            <View style={styles.closingCard}>
              <Text maxFontSizeMultiplier={1.1} style={styles.closingTitle}>Take your first calm trip</Text>
              <Quiet style={{ fontSize: 13.5, lineHeight: 20, textAlign: 'center' }}>
                Save a regular route or send a quick check-in to start building your Halo log.
              </Quiet>
              <Button
                label="Plan a journey"
                icon="arrow-forward"
                onPress={() => router.push('/plan-journey')}
              />
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <View style={styles.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.backBtn}
        >
          <Icon name="chevron-back" size={20} tint={color.ink} />
        </Pressable>
        <Text maxFontSizeMultiplier={1.12} style={styles.headerTag}>YOUR HALO LOG</Text>
        <View style={styles.backSpacer} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Wrapped Hero Poster Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroGlow} />
          <Text maxFontSizeMultiplier={1.12} style={styles.heroEyebrow}>{firstName.toUpperCase()}’S 2026 IN HALO</Text>
          <Text maxFontSizeMultiplier={1.1} style={styles.heroTitle}>31 journeys.{'\n'}All safely home.</Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.heroSub}>
            Every ordinary commute, late cab, and weekend away — quietly remembered.
          </Text>
          <View style={styles.heroBadge}>
            <TravelGlyph name="check" tint="#9AE3C8" size={13} />
            <Text maxFontSizeMultiplier={1.12} style={styles.heroBadgeText}>Zero emergencies · Quiet days count</Text>
          </View>
        </View>

        {/* Warm 2x2 Stats Grid */}
        <View style={styles.statsGrid}>
          <View style={[styles.statTile, { backgroundColor: '#F2ECFB' }]}>
            <Text maxFontSizeMultiplier={1.12} style={[styles.statNumber, { color: color.violet }]}>1,940</Text>
            <Text maxFontSizeMultiplier={1.12} style={styles.statLabel}>km travelled safely</Text>
          </View>
          <View style={[styles.statTile, { backgroundColor: '#E8F3EE' }]}>
            <Text maxFontSizeMultiplier={1.12} style={[styles.statNumber, { color: '#166D56' }]}>19</Text>
            <Text maxFontSizeMultiplier={1.12} style={styles.statLabel}>check-ins &amp; postcards</Text>
          </View>
          <View style={[styles.statTile, { backgroundColor: '#FBF0E4' }]}>
            <Text maxFontSizeMultiplier={1.12} style={[styles.statNumber, { color: '#8C4E19' }]}>29</Text>
            <Text maxFontSizeMultiplier={1.12} style={styles.statLabel}>everyday commutes</Text>
          </View>
          <View style={[styles.statTile, { backgroundColor: '#EAEFF8' }]}>
            <Text maxFontSizeMultiplier={1.12} style={[styles.statNumber, { color: '#273E6B' }]}>2</Text>
            <Text maxFontSizeMultiplier={1.12} style={styles.statLabel}>trips away from home</Text>
          </View>
        </View>

        {/* Swipeable Wrapped Chapters */}
        <View style={styles.sectionHead}>
          <Text maxFontSizeMultiplier={1.12} style={styles.sectionEyebrow}>YOUR CHAPTERS</Text>
          <Quiet style={{ fontSize: 12 }}>Tap to open · Swipe →</Quiet>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={chapterWidth + 12}
          decelerationRate="fast"
          contentContainerStyle={styles.chaptersRow}
          style={styles.chaptersScroll}
        >
          {HALO_LOG_CHAPTERS.map(chapter => (
            <Pressable
              key={chapter.id}
              accessibilityRole="button"
              accessibilityLabel={`${chapter.plainTitle}. Open trip memory and privacy receipt`}
              onPress={() => router.push({ pathname: '/halo-log/[id]', params: { id: chapter.id } })}
              style={({ pressed }) => [
                styles.chapterCard,
                { width: chapterWidth, backgroundColor: chapter.bg },
                pressed && { opacity: 0.88 },
              ]}
            >
              <Text maxFontSizeMultiplier={1.12} style={styles.chapterEyebrow}>{chapter.eyebrow}</Text>
              <Text maxFontSizeMultiplier={1.1} style={styles.chapterTitle}>{chapter.title}</Text>
              <Text maxFontSizeMultiplier={1.2} style={styles.chapterHighlight}>{chapter.highlight}</Text>
              <View style={styles.chapterFooter}>
                <View style={[styles.chapterPill, { backgroundColor: chapter.pillBg }]}>
                  <Text maxFontSizeMultiplier={1.12} style={styles.chapterPillText}>{chapter.stat}</Text>
                </View>
                <View style={styles.chapterAction}>
                  <Text maxFontSizeMultiplier={1.2} style={styles.chapterActionText}>Memory</Text>
                  <Icon name="arrow-forward" size={13} tint="#FFF9F7" />
                </View>
              </View>
            </Pressable>
          ))}
        </ScrollView>

        {/* Your Rhythm */}
        <View style={styles.sectionHead}>
          <Text maxFontSizeMultiplier={1.12} style={styles.sectionEyebrow}>YOUR RHYTHM</Text>
        </View>

        <View style={styles.rhythmCard}>
          <View style={styles.rhythmRow}>
            <View style={styles.rhythmCopy}>
              <Text maxFontSizeMultiplier={1.12} style={styles.rhythmLabel}>Most common route</Text>
              <Strong style={styles.rhythmValue}>Office → Home</Strong>
            </View>
            <View style={styles.rhythmTag}>
              <Text maxFontSizeMultiplier={1.12} style={styles.rhythmTagText}>18 times</Text>
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.rhythmRow}>
            <View style={styles.rhythmCopy}>
              <Text maxFontSizeMultiplier={1.12} style={styles.rhythmLabel}>Usual departure</Text>
              <Strong style={styles.rhythmValue}>5:45 PM</Strong>
            </View>
            <Quiet style={{ fontSize: 12 }}>Weekdays</Quiet>
          </View>

          <View style={styles.divider} />

          <View style={styles.rhythmRow}>
            <View style={styles.rhythmCopy}>
              <Text maxFontSizeMultiplier={1.12} style={styles.rhythmLabel}>Who looked out for you</Text>
              <Strong style={styles.rhythmValue}>Flatmates · Riya, Dev &amp; Mum</Strong>
            </View>
            <AvatarStack names={['Riya', 'Dev', 'Mum']} size={30} />
          </View>
        </View>

        {/* Warm Closing Note + Commute Reminder link */}
        <View style={styles.closingCard}>
          <Text maxFontSizeMultiplier={1.1} style={styles.closingTitle}>
            Here’s to another year of ordinary, safe days.
          </Text>
          <Quiet style={{ fontSize: 13, lineHeight: 19, textAlign: 'center' }}>
            No emergencies triggered this year. Just quiet arrivals and people who cared.
          </Quiet>
          <Pressable
            onPress={() => router.push('/commute-reminders')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.reminderLink, pressed && { opacity: 0.7 }]}
          >
            <Icon name="time-outline" size={16} tint={color.violet} />
            <Text maxFontSizeMultiplier={1.2} style={styles.reminderLinkText}>Set a daily commute reminder</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: color.paper,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(16),
    paddingVertical: s(10),
  },
  backBtn: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3ECF6',
  },
  backSpacer: {
    width: s(36),
    height: s(36),
  },
  headerTag: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.4,
    color: color.muted,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: s(18),
    paddingTop: s(6),
    paddingBottom: s(34),
    gap: s(16),
  },
  heroCard: {
    backgroundColor: '#231340',
    borderRadius: s(24),
    padding: s(22),
    overflow: 'hidden',
    gap: s(10),
  },
  heroGlow: {
    position: 'absolute',
    top: -40,
    right: -30,
    width: s(170),
    height: s(170),
    borderRadius: s(85),
    backgroundColor: 'rgba(130, 95, 240, 0.28)',
  },
  heroEyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.3,
    color: '#C8B8F2',
  },
  heroTitle: {
    fontFamily: 'PlayfairDisplay_800ExtraBold',
    fontSize: sf(34),
    lineHeight: sf(39),
    color: '#FFF9F7',
  },
  heroSub: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(14),
    lineHeight: sf(20),
    color: 'rgba(255, 249, 247, 0.78)',
  },
  heroBadge: {
    marginTop: s(6),
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(11),
    paddingVertical: s(6),
    borderRadius: 999,
    backgroundColor: 'rgba(154, 227, 200, 0.14)',
  },
  heroBadgeText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12),
    color: '#C9F2E2',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(10),
  },
  statTile: {
    width: '48.2%',
    flexGrow: 1,
    borderRadius: s(18),
    paddingVertical: s(15),
    paddingHorizontal: s(14),
    gap: s(3),
  },
  statNumber: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(28),
    lineHeight: sf(32),
  },
  statLabel: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12.5),
    color: color.muted,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: s(6),
    paddingHorizontal: 2,
  },
  sectionEyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.3,
    color: color.muted,
  },
  chaptersScroll: {
    marginHorizontal: s(-18),
  },
  chaptersRow: {
    paddingHorizontal: s(18),
    gap: s(12),
  },
  chapterCard: {
    borderRadius: s(22),
    padding: s(20),
    minHeight: s(196),
    justifyContent: 'space-between',
    gap: s(10),
  },
  chapterEyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    letterSpacing: 1.3,
    color: 'rgba(255,255,255,0.72)',
  },
  chapterTitle: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(29),
    lineHeight: sf(33),
    color: '#FFF9F7',
  },
  chapterHighlight: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(13.5),
    lineHeight: sf(19),
    color: 'rgba(255,255,255,0.84)',
  },
  chapterFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(8),
    marginTop: s(4),
  },
  chapterPill: {
    paddingHorizontal: s(11),
    paddingVertical: s(6),
    borderRadius: 999,
  },
  chapterPillText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12),
    color: '#FFFFFF',
  },
  chapterAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
  },
  chapterActionText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12),
    color: '#FFF9F7',
  },
  rhythmCard: {
    backgroundColor: '#FFFCFA',
    borderRadius: s(20),
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: s(16),
    paddingVertical: s(6),
  },
  rhythmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(12),
    paddingVertical: s(13),
  },
  rhythmCopy: {
    flex: 1,
    gap: 2,
  },
  rhythmLabel: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12),
    color: color.muted,
  },
  rhythmValue: {
    fontSize: sf(15),
    color: color.ink,
  },
  rhythmTag: {
    backgroundColor: color.lilac,
    paddingHorizontal: s(10),
    paddingVertical: s(5),
    borderRadius: 999,
  },
  rhythmTagText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12),
    color: color.lilacText,
  },
  divider: {
    height: 1,
    backgroundColor: color.line,
  },
  closingCard: {
    marginTop: s(6),
    backgroundColor: '#F6F1FA',
    borderRadius: s(22),
    padding: s(20),
    alignItems: 'center',
    gap: s(8),
  },
  closingTitle: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(20),
    lineHeight: sf(26),
    color: color.ink,
    textAlign: 'center',
  },
  reminderLink: {
    marginTop: s(6),
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(7),
    paddingHorizontal: s(14),
    paddingVertical: s(10),
    borderRadius: 999,
    backgroundColor: color.white,
    borderWidth: 1,
    borderColor: color.line,
  },
  reminderLinkText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(13.5),
    color: color.violet,
  },
});
