import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useMemo, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { trackEvent } from '../analytics';
import type { TravelPostcardPayload } from '../api';
import {
  compressImageWeb,
  isSupportedRasterDataUrl,
  normalizePostcardImage,
} from '../postcard-image';
import { CHRISTMAS_PALETTE, useSeasonalTheme } from '../seasonal-theme';
import { WinterPostcardStamp } from './ChristmasDecor';
import { TravelAudienceSheet } from './TravelAudienceSheet';
import { TravelGlyph, TravelPrimaryButton } from './TravelChrome';
import { AvatarStack, Icon, Notice, Quiet, Strong, color } from './ui';
import { getCallWindowStatus } from '../country-packs';
import { eligibleCircles } from '../saved-journeys';
import { useSession } from '../session';
import { TRAVEL_PALETTES, useTravelAudience, useTravelMode } from '../travel-mode';

import { s, sf } from '../layout';
function getMomentsForHour(hour24: number): string[] {
  if (hour24 >= 5 && hour24 < 12) {
    return ['Slow morning', 'Heading out', 'At breakfast', 'All good'];
  }
  if (hour24 >= 12 && hour24 < 18) {
    return ['Out exploring', 'Grabbing food', 'Taking a break', 'All good'];
  }
  return ['Back at my stay', 'At dinner', 'Winding down', 'All good'];
}

function customMomentsKey(userId: number) {
  return `halo.postcard-custom-moments.${userId}`;
}

