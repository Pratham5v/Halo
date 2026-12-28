import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef, useState } from 'react';
import {
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { MedicalIDCard, medicalIdSummaryLine } from '../../components/MedicalIDCard';
import {
  TravelGlyph,
  TravelHeader,
  type TravelGlyphName,
} from '../../components/TravelChrome';
import { TravelMapCanvas } from '../../components/TravelRealMap';
import { Icon, Quiet, Strong, color } from '../../components/ui';
import type { Coordinate } from '../../directions';
import { findForegroundPlace } from '../../foreground-place';
import { useSession } from '../../session';
import { useTravelAudience, useTravelMode } from '../../travel-mode';
import {
  DEFAULT_MEDICAL_ID,
  readAvatarChoice,
  readMedicalId,
  type MedicalId,
} from '../../user-preferences';

import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { s, sf } from '../../layout';
export type IssueKind = 'breakdown' | 'flat-tyre' | 'unwell' | 'unsafe' | 'other';

type IssueCopy = {
  title: string;
  subtitle: string;
  tag: string;
  messagePrefix: string;
  primaryGlyph: TravelGlyphName;
};

const ISSUE_COPY: Record<IssueKind, IssueCopy> = {
  breakdown: {
    title: 'Pull over if you can.',
    subtitle: 'Hazard lights on. Wait away from traffic.',
    tag: 'BREAKDOWN',
    messagePrefix: 'Car breakdown',
    primaryGlyph: 'car',
  },
  'flat-tyre': {
    title: 'Stay clear of traffic.',
    subtitle: 'Hazard lights on. Park on flat, firm ground.',
    tag: 'FLAT TYRE',
    messagePrefix: 'Flat tyre',
    primaryGlyph: 'tyre',
  },
  unwell: {
    title: 'Pause somewhere safe.',
    subtitle: 'Sit down and share your spot so help can find you.',
    tag: 'FEELING UNWELL',
    messagePrefix: 'Feeling unwell',
    primaryGlyph: 'medical',
  },
  unsafe: {
    title: 'Move toward light and people.',
    subtitle: 'Share your spot quietly with people you trust.',
    tag: 'FEELING UNSAFE',
    messagePrefix: 'Feeling unsafe',
    primaryGlyph: 'shield',
  },
  other: {
    title: 'We’ll help sort it out.',
    subtitle: 'Share where you are and reach the help you need.',
    tag: 'NEED A HAND',
    messagePrefix: 'Need a hand on my trip',
    primaryGlyph: 'dots',
  },
};

export function TravelIssueScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ kind?: string }>();
  const kind: IssueKind =
    params.kind === 'flat-tyre' ||
    params.kind === 'unwell' ||
    params.kind === 'unsafe' ||
    params.kind === 'other'
      ? params.kind
      : 'breakdown';
  const copy = ISSUE_COPY[kind];

  const { data, account } = useSession();
  const userId = data?.me.id;
  const {
    palette,
    activeTrip,
    originPlace,
    destinationPlace,
    routePoints,
    postTripUpdate,
    syncBusy,
  } = useTravelMode();
  const { audience } = useTravelAudience();

  const [spotCoord, setSpotCoord] = useState<Coordinate>([
    originPlace.longitude,
    originPlace.latitude,
  ]);
  const [spotLabel, setSpotLabel] = useState<string>(
    `${originPlace.name} · Finding exact spot…`,
  );
  const [hasExactGps, setHasExactGps] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);
  const [sharedStatus, setSharedStatus] = useState<string | null>(null);
  const [medicalId, setMedicalId] = useState<MedicalId>(DEFAULT_MEDICAL_ID);
  const [avatarChoice, setAvatarChoice] = useState<string | null>(null);
  const [medicalOpen, setMedicalOpen] = useState(false);

  useEffect(() => {
    let active = true;
    void findForegroundPlace()
      .then(place => {
        if (!active) return;
        setSpotCoord([place.longitude, place.latitude]);
        setHasExactGps(true);
        const readable = place.address?.trim() || place.name?.trim();
        setSpotLabel(
          readable || `${place.latitude.toFixed(4)}, ${place.longitude.toFixed(4)}`,
        );
      })
      .catch(() => {
        if (!active) return;
        setSpotLabel(
          `${originPlace.name} to ${destinationPlace.name} (${originPlace.latitude.toFixed(3)}, ${originPlace.longitude.toFixed(3)})`,
        );
      });
    return () => {
      active = false;
    };
  }, [destinationPlace.name, originPlace.latitude, originPlace.longitude, originPlace.name]);

  useEffect(() => {
    let active = true;
    if (userId === undefined || kind !== 'unwell') return;
    void Promise.all([
      readMedicalId(userId, account === 'Maya').catch(() => DEFAULT_MEDICAL_ID),
      readAvatarChoice(userId).catch(() => null),
    ]).then(([med, choice]) => {
      if (!active) return;
      setMedicalId(med);
      setAvatarChoice(choice);
    });
    return () => {
      active = false;
    };
  }, [account, kind, userId]);

  const handleCopySpot = async () => {
    try {
      const value = hasExactGps
        ? `${spotLabel} (${spotCoord[1].toFixed(5)}, ${spotCoord[0].toFixed(5)})`
        : spotLabel;
      if (Platform.OS === 'web') {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(value);
        }
      } else if (requireOptionalNativeModule('ExpoClipboard')) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const Clipboard: typeof import('expo-clipboard') = require('expo-clipboard');
        await Clipboard.setStringAsync(value);
      }
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2200);
    } catch {
      // Ignore if clipboard unavailable.
    }
  };

  const handleShareSpot = async () => {
    if (syncBusy || sharedStatus) return;
    const tripLabel = activeTrip?.title || `${originPlace.name} to ${destinationPlace.name}`;
    const mapsPin = `https://www.google.com/maps/search/?api=1&query=${spotCoord[1].toFixed(5)},${spotCoord[0].toFixed(5)}`;
    const body = `${copy.messagePrefix} on ${tripLabel}. My spot: ${spotLabel}. ${mapsPin}`;
    const result = await postTripUpdate('eta_update', undefined, body);
    if (result.deliveredCount > 0) {
      setSharedStatus(`Spot shared with ${result.deliveredCount} · Posted in Inbox`);
    } else {
      setSharedStatus(`Spot recorded for ${audience.shortTitle}`);
    }
  };

  const openGarageSearch = () => {
    const term = kind === 'flat-tyre' ? 'tyre puncture repair near me' : 'car garage tow truck';
    const url = hasExactGps
      ? `https://www.google.com/maps/search/${encodeURIComponent(term)}/@${spotCoord[1]},${spotCoord[0]},13z`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${term} ${destinationPlace.name}`)}`;
    void Linking.openURL(url).catch(() => undefined);
  };

  const callNumber = (num: string) => {
    void Linking.openURL(`tel:${num}`).catch(() => undefined);
  };

  const svgMapFallback = (
    <Svg width="100%" height={240} viewBox="0 0 360 220" preserveAspectRatio="xMidYMid slice">
      <Rect width={360} height={220} fill={palette.mapBg} />
      <Path
        d="M-10 48H370M-10 118H370M-10 176H370M68-10v240M176-10v240M286-10v240"
        stroke="#FFFFFF"
        strokeWidth={6}
      />
      <Rect x={242} y={24} width={44} height={36} rx={10} fill="#DBE8D7" opacity={0.85} />
      <Rect x={294} y={132} width={46} height={34} rx={10} fill="#DBE8D7" opacity={0.85} />
      <Path
        d="M-10 162c65-14 96-52 162-56"
        fill="none"
        stroke={palette.accent}
        strokeWidth={5}
        strokeLinecap="round"
      />
      <Path
        d="M152 106c62-4 118-32 214-56"
        fill="none"
        stroke={palette.mapCasing}
        strokeWidth={5}
        strokeLinecap="round"
        strokeDasharray="2 10"
      />
      <Circle cx={152} cy={106} r={22} fill={palette.accent} opacity={0.14} />
      <Circle cx={152} cy={106} r={10} fill={palette.accent} stroke="#FFFFFF" strokeWidth={3.5} />
    </Svg>
  );

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <View style={styles.mapStage}>
        <TravelMapCanvas
          palette={palette}
          height={240}
          userLocation={spotCoord}
          routePoints={routePoints}
          bottomPadding={42}
          fallback={svgMapFallback}
        />

        <View style={styles.mapHeaderOverlay}>
          <TravelHeader
            modeTag={copy.tag}
            palette={palette}
            onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            onSos={() => router.push('/sos')}
          />
        </View>

        <View style={styles.spotBadgeWrap} pointerEvents="none">
          <View style={styles.spotBadge}>
            <TravelGlyph name="pin" tint={palette.accent} size={13} />
            <Text maxFontSizeMultiplier={1.12} style={styles.spotBadgeText}>Your spot</Text>
          </View>
        </View>
      </View>

      <View style={styles.sheet}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.titleBlock}>
            <Text maxFontSizeMultiplier={1.1} style={styles.headline}>{copy.title}</Text>
            <Quiet style={styles.lede}>{copy.subtitle}</Quiet>
          </View>

          <View style={[styles.spotCard, { backgroundColor: palette.mist }]}>
            <View style={styles.spotIconCircle}>
              <TravelGlyph name="pin" tint={palette.accent} size={18} />
            </View>
            <View style={styles.spotCopy}>
              <Text maxFontSizeMultiplier={1.12} style={styles.spotEyebrow}>Your spot, to read out</Text>
              <Text maxFontSizeMultiplier={1.2} style={styles.spotValue} numberOfLines={2}>
                {spotLabel}
              </Text>
            </View>
            <Pressable
              onPress={() => void handleCopySpot()}
              accessibilityRole="button"
              style={({ pressed }) => [styles.copyBtn, pressed && { opacity: 0.7 }]}
            >
              <Text maxFontSizeMultiplier={1.2} style={[styles.copyText, { color: palette.accent }]}>
                {copied ? 'Copied' : 'Copy'}
              </Text>
            </Pressable>
          </View>

          <Pressable
            onPress={() => {
              void handleShareSpot();
            }}
            accessibilityRole="button"
            disabled={syncBusy}
            style={({ pressed }) => [
              styles.shareBtn,
              { backgroundColor: sharedStatus ? '#16745D' : palette.accent },
              (pressed || syncBusy) && { opacity: 0.8 },
            ]}
          >
            <TravelGlyph name={sharedStatus ? 'check' : 'pin'} tint={color.white} size={17} />
            <Strong style={styles.shareBtnLabel}>
              {sharedStatus
                ? sharedStatus
                : syncBusy
                  ? 'Sharing spot…'
                  : audience.peopleCount > 0
                    ? `Share my spot with ${audience.shortTitle}`
                    : 'Record my current spot'}
            </Strong>
          </Pressable>

          <View style={styles.actionsPanel}>
            {kind === 'breakdown' || kind === 'flat-tyre' ? (
              <>
                <Pressable
                  onPress={() => callNumber('1033')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.actionRow, pressed && { opacity: 0.72 }]}
                >
                  <View style={[styles.actionIcon, { backgroundColor: palette.mist }]}>
                    <TravelGlyph name="phone" tint={palette.mistInk} size={17} />
                  </View>
                  <View style={styles.actionCopy}>
                    <Strong style={styles.actionTitle}>Highway helpline</Strong>
                    <Quiet style={styles.actionSub}>1033 · NHAI emergency assist</Quiet>
                  </View>
                  <View style={styles.trailingCircle}>
                    <TravelGlyph name="phone" tint={color.ink} size={15} />
                  </View>
                </Pressable>

                <Pressable
                  onPress={openGarageSearch}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.actionRow, styles.lastRow, pressed && { opacity: 0.72 }]}
                >
                  <View style={[styles.actionIcon, { backgroundColor: palette.mist }]}>
                    <TravelGlyph name={copy.primaryGlyph} tint={palette.mistInk} size={17} />
                  </View>
                  <View style={styles.actionCopy}>
                    <Strong style={styles.actionTitle}>
                      {kind === 'flat-tyre' ? 'Tyre shop or tow nearby' : 'Garage or tow nearby'}
                    </Strong>
                    <Quiet style={styles.actionSub}>Open live search on Maps</Quiet>
                  </View>
                  <View style={styles.trailingCircle}>
                    <Icon name="chevron-forward" tint={color.ink} size={15} />
                  </View>
                </Pressable>
              </>
            ) : kind === 'unwell' ? (
              <>
                <Pressable
                  onPress={() => setMedicalOpen(true)}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.actionRow, pressed && { opacity: 0.72 }]}
                >
                  <View style={[styles.actionIcon, { backgroundColor: '#FAE9E5' }]}>
                    <Icon name="person-circle-outline" tint="#AE301D" size={19} />
                  </View>
                  <View style={styles.actionCopy}>
                    <Strong style={styles.actionTitle}>Show Medical ID</Strong>
                    <Quiet style={styles.actionSub}>{medicalIdSummaryLine(medicalId)}</Quiet>
                  </View>
                  <View style={styles.trailingCircle}>
                    <Icon name="chevron-forward" tint={color.ink} size={15} />
                  </View>
                </Pressable>

                <Pressable
                  onPress={() => callNumber('108')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.actionRow, pressed && { opacity: 0.72 }]}
                >
                  <View style={[styles.actionIcon, { backgroundColor: palette.mist }]}>
                    <TravelGlyph name="medical" tint={palette.mistInk} size={16} />
                  </View>
                  <View style={styles.actionCopy}>
                    <Strong style={styles.actionTitle}>Ambulance</Strong>
                    <Quiet style={styles.actionSub}>108 · Call emergency medical</Quiet>
                  </View>
                  <View style={styles.trailingCircle}>
                    <TravelGlyph name="phone" tint={color.ink} size={15} />
                  </View>
                </Pressable>

                <Pressable
                  onPress={() => router.push({ pathname: '/travel-nearby', params: { category: 'medical' } })}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.actionRow, styles.lastRow, pressed && { opacity: 0.72 }]}
                >
                  <View style={[styles.actionIcon, { backgroundColor: palette.mist }]}>
                    <TravelGlyph name="pin" tint={palette.mistInk} size={17} />
                  </View>
                  <View style={styles.actionCopy}>
                    <Strong style={styles.actionTitle}>Hospital or pharmacy nearby</Strong>
                    <Quiet style={styles.actionSub}>View closest medical stops</Quiet>
                  </View>
                  <View style={styles.trailingCircle}>
                    <Icon name="chevron-forward" tint={color.ink} size={15} />
                  </View>
                </Pressable>
              </>
            ) : (
              <>
                <Pressable
                  onPress={() => router.navigate('/inbox')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.actionRow, pressed && { opacity: 0.72 }]}
                >
                  <View style={[styles.actionIcon, { backgroundColor: palette.mist }]}>
                    <Icon name="message-outline" tint={palette.mistInk} size={17} />
                  </View>
                  <View style={styles.actionCopy}>
                    <Strong style={styles.actionTitle}>Message your people</Strong>
                    <Quiet style={styles.actionSub}>Open Inbox chat with {audience.shortTitle}</Quiet>
                  </View>
                  <View style={styles.trailingCircle}>
                    <Icon name="chevron-forward" tint={color.ink} size={15} />
                  </View>
                </Pressable>

                <Pressable
                  onPress={() => router.push({ pathname: '/travel-nearby', params: { category: 'all' } })}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.actionRow, pressed && { opacity: 0.72 }]}
                >
                  <View style={[styles.actionIcon, { backgroundColor: palette.mist }]}>
                    <TravelGlyph name="pin" tint={palette.mistInk} size={17} />
                  </View>
                  <View style={styles.actionCopy}>
                    <Strong style={styles.actionTitle}>Find a safe place nearby</Strong>
                    <Quiet style={styles.actionSub}>Cafés, fuel stops &amp; open places</Quiet>
                  </View>
                  <View style={styles.trailingCircle}>
                    <Icon name="chevron-forward" tint={color.ink} size={15} />
                  </View>
                </Pressable>

                <Pressable
                  onPress={() => callNumber('112')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.actionRow, styles.lastRow, pressed && { opacity: 0.72 }]}
                >
                  <View style={[styles.actionIcon, { backgroundColor: palette.mist }]}>
                    <TravelGlyph name="phone" tint={palette.mistInk} size={17} />
                  </View>
                  <View style={styles.actionCopy}>
                    <Strong style={styles.actionTitle}>National emergency</Strong>
                    <Quiet style={styles.actionSub}>112 · Police, ambulance &amp; fire</Quiet>
                  </View>
                  <View style={styles.trailingCircle}>
                    <TravelGlyph name="phone" tint={color.ink} size={15} />
                  </View>
                </Pressable>
              </>
            )}
          </View>

          <Quiet style={styles.privacyFooter}>
            {audience.peopleCount > 0
              ? `${audience.shortTitle} see this spot, not your whole trip.`
              : 'Your location stays on this device unless you choose to share it.'}
          </Quiet>
        </ScrollView>
      </View>

      <Modal visible={medicalOpen} animationType="slide" onRequestClose={() => setMedicalOpen(false)}>
        <MedicalIDCard
          fullName={[data?.me.first_name, data?.me.last_name].filter(Boolean).join(' ') || 'Halo user'}
          phoneNumber={data?.me.phone_number || undefined}
          portrait={avatarChoice ?? undefined}
          medicalId={medicalId}
          contacts={data?.emergencyContacts ?? []}
          onClose={() => setMedicalOpen(false)}
          onEditProfile={() => {
            setMedicalOpen(false);
            router.navigate('/account');
          }}
        />
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  mapStage: {
    height: s(240),
    position: 'relative',
    backgroundColor: '#EFEAF6',
  },
  mapHeaderOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  spotBadgeWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 42,
    alignItems: 'center',
  },
  spotBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    paddingHorizontal: s(11),
    paddingVertical: s(5),
    borderRadius: 999,
    backgroundColor: 'rgba(255, 252, 250, 0.96)',
    borderWidth: 1,
    borderColor: color.line,
    boxShadow: '0 4px 12px rgba(48, 19, 51, 0.08)',
  },
  spotBadgeText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11.5),
    color: color.ink,
  },
  sheet: {
    flex: 1,
    marginTop: s(-24),
    backgroundColor: color.paper,
    borderTopLeftRadius: s(28),
    borderTopRightRadius: s(28),
    borderTopWidth: 1,
    borderColor: 'rgba(231, 220, 232, 0.9)',
    overflow: 'hidden',
  },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: s(22),
    paddingTop: s(22),
    paddingBottom: s(24),
    gap: s(14),
  },
  titleBlock: { gap: s(4) },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(31),
    lineHeight: sf(35),
    letterSpacing: -0.9,
    color: color.ink,
  },
  lede: {
    fontSize: sf(14.5),
    lineHeight: sf(20),
  },
  spotCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(11),
    borderRadius: s(17),
    paddingHorizontal: s(14),
    paddingVertical: s(13),
  },
  spotIconCircle: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    backgroundColor: 'rgba(255,255,255,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  spotCopy: { flex: 1, minWidth: 0, gap: 2 },
  spotEyebrow: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12),
    color: color.muted,
  },
  spotValue: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(14),
    lineHeight: sf(19),
    color: color.ink,
  },
  copyBtn: {
    minHeight: s(40),
    paddingHorizontal: s(10),
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(13.5),
  },
  shareBtn: {
    minHeight: s(54),
    borderRadius: s(16),
    paddingHorizontal: s(16),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(9),
    boxShadow: '0 10px 22px rgba(48, 19, 51, 0.14)',
  },
  shareBtnLabel: {
    color: color.white,
    fontSize: sf(15),
    flexShrink: 1,
  },
  actionsPanel: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(18),
    paddingHorizontal: s(14),
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    paddingVertical: s(13),
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  lastRow: { borderBottomWidth: 0 },
  actionIcon: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCopy: { flex: 1, minWidth: 0, gap: 1 },
  actionTitle: { fontSize: sf(14.5) },
  actionSub: { fontSize: sf(12.5), lineHeight: sf(17) },
  trailingCircle: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  privacyFooter: {
    fontSize: sf(12.5),
    lineHeight: sf(18),
    marginTop: 2,
  },
});
