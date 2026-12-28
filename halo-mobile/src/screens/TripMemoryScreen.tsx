import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TravelGlyph } from '../components/TravelChrome';
import { AvatarStack, Icon, Quiet, Strong, color } from '../components/ui';
import { getHaloLogChapter } from '../halo-log-data';

import { s, sf } from '../layout';
export function TripMemoryScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const chapter = getHaloLogChapter(params.id);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <View style={styles.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          accessibilityRole="button"
          accessibilityLabel="Back to Your Halo log"
          style={styles.backBtn}
        >
          <Icon name="chevron-back" size={20} tint={color.ink} />
        </Pressable>
        <Text maxFontSizeMultiplier={1.12} style={styles.headerTag}>TRIP MEMORY</Text>
        <View style={styles.backSpacer} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Editorial Hero */}
        <View style={[styles.heroCard, { backgroundColor: chapter.bg }]}>
          <View style={styles.heroGlow} />
          <Text maxFontSizeMultiplier={1.12} style={styles.heroEyebrow}>{chapter.eyebrow}</Text>
          <Text maxFontSizeMultiplier={1.1} style={styles.heroTitle}>{chapter.title}</Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.heroDate}>{chapter.dateRange}</Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.heroSummary}>{chapter.summary}</Text>
        </View>

        {/* 3-Tile Compact Metrics */}
        <View style={styles.metricsRow}>
          {chapter.metrics.map(metric => (
            <View
              key={metric.label}
              style={[styles.metricTile, { backgroundColor: chapter.softBg }]}
            >
              <Text maxFontSizeMultiplier={1.2} style={[styles.metricValue, { color: chapter.accent }]}>{metric.value}</Text>
              <Text maxFontSizeMultiplier={1.12} style={styles.metricLabel}>{metric.label}</Text>
            </View>
          ))}
        </View>

        {/* Route & Stops Timeline */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text maxFontSizeMultiplier={1.12} style={styles.sectionEyebrow}>ROUTE &amp; STOPS</Text>
            <Quiet style={{ fontSize: 12 }}>{chapter.routeLabel}</Quiet>
          </View>
          <View style={styles.timeline}>
            {chapter.stops.map((stop, idx) => {
              const last = idx === chapter.stops.length - 1;
              return (
                <View key={stop.id} style={styles.stopRow}>
                  <View style={styles.rail}>
                    <View
                      style={[
                        styles.stopDot,
                        {
                          borderColor: chapter.accent,
                          backgroundColor: idx === 0 || last ? chapter.accent : '#FFFCFA',
                        },
                      ]}
                    />
                    {!last ? <View style={styles.railLine} /> : null}
                  </View>
                  <View style={[styles.stopCopy, !last && styles.stopSpacing]}>
                    <View style={styles.stopTop}>
                      <Strong style={{ fontSize: 14.5, flex: 1 }}>{stop.label}</Strong>
                      <Quiet style={{ fontSize: 12 }}>{stop.time}</Quiet>
                    </View>
                    <Quiet style={{ fontSize: 12.5 }}>{stop.detail}</Quiet>
                  </View>
                </View>
              );
            })}
          </View>
        </View>

        {/* Postcards & Check-ins */}
        <View style={styles.sectionBlock}>
          <Text maxFontSizeMultiplier={1.12} style={styles.sectionEyebrow}>MOMENTS &amp; POSTCARDS</Text>
          {chapter.postcards.map(card => (
            <View key={card.id} style={styles.postcard}>
              <View style={styles.postcardTop}>
                <Text maxFontSizeMultiplier={1.2} style={[styles.postcardMoment, { color: chapter.accent }]}>
                  {card.moment.toUpperCase()}
                </Text>
                <Quiet style={{ fontSize: 11.5 }}>{card.time}</Quiet>
              </View>
              <Text maxFontSizeMultiplier={1.2} style={styles.postcardNote}>“{card.note}”</Text>
              <View style={styles.postcardMeta}>
                <Icon name="pin-outline" size={13} tint={color.muted} />
                <Quiet style={{ fontSize: 12 }}>{card.area}</Quiet>
              </View>
            </View>
          ))}
        </View>

        {/* Who looked out for you */}
        <View style={styles.card}>
          <Text maxFontSizeMultiplier={1.12} style={styles.sectionEyebrow}>LOOKED OUT FOR YOU</Text>
          <View style={styles.circleRow}>
            <AvatarStack names={[...chapter.circle.names]} size={36} />
            <View style={{ flex: 1, gap: 2 }}>
              <Strong style={{ fontSize: 15 }}>{chapter.circle.label}</Strong>
              <Quiet style={{ fontSize: 12.5 }}>{chapter.circle.roleNote}</Quiet>
            </View>
          </View>
        </View>

        {/* Privacy Receipt */}
        <View style={styles.receiptCard}>
          <View style={styles.receiptTop}>
            <View style={styles.receiptIdWrap}>
              <Icon name="lock-closed-outline" size={14} tint="#166D56" />
              <Text maxFontSizeMultiplier={1.12} style={styles.receiptEyebrow}>
                PRIVACY RECEIPT · {chapter.privacyReceipt.receiptId}
              </Text>
            </View>
            <View style={styles.receiptBadge}>
              <TravelGlyph name="check" tint="#166D56" size={11} />
              <Text maxFontSizeMultiplier={1.12} style={styles.receiptBadgeText}>{chapter.privacyReceipt.badge}</Text>
            </View>
          </View>

          <Text maxFontSizeMultiplier={1.1} style={styles.receiptHeadline}>{chapter.privacyReceipt.headline}</Text>

          <View style={styles.dashedRule} />

          <View style={styles.receiptRows}>
            {chapter.privacyReceipt.rows.map(row => (
              <View key={row.label} style={styles.receiptRow}>
                <Text maxFontSizeMultiplier={1.12} style={styles.receiptRowLabel}>{row.label}</Text>
                <Text maxFontSizeMultiplier={1.2} style={styles.receiptRowValue}>{row.value}</Text>
              </View>
            ))}
          </View>

          <View style={styles.dashedRule} />

          <Text maxFontSizeMultiplier={1.2} style={styles.receiptFooter}>{chapter.privacyReceipt.footer}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(18),
    paddingVertical: s(10),
  },
  backBtn: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backSpacer: { width: s(38) },
  headerTag: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.3,
    color: color.muted,
  },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: s(18),
    paddingTop: s(6),
    paddingBottom: s(34),
    gap: s(15),
  },
  heroCard: {
    borderRadius: s(24),
    padding: s(22),
    overflow: 'hidden',
    gap: s(8),
  },
  heroGlow: {
    position: 'absolute',
    top: -40,
    right: -30,
    width: s(170),
    height: s(170),
    borderRadius: s(85),
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  heroEyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.3,
    color: 'rgba(255,255,255,0.78)',
  },
  heroTitle: {
    fontFamily: 'PlayfairDisplay_800ExtraBold',
    fontSize: sf(34),
    lineHeight: sf(38),
    color: '#FFF9F7',
  },
  heroDate: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12.5),
    color: 'rgba(255,255,255,0.8)',
  },
  heroSummary: {
    marginTop: s(4),
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(14),
    lineHeight: sf(20),
    color: 'rgba(255,255,255,0.88)',
  },
  metricsRow: {
    flexDirection: 'row',
    gap: s(9),
  },
  metricTile: {
    flex: 1,
    borderRadius: s(16),
    paddingVertical: s(13),
    paddingHorizontal: s(11),
    gap: 2,
  },
  metricValue: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(20),
    lineHeight: sf(24),
  },
  metricLabel: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(11.5),
    color: color.muted,
  },
  card: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(20),
    padding: s(16),
    gap: s(12),
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(10),
  },
  sectionBlock: {
    gap: s(9),
  },
  sectionEyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    letterSpacing: 1.2,
    color: color.muted,
  },
  timeline: {
    gap: 0,
  },
  stopRow: {
    flexDirection: 'row',
    gap: s(12),
  },
  rail: {
    width: s(16),
    alignItems: 'center',
  },
  stopDot: {
    width: s(11),
    height: s(11),
    borderRadius: s(5.5),
    borderWidth: 2.5,
    marginTop: s(4),
  },
  railLine: {
    width: 2,
    flex: 1,
    backgroundColor: '#E8DEED',
    marginVertical: s(3),
  },
  stopCopy: {
    flex: 1,
    gap: 2,
  },
  stopSpacing: {
    paddingBottom: s(14),
  },
  stopTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
  },
  postcard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(18),
    padding: s(15),
    gap: s(7),
  },
  postcardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  postcardMoment: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    letterSpacing: 1,
  },
  postcardNote: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(17),
    lineHeight: sf(23),
    color: color.ink,
  },
  postcardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    marginTop: 2,
  },
  circleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
  },
  receiptCard: {
    backgroundColor: '#F3F8F5',
    borderWidth: 1,
    borderColor: '#CFE2D8',
    borderRadius: s(22),
    padding: s(18),
    gap: s(12),
  },
  receiptTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: s(8),
  },
  receiptIdWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
  },
  receiptEyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10),
    letterSpacing: 1,
    color: '#1E5B48',
  },
  receiptBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
    backgroundColor: '#DCEEE4',
    paddingHorizontal: s(8),
    paddingVertical: s(4),
    borderRadius: 999,
  },
  receiptBadgeText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(9.5),
    letterSpacing: 0.7,
    color: '#166D56',
  },
  receiptHeadline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(21),
    lineHeight: sf(26),
    color: '#16352B',
  },
  dashedRule: {
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#BDD5C8',
  },
  receiptRows: {
    gap: s(9),
  },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(12),
  },
  receiptRowLabel: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(13),
    color: '#3B5E52',
  },
  receiptRowValue: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12.5),
    color: '#16352B',
    textAlign: 'right',
    flexShrink: 1,
  },
  receiptFooter: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12.5),
    color: '#1E5B48',
    textAlign: 'center',
  },
});