async function readCustomMoments(userId: number): Promise<string[]> {
  try {
    const raw =
      Platform.OS === 'web'
        ? globalThis.localStorage?.getItem(customMomentsKey(userId))
        : await SecureStore.getItemAsync(customMomentsKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

async function writeCustomMoments(userId: number, items: string[]): Promise<void> {
  const payload = JSON.stringify(items.slice(0, 12));
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(customMomentsKey(userId), payload);
  else await SecureStore.setItemAsync(customMomentsKey(userId), payload).catch(() => undefined);
}

export function TravelPostcardSheet({
  visible,
  onClose,
  onSent,
  mode = 'travel',
  defaultArea,
  defaultCircleId,
}: {
  visible: boolean;
  onClose: () => void;
  onSent?: () => void;
  mode?: 'daily' | 'travel';
  defaultArea?: string;
  defaultCircleId?: string;
}) {
  const { api, data } = useSession();
  const seasonal = useSeasonalTheme();
  const userId = data?.me.id;
  const {
    palette: travelPalette,
    tripScope,
    destinationPlace,
    stayPlace,
    homeTimezone,
    destinationTimezone,
    postTripUpdate,
    syncBusy,
  } = useTravelMode();
  const palette = useMemo(() => {
    if (mode !== 'daily') return travelPalette;
    if (!seasonal.isChristmas) return TRAVEL_PALETTES.violet;
    return {
      ...TRAVEL_PALETTES.violet,
      accent: seasonal.accent,
      mist: seasonal.accentSoft,
      mistInk: seasonal.accentText,
    };
  }, [mode, seasonal.accent, seasonal.accentSoft, seasonal.accentText, seasonal.isChristmas, travelPalette]);
  const { audience } = useTravelAudience();

  const localNow = useMemo(() => {
    const now = new Date();
    const status = getCallWindowStatus(homeTimezone, destinationTimezone, now);
    let hour = now.getHours();
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: destinationTimezone,
        hour: '2-digit',
        hour12: false,
      }).formatToParts(now);
      hour = Number(parts.find(p => p.type === 'hour')?.value ?? hour) % 24;
    } catch {
      // Fallback to device hour.
    }
    return { timeLabel: status.localTime, hour };
  }, [destinationTimezone, homeTimezone]);

  const builtInMoments = useMemo(() => {
    const base = getMomentsForHour(localNow.hour);
    return seasonal.isChristmas ? ['Merry Christmas', 'Warm & home', 'Cozy night in', ...base] : base;
  }, [localNow.hour, seasonal.isChristmas]);
  const winterFrame = seasonal.isChristmas;
  const [customMoments, setCustomMoments] = useState<string[]>([]);
  const [moment, setMoment] = useState<string>(builtInMoments[0]);
  const [note, setNote] = useState('');
  const [includeArea, setIncludeArea] = useState(false);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [audienceOpen, setAudienceOpen] = useState(false);
  const [audienceEdited, setAudienceEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setAudienceEdited(false);
    }
  }, [visible, defaultCircleId]);

  const preferredCircle = useMemo(() => {
    if (audienceEdited || !defaultCircleId || !data) return null;
    const eligible = eligibleCircles(data.circles, data.me.id);
    return eligible.find(c => c.id === defaultCircleId) ?? null;
  }, [audienceEdited, data, defaultCircleId]);

  const displayedAudience = useMemo(() => {
    if (!preferredCircle || !data) return audience;
    const memberNames = preferredCircle.members
      .filter(m => m.user_id !== data.me.id)
      .map(m => m.name.trim() || 'Circle member');
    const peopleCount = memberNames.length;
    return {
      ...audience,
      title: preferredCircle.name,
      names: memberNames,
      peopleCount,
      countLabel: `${peopleCount} ${peopleCount === 1 ? 'person' : 'people'}`,
      selectedCircleIds: [preferredCircle.id],
    };
  }, [audience, data, preferredCircle]);

  useEffect(() => {
    let active = true;
    if (userId === undefined) return;
    void readCustomMoments(userId).then(items => {
      if (active) setCustomMoments(items);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  const cleanMoment = moment.trim();
  const allPresets = useMemo(
    () => [...new Set([...customMoments, ...builtInMoments])],
    [builtInMoments, customMoments],
  );
  const canSaveCustomMoment =
    cleanMoment.length >= 2 &&
    !allPresets.some(item => item.toLowerCase() === cleanMoment.toLowerCase());

  const areaLabel = defaultArea !== undefined
    ? defaultArea.trim()
    : mode === 'daily'
      ? ''
      : cleanMoment.toLowerCase().includes('stay')
        ? stayPlace.name
        : destinationPlace.name;
  const senderName = data?.me.first_name || 'You';
  const timeChip = tripScope === 'abroad' ? `${localNow.timeLabel} local` : localNow.timeLabel;

  const handleSaveCustomMoment = async () => {
    if (!canSaveCustomMoment || userId === undefined) return;
    const next = [cleanMoment, ...customMoments].slice(0, 8);
    setCustomMoments(next);
    await writeCustomMoments(userId, next);
  };

  const handleRemoveCustomMoment = async (value: string) => {
    if (userId === undefined) return;
    const next = customMoments.filter(item => item !== value);
    setCustomMoments(next);
    await writeCustomMoments(userId, next);
  };

  const handlePickPhoto = async (source: 'library' | 'camera' = 'library') => {
    setError(null);
    try {
      if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExponentImagePicker')) {
        setError('Photo picker isn’t available on this build yet.');
        return;
      }
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ImagePicker: typeof import('expo-image-picker') = require('expo-image-picker');
      const perm = source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setError(
          source === 'camera'
            ? 'Allow camera access to take a postcard photo.'
            : 'Allow photo access to attach a snapshot.',
        );
        return;
      }
      const options = {
        mediaTypes: ['images'] as ('images')[],
        allowsEditing: true,
        aspect: [4, 3] as [number, number],
        quality: Platform.OS === 'web' ? 0.8 : 0.25,
        base64: true,
      };
      const picked = source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      const mime = asset.mimeType && asset.mimeType.startsWith('image/') ? asset.mimeType : 'image/jpeg';
      let dataUrl = asset.base64 ? `data:${mime};base64,${asset.base64}` : asset.uri;
      dataUrl = normalizePostcardImage(dataUrl);
      if (Platform.OS === 'web' && dataUrl) {
        dataUrl = await compressImageWeb(dataUrl, 960, 0.68);
      }
      if (!dataUrl || !isSupportedRasterDataUrl(dataUrl)) {
        setError('Choose a JPEG, PNG or WebP photo.');
        return;
      }
      if (dataUrl.length > 1_950_000) {
        setError('That photo is still very large. Try cropping it closer or picking another photo.');
        return;
      }
      setPhotoDataUrl(dataUrl);
    } catch {
      setError('Could not open photo picker right now.');
    }
  };

  const handleSend = async () => {
    if (syncBusy) return;
    const headline = cleanMoment || builtInMoments[0];
    setError(null);
    const trimmedNote = note.trim();
    const postcard: TravelPostcardPayload = {
      moment: headline,
      area: includeArea ? areaLabel : '',
      local_time: timeChip,
      note: trimmedNote,
      photo_data_url: photoDataUrl ?? '',
    };
    const headerParts = [includeArea ? areaLabel : null, timeChip].filter(Boolean).join(' · ');
    const summaryLine = trimmedNote ? `${headline} — ${trimmedNote}` : headline;
    const readableBody = headerParts ? `${headerParts}: ${summaryLine}` : summaryLine;

    let sent = false;
    if (mode !== 'daily') {
      const result = await postTripUpdate('postcard', undefined, readableBody, postcard);
      sent = result.deliveredCount > 0 || result.postedThreads.length > 0;
    }
    if (!sent && api && data) {
      const eligible = eligibleCircles(data.circles, data.me.id);
      const selectedCircleIds = displayedAudience.selectedCircleIds.filter(id => eligible.some(c => c.id === id));
      const targetCircleIds = selectedCircleIds.length
        ? selectedCircleIds
        : eligible[0]
          ? [eligible[0].id]
          : [];
      const media = photoDataUrl ? { kind: 'photo' as const, data_url: photoDataUrl } : undefined;
      for (const circleId of targetCircleIds) {
        try {
          await api.sendMessage(`circle:${circleId}`, readableBody, false, media);
          sent = true;
        } catch {
          // Try remaining threads before showing error.
        }
      }
    }
    if (!sent) {
      setError('Couldn’t send right now. Check your connection or add someone to a circle first.');
      return;
    }
    trackEvent('postcard_sent', { mode, has_photo: Boolean(photoDataUrl) });
    setNote('');
    setPhotoDataUrl(null);
    onSent?.();
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>
                {winterFrame ? "WINTER '26 POSTCARD" : 'DAILY POSTCARD'}
              </Text>
              <Text maxFontSizeMultiplier={1.1} style={styles.headline}>Send a moment.</Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityLabel="Close postcard"
              style={styles.closeBtn}
            >
              <Icon name="close-circle-outline" tint={color.ink} size={20} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Hero Postcard — edit directly on the card */}
            <View style={[styles.postcard, winterFrame && styles.postcardWinterOuter]}>
              <View style={winterFrame ? styles.postcardWinterInner : undefined}>
                {photoDataUrl ? (
                  <View style={[styles.photoWrap, winterFrame && styles.photoWrapWinter]}>
                    <Image
                      source={{ uri: photoDataUrl }}
                      style={[styles.photo, winterFrame && styles.photoWinter]}
                      resizeMode="cover"
                    />
                    <View style={styles.photoOverlayRow}>
                      <View style={styles.photoOverlayGroup}>
                        <Pressable
                          onPress={() => void handlePickPhoto('camera')}
                          accessibilityRole="button"
                          style={styles.photoPill}
                        >
                          <TravelGlyph name="camera" tint={color.ink} size={13} />
                          <Text maxFontSizeMultiplier={1.12} style={styles.photoPillText}>Camera</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => void handlePickPhoto('library')}
                          accessibilityRole="button"
                          style={styles.photoPill}
                        >
                          <Icon name="image-outline" tint={color.ink} size={13} />
                          <Text maxFontSizeMultiplier={1.12} style={styles.photoPillText}>Library</Text>
                        </Pressable>
                      </View>
                      <Pressable
                        onPress={() => setPhotoDataUrl(null)}
                        accessibilityLabel="Remove photo"
                        style={styles.photoRemoveBtn}
                      >
                        <Icon name="close-circle-outline" tint={color.white} size={17} />
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View
                    style={[
                      styles.photoEmpty,
                      { backgroundColor: winterFrame ? '#F8F2E7' : palette.softBg },
                      winterFrame && styles.photoEmptyWinter,
                    ]}
                  >
                    <Pressable
                      onPress={() => void handlePickPhoto('library')}
                      accessibilityRole="button"
                      accessibilityLabel="Add a snapshot from your photo library"
                      style={({ pressed }) => [styles.photoEmptyHeader, pressed && { opacity: 0.72 }]}
                    >
                      <View
                        style={[
                          styles.photoIconCircle,
                          { backgroundColor: winterFrame ? CHRISTMAS_PALETTE.goldSoft : palette.mist },
                        ]}
                      >
                        <TravelGlyph
                          name="camera"
                          tint={winterFrame ? CHRISTMAS_PALETTE.goldInk : palette.mistInk}
                          size={20}
                        />
                      </View>
                      <View style={styles.photoEmptyCopy}>
                        <Text maxFontSizeMultiplier={1.1} style={[styles.photoEmptyTitle, { color: color.ink }]}>
                          Add a snapshot
                        </Text>
                        <Text maxFontSizeMultiplier={1.2} style={styles.photoEmptySub}>Optional · one calm photo</Text>
                      </View>
                    </Pressable>
                    <View style={styles.photoSourceRow}>
                      <Pressable
                        onPress={() => void handlePickPhoto('camera')}
                        accessibilityRole="button"
                        style={({ pressed }) => [
                          styles.photoSourceBtn,
                          { borderColor: winterFrame ? '#DFC487' : palette.dashBorder },
                          pressed && { opacity: 0.78 },
                        ]}
                      >
                        <TravelGlyph
                          name="camera"
                          tint={winterFrame ? '#9B7526' : palette.mistInk}
                          size={15}
                        />
                        <Text maxFontSizeMultiplier={1.2}
                          style={[
                            styles.photoSourceText,
                            { color: winterFrame ? '#7E5D1A' : palette.mistInk },
                          ]}>
                          Take photo
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => void handlePickPhoto('library')}
                        accessibilityRole="button"
                        style={({ pressed }) => [
                          styles.photoSourceBtn,
                          { borderColor: winterFrame ? '#DFC487' : palette.dashBorder },
                          pressed && { opacity: 0.78 },
                        ]}
                      >
                        <Icon
                          name="image-outline"
                          tint={winterFrame ? '#9B7526' : palette.mistInk}
                          size={15}
                        />
                        <Text maxFontSizeMultiplier={1.2}
                          style={[
                            styles.photoSourceText,
                            { color: winterFrame ? '#7E5D1A' : palette.mistInk },
                          ]}>
                          Library
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                )}

                <View style={[styles.postcardBody, winterFrame && styles.postcardBodyWinter]}>
                  {winterFrame ? (
                    <View style={styles.winterTopRow}>
                      <View style={styles.winterMetaCol}>
                        <Text maxFontSizeMultiplier={1.2} style={[styles.stampText, styles.stampTextWinter]} numberOfLines={1}>
                          {senderName.toUpperCase()} · {timeChip.toUpperCase()}
                        </Text>
                        {areaLabel ? (
                          <Pressable
                            onPress={() => setIncludeArea(prev => !prev)}
                            accessibilityRole="switch"
                            accessibilityState={{ checked: includeArea }}
                            style={[
                              styles.areaPill,
                              styles.areaPillWinter,
                              includeArea ? { backgroundColor: palette.mist } : styles.areaPillOff,
                            ]}
                          >
                            <TravelGlyph
                              name="pin"
                              tint={includeArea ? palette.mistInk : color.muted}
                              size={11}
                            />
                            <Text maxFontSizeMultiplier={1.12}
                              numberOfLines={1}
                              style={[
                                styles.areaPillText,
                                { color: includeArea ? palette.mistInk : color.muted },
                              ]}>
                              {includeArea ? areaLabel : 'Area hidden'}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                      <WinterPostcardStamp size={46} style={styles.winterStampComposer} />
                    </View>
                  ) : (
                    <View style={styles.stampRow}>
                      <Text maxFontSizeMultiplier={1.2} style={styles.stampText} numberOfLines={1}>
                        {senderName.toUpperCase()} · {timeChip.toUpperCase()}
                      </Text>
                      {areaLabel ? (
                        <Pressable
                          onPress={() => setIncludeArea(prev => !prev)}
                          accessibilityRole="switch"
                          accessibilityState={{ checked: includeArea }}
                          style={[
                            styles.areaPill,
                            includeArea ? { backgroundColor: palette.mist } : styles.areaPillOff,
                          ]}
                        >
                          <TravelGlyph
                            name="pin"
                            tint={includeArea ? palette.mistInk : color.muted}
                            size={11}
                          />
                          <Text maxFontSizeMultiplier={1.12}
                            numberOfLines={1}
                            style={[
                              styles.areaPillText,
                              { color: includeArea ? palette.mistInk : color.muted },
                            ]}>
                            {includeArea ? areaLabel : 'Area hidden'}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  )}

                  <View
                    style={[
                      styles.momentInputRow,
                      winterFrame && { borderColor: 'rgba(223, 196, 135, 0.55)' },
                    ]}
                  >
                    <TextInput
                      value={moment}
                      onChangeText={setMoment}
                      placeholder="Write your own moment…"
                      placeholderTextColor="#B6A8BA"
                      style={styles.momentInput}
                      maxLength={60}
                    />
                    <Icon name="pencil-outline" tint={winterFrame ? '#9B7526' : color.muted} size={14} />
                  </View>

                  <TextInput
                    value={note}
                    onChangeText={setNote}
                    placeholder="Add a short line (optional)…"
                    placeholderTextColor="#A999AE"
                    style={styles.noteInput}
                    multiline
                    maxLength={220}
                  />
                </View>
              </View>
            </View>

            {/* Quick Moments + Save custom */}
            <View style={styles.section}>
              <View style={styles.sectionHead}>
                <Text maxFontSizeMultiplier={1.12} style={styles.sectionLabel}>QUICK MOMENTS</Text>
                {canSaveCustomMoment ? (
                  <Pressable
                    onPress={() => void handleSaveCustomMoment()}
                    accessibilityRole="button"
                  >
                    <Text maxFontSizeMultiplier={1.2} style={[styles.saveLink, { color: palette.accent }]}>
                      + Save “{cleanMoment.slice(0, 18)}{cleanMoment.length > 18 ? '…' : ''}”
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {allPresets.map(item => {
                  const active = cleanMoment === item;
                  const isCustom = customMoments.includes(item);
                  return (
                    <View
                      key={item}
                      style={[
                        styles.chip,
                        active && { backgroundColor: palette.accent, borderColor: palette.accent },
                      ]}
                    >
                      <Pressable
                        onPress={() => setMoment(item)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                      >
                        <Text maxFontSizeMultiplier={1.12} style={[styles.chipText, active && { color: color.white }]}>
                          {item}
                        </Text>
                      </Pressable>
                      {isCustom ? (
                        <Pressable
                          onPress={() => void handleRemoveCustomMoment(item)}
                          accessibilityLabel={`Remove saved moment ${item}`}
                          style={styles.chipRemove}
                        >
                          <Text maxFontSizeMultiplier={1.12} style={[styles.chipRemoveText, active && { color: color.white }]}>
                            ×
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  );
                })}
              </ScrollView>
            </View>

            {/* Audience selector — reuses TravelAudienceSheet */}
            <Pressable
              onPress={() => {
                setAudienceEdited(true);
                setAudienceOpen(true);
              }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.audienceCard, pressed && { opacity: 0.78 }]}
            >
              {displayedAudience.names.length > 0 ? (
                <AvatarStack names={displayedAudience.names} size={32} />
              ) : (
                <View style={[styles.audienceIcon, { backgroundColor: palette.mist }]}>
                  <Icon name="people-outline" tint={palette.mistInk} size={17} />
                </View>
              )}
              <View style={styles.audienceCopy}>
                <Strong style={{ fontSize: 14.5 }}>{displayedAudience.title}</Strong>
                <Quiet style={{ fontSize: 12.5 }}>
                  {displayedAudience.peopleCount > 0
                    ? `Sharing in Inbox · ${displayedAudience.countLabel}`
                    : 'Choose who receives this postcard'}
                </Quiet>
              </View>
              <View style={[styles.editPill, { backgroundColor: palette.mist }]}>
                <Text maxFontSizeMultiplier={1.2} style={[styles.editText, { color: palette.mistInk }]}>EDIT</Text>
              </View>
            </Pressable>

            <Notice text={error} />
          </ScrollView>

          <View style={styles.footer}>
            <TravelPrimaryButton
              label={syncBusy ? 'Sending…' : 'Send postcard'}
              palette={palette}
              onPress={() => void handleSend()}
            />
          </View>
        </KeyboardAvoidingView>

        {audienceOpen ? (
          <TravelAudienceSheet visible onClose={() => setAudienceOpen(false)} />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: s(22),
    paddingTop: s(14),
    paddingBottom: s(6),
    gap: s(12),
  },
  headerCopy: { flex: 1, gap: s(3) },
  eyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.2,
    color: color.muted,
  },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(32),
    lineHeight: sf(36),
    letterSpacing: -0.9,
    color: color.ink,
  },
  closeBtn: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: s(22),
    paddingTop: s(8),
    paddingBottom: s(24),
    gap: s(16),
  },
  postcard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(24),
    overflow: 'hidden',
    boxShadow: '0 14px 28px rgba(48, 19, 51, 0.08)',
  },
  postcardWinterOuter: {
    backgroundColor: '#FCF7EE',
    borderColor: '#E5CFA0',
    padding: s(9),
    borderRadius: s(26),
    boxShadow: '0 16px 34px rgba(84, 58, 24, 0.11)',
  },
  postcardWinterInner: {
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: 'rgba(200, 155, 60, 0.42)',
    backgroundColor: '#FFFDFA',
    overflow: 'hidden',
  },
  photoWrap: { position: 'relative' },
  photoWrapWinter: { padding: s(8), paddingBottom: 0 },
  photo: {
    width: '100%',
    height: s(196),
    backgroundColor: '#EFEAF6',
  },
  photoWinter: {
    borderRadius: s(12),
    height: s(186),
  },
  photoEmptyWinter: {
    borderBottomColor: 'rgba(223, 196, 135, 0.5)',
  },
  postcardBodyWinter: {
    paddingTop: s(14),
    paddingHorizontal: s(16),
    paddingBottom: s(16),
    gap: s(10),
  },
  winterTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: s(14),
    minHeight: s(48),
  },
  winterMetaCol: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
    gap: s(7),
    paddingTop: 2,
  },
  stampTextWinter: {
    flex: 0,
    color: '#9B7526',
  },
  areaPillWinter: {
    alignSelf: 'flex-start',
  },
  winterStampComposer: {
    marginRight: s(-4),
    marginTop: -2,
    flexShrink: 0,
  },
  photoOverlayRow: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  photoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(12),
    paddingVertical: s(7),
    borderRadius: 999,
    backgroundColor: 'rgba(255, 252, 250, 0.94)',
  },
  photoPillText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12),
    color: color.ink,
  },
  photoRemoveBtn: {
    width: s(32),
    height: s(32),
    borderRadius: s(16),
    backgroundColor: 'rgba(30, 18, 34, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoEmpty: {
    paddingHorizontal: s(18),
    paddingTop: s(24),
    paddingBottom: s(18),
    gap: s(16),
    borderBottomWidth: 1,
    borderColor: 'rgba(231, 220, 232, 0.75)',
  },
  photoEmptyHeader: {
    alignItems: 'center',
    gap: s(8),
  },
  photoEmptyCopy: {
    alignItems: 'center',
    gap: 2,
  },
  photoIconCircle: {
    width: s(46),
    height: s(46),
    borderRadius: s(23),
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoEmptyTitle: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(14.5),
    lineHeight: sf(19),
  },
  photoEmptySub: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(12.5),
    lineHeight: sf(17),
    color: color.muted,
  },
  photoOverlayGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
  },
  photoSourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
  },
  photoSourceBtn: {
    flex: 1,
    minHeight: s(42),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(7),
    paddingHorizontal: s(14),
    borderRadius: s(13),
    borderWidth: 1,
    backgroundColor: '#FFFFFF',
  },
  photoSourceText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(13),
  },
  postcardBody: {
    paddingHorizontal: s(18),
    paddingTop: s(14),
    paddingBottom: s(18),
    gap: s(8),
  },
  stampRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(10),
  },
  stampText: {
    flex: 1,
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    letterSpacing: 0.9,
    color: color.muted,
  },
  areaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
    paddingHorizontal: s(9),
    paddingVertical: s(4),
    borderRadius: 999,
    maxWidth: s(160),
  },
  areaPillOff: {
    backgroundColor: color.paper,
    borderWidth: 1,
    borderColor: color.line,
  },
  areaPillText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
  },
  momentInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    borderBottomWidth: 1,
    borderColor: 'rgba(231, 220, 232, 0.7)',
    paddingBottom: s(6),
  },
  momentInput: {
    flex: 1,
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(25),
    lineHeight: sf(30),
    letterSpacing: -0.5,
    color: color.ink,
    paddingVertical: 2,
  },
  noteInput: {
    minHeight: s(46),
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(14.5),
    lineHeight: sf(20),
    color: color.ink,
    paddingTop: 2,
    textAlignVertical: 'top',
  },
  section: { gap: s(8) },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(10),
  },
  sectionLabel: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    letterSpacing: 1,
    color: color.muted,
  },
  saveLink: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(12),
  },
  chipRow: {
    gap: s(8),
    paddingVertical: 2,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(13),
    paddingVertical: s(8),
    borderRadius: 999,
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
  },
  chipText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(13),
    color: color.ink,
  },
  chipRemove: {
    paddingLeft: 2,
  },
  chipRemoveText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(14),
    lineHeight: sf(16),
    color: color.muted,
  },
  audienceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(18),
    paddingHorizontal: s(14),
    paddingVertical: s(13),
  },
  audienceIcon: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    alignItems: 'center',
    justifyContent: 'center',
  },
  audienceCopy: { flex: 1, minWidth: 0, gap: 1 },
  editPill: {
    paddingHorizontal: s(10),
    paddingVertical: s(5),
    borderRadius: 999,
  },
  editText: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(10.5),
    letterSpacing: 0.6,
  },
  footer: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(14),
    borderTopWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
  },
});
