import { trackEvent } from '../analytics';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { hapticStart, hapticTap } from '../haptics';
import {
  shareTripContent,
  tripSharePreview,
  type ShareableJourney,
} from '../journey-share';
import { s, sf } from '../layout';
import {
  isLinkSharingActive,
  LocationSettingsError,
  startLinkSharing,
  stopLinkSharing,
} from '../live-location';
import { useSeasonalTheme } from '../seasonal-theme';
import { errorMessage, useSession } from '../session';
import { Button, color, Copy, Icon, Notice, Quiet, Strong } from './ui';

const ink = '#21193D';

export function ScreenshotShareSheet({
  visible,
  trip,
  mode = 'screenshot',
  onClose,
}: {
  visible: boolean;
  trip: ShareableJourney;
  mode?: 'screenshot' | 'link';
  onClose: () => void;
}) {
  const { api, account } = useSession();
  const seasonal = useSeasonalTheme();
  const { bottom } = useSafeAreaInsets();
  const [busyMode, setBusyMode] = useState<'link' | 'details' | 'open' | 'copy' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsSettings, setNeedsSettings] = useState(false);
  const [linkOnlyTripId, setLinkOnlyTripId] = useState<string | null>(null);
  const [locationOverride, setLocationOverride] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canCreateLink = Boolean(api && trip.status !== 'arrived' && trip.status !== 'cancelled');
  const canToggleLocation = canCreateLink && !trip.is_checkin;
  const defaultIncludeLocation = Boolean(trip.include_location) || linkOnlyTripId === trip.id;
  const effectiveIncludeLocation = canToggleLocation && (locationOverride ?? defaultIncludeLocation);

  useEffect(() => () => {
    if (copyTimer.current) clearTimeout(copyTimer.current);
  }, []);

  useEffect(() => {
    if (!visible || !canToggleLocation || trip.include_location) return;
    let active = true;
    void isLinkSharingActive(trip.id)
      .then(running => {
        if (active) setLinkOnlyTripId(running ? trip.id : null);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [canToggleLocation, trip.id, trip.include_location, visible]);

  const closeSheet = () => {
    if (copyTimer.current) {
      clearTimeout(copyTimer.current);
      copyTimer.current = null;
    }
    setBusyMode(null);
    setError(null);
    setNeedsSettings(false);
    setLocationOverride(null);
    setCopied(false);
    onClose();
  };

  const effectiveTrip: ShareableJourney = { ...trip, include_location: effectiveIncludeLocation };
  const preview = tripSharePreview(effectiveTrip);
  const source = mode === 'link' ? 'live_journey' : 'screenshot_sheet';
  const summaryLine = preview.detail ? `${preview.timing} · ${preview.detail}` : preview.timing;

  const prepareShareLink = async (): Promise<string | null> => {
    if (!api) return null;
    const { share_url } = await api.createShareLink(trip.id, effectiveIncludeLocation);
    if (effectiveIncludeLocation && !trip.include_location) {
      try {
        if (!account) throw new Error('Sign in again to share live location.');
        const detail = await api.journey(trip.id);
        await startLinkSharing(account, api, detail);
      } catch (locErr) {
        await api.createShareLink(trip.id, false).catch(() => undefined);
        setLocationOverride(false);
        setLinkOnlyTripId(null);
        setNeedsSettings(locErr instanceof LocationSettingsError);
        setError(errorMessage(locErr) || 'Could not start live GPS. You can still share status updates.');
        return null;
      }
      setLinkOnlyTripId(trip.id);
    } else if (!effectiveIncludeLocation) {
      await stopLinkSharing(api, trip.id).catch(() => undefined);
      setLinkOnlyTripId(null);
    }
    return share_url;
  };

  const handleShareWithLink = async () => {
    if (!api || busyMode) return;
    setBusyMode('link');
    setError(null);
    setNeedsSettings(false);
    try {
      const shareUrl = await prepareShareLink();
      if (!shareUrl) return;
      hapticStart();
      trackEvent('share_link_created', {
        include_location: effectiveIncludeLocation,
        link_only_gps: effectiveIncludeLocation && !trip.include_location,
        source,
      });
      await shareTripContent(effectiveTrip, shareUrl);
      closeSheet();
    } catch (err) {
      setError(errorMessage(err) || 'Could not create a tracking link right now.');
    } finally {
      setBusyMode(null);
    }
  };

  const handleOpenLink = async () => {
    if (!api || busyMode) return;
    setBusyMode('open');
    setError(null);
    setNeedsSettings(false);
    try {
      const shareUrl = await prepareShareLink();
      if (!shareUrl) return;
      hapticTap();
      trackEvent('share_link_previewed', {
        include_location: effectiveIncludeLocation,
        source,
      });
      await Linking.openURL(shareUrl);
    } catch (err) {
      setError(errorMessage(err) || 'Could not open the link right now.');
    } finally {
      setBusyMode(null);
    }
  };

  const handleCopyLink = async () => {
    if (!api || busyMode) return;
    setBusyMode('copy');
    setError(null);
    setNeedsSettings(false);
    try {
      const shareUrl = await prepareShareLink();
      if (!shareUrl) return;
      await Clipboard.setStringAsync(shareUrl);
      hapticStart();
      trackEvent('share_link_copied', {
        include_location: effectiveIncludeLocation,
        source,
      });
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      setError(errorMessage(err) || 'Could not copy the link right now.');
    } finally {
      setBusyMode(null);
    }
  };

  const handleShareDetailsOnly = () => {
    if (busyMode) return;
    setBusyMode('details');
    setError(null);
    setNeedsSettings(false);
    hapticStart();
    void shareTripContent({ ...trip, include_location: false })
      .then(() => {
        trackEvent('trip_details_shared', { include_link: false, source });
        closeSheet();
      })
      .catch(err => {
        setError(errorMessage(err) || 'Could not open the share sheet.');
      })
      .finally(() => setBusyMode(null));
  };

  const handleDismiss = () => {
    if (busyMode) return;
    hapticTap();
    closeSheet();
  };

  const title = mode === 'link' ? 'Share tracking link' : 'Share a live link instead?';
  const body = mode === 'link'
    ? 'Expires on arrival · no app needed.'
    : 'Share an expiring link · no app needed.';
  const toggleSub = effectiveIncludeLocation
    ? trip.include_location
      ? 'Live map pin on the link until you arrive.'
      : 'Live map on this link only. Circle stays updates-only.'
    : 'Status & ETA only. GPS stays private.';

  return (
    <Modal
      transparent
      visible={visible}
      animationType="slide"
      statusBarTranslucent
      onRequestClose={handleDismiss}
    >
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss share prompt"
          style={styles.scrim}
          onPress={handleDismiss}
        />
        <View style={[styles.sheet, { paddingBottom: Math.max(s(22), bottom + s(12)) }]}>
          <View style={styles.handle} />

          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          <Copy style={styles.body}>
            {body}
          </Copy>

          <View style={styles.previewCard}>
            <View style={styles.previewBody}>
              <View style={styles.previewTop}>
                <Icon name={trip.is_checkin ? 'time-outline' : 'route-outline'} size={17} tint={seasonal.accent} />
                <Strong numberOfLines={2} style={styles.previewHeadline}>{preview.headline}</Strong>
              </View>
              <Quiet style={styles.previewTiming}>{summaryLine}</Quiet>
            </View>

            {canToggleLocation ? (
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: effectiveIncludeLocation }}
                accessibilityLabel="Include live GPS on this link"
                disabled={busyMode !== null}
                onPress={() => {
                  hapticTap();
                  setError(null);
                  setNeedsSettings(false);
                  setLocationOverride(!effectiveIncludeLocation);
                }}
                style={({ pressed }) => [styles.toggleRow, pressed && styles.togglePressed]}
              >
                <View style={[styles.toggleIcon, effectiveIncludeLocation && { backgroundColor: seasonal.accentSoft }]}>
                  <Icon
                    name={effectiveIncludeLocation ? 'locate-outline' : 'lock-closed-outline'}
                    size={16}
                    tint={effectiveIncludeLocation ? seasonal.accent : color.muted}
                  />
                </View>
                <View style={styles.toggleCopy}>
                  <Strong style={styles.toggleTitle}>Include live GPS</Strong>
                  <Quiet style={styles.toggleSub}>{toggleSub}</Quiet>
                </View>
                <Switch
                  value={effectiveIncludeLocation}
                  disabled={busyMode !== null}
                  onValueChange={val => {
                    hapticTap();
                    setError(null);
                    setNeedsSettings(false);
                    setLocationOverride(val);
                  }}
                  trackColor={{ false: '#CFC3DC', true: seasonal.accent }}
                  thumbColor="#FFFFFF"
                />
              </Pressable>
            ) : (
              <View style={styles.readonlyMetaRow}>
                <Icon name="lock-closed-outline" size={14} tint={color.muted} />
                <Quiet style={styles.previewPrivacy}>{preview.privacy}</Quiet>
              </View>
            )}

            {canCreateLink ? (
              <View style={styles.linkRow}>
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel="Preview web link in browser"
                  disabled={busyMode !== null}
                  onPress={() => { void handleOpenLink(); }}
                  style={({ pressed }) => [styles.linkAction, pressed && styles.linkActionPressed]}
                >
                  {busyMode === 'open' ? (
                    <ActivityIndicator size="small" color={seasonal.accent} />
                  ) : (
                    <Icon name="open-outline" size={14} tint={seasonal.accent} />
                  )}
                  <Strong style={{ ...styles.linkActionText, color: seasonal.accent }}>
                    {busyMode === 'open' ? 'Opening…' : 'Preview link'}
                  </Strong>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={copied ? 'Link copied' : 'Copy tracking link'}
                  disabled={busyMode !== null}
                  onPress={() => { void handleCopyLink(); }}
                  style={({ pressed }) => [
                    styles.copyAction,
                    copied && styles.copyActionDone,
                    pressed && styles.togglePressed,
                  ]}
                >
                  {busyMode === 'copy' ? (
                    <ActivityIndicator size="small" color={seasonal.accent} />
                  ) : (
                    <>
                      <Icon
                        name={copied ? 'checkmark' : 'copy-outline'}
                        size={14}
                        tint={copied ? '#167262' : ink}
                      />
                      <Strong style={copied ? styles.copyLabelDone : styles.copyLabel}>
                        {copied ? 'Copied' : 'Copy link'}
                      </Strong>
                    </>
                  )}
                </Pressable>
              </View>
            ) : null}
          </View>

          <Notice text={error} />
          {needsSettings ? (
            <Button
              label="Open location settings"
              variant="secondary"
              onPress={() => { void Linking.openSettings(); }}
            />
          ) : null}

          <View style={styles.actions}>
            {canCreateLink ? (
              <Button
                label={busyMode === 'link'
                  ? (effectiveIncludeLocation && !trip.include_location ? 'Starting live GPS…' : 'Creating link…')
                  : 'Share link & trip details'}
                icon="arrow-forward"
                busy={busyMode === 'link'}
                disabled={busyMode !== null && busyMode !== 'link'}
                onPress={() => { void handleShareWithLink(); }}
              />
            ) : null}
            <Button
              label="Share trip details only"
              variant={canCreateLink ? 'secondary' : 'primary'}
              busy={busyMode === 'details'}
              disabled={busyMode !== null && busyMode !== 'details'}
              onPress={handleShareDetailsOnly}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(26, 23, 54, 0.36)',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    backgroundColor: color.paper,
    borderTopLeftRadius: s(28),
    borderTopRightRadius: s(28),
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(26),
    gap: s(12),
    borderTopWidth: 1,
    borderColor: color.line,
  },
  handle: {
    alignSelf: 'center',
    width: s(38),
    height: s(4),
    borderRadius: s(2),
    backgroundColor: '#D6CADC',
    marginBottom: s(4),
  },
  title: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(28),
    lineHeight: sf(33),
    letterSpacing: -0.5,
    color: ink,
  },
  body: {
    fontSize: sf(14.5),
    lineHeight: sf(21),
    color: color.muted,
  },
  previewCard: {
    backgroundColor: color.white,
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(18),
    overflow: 'hidden',
  },
  previewBody: {
    paddingHorizontal: s(14),
    paddingTop: s(13),
    paddingBottom: s(12),
    gap: s(5),
  },
  previewTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
  },
  previewHeadline: {
    flex: 1,
    fontSize: sf(15),
    lineHeight: sf(20),
    color: ink,
  },
  previewTiming: {
    fontSize: sf(12.5),
    lineHeight: sf(18),
    color: color.muted,
  },
  readonlyMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(14),
    paddingVertical: s(10),
    borderTopWidth: 1,
    borderTopColor: '#F0EAF6',
    backgroundColor: '#FCF9FE',
  },
  previewPrivacy: {
    fontSize: sf(12),
    lineHeight: sf(16),
    color: color.muted,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    paddingHorizontal: s(14),
    paddingVertical: s(11),
    borderTopWidth: 1,
    borderTopColor: '#F0EAF6',
    backgroundColor: '#FCF9FE',
  },
  togglePressed: {
    opacity: 0.88,
  },
  toggleIcon: {
    width: s(32),
    height: s(32),
    borderRadius: s(16),
    backgroundColor: '#EFE9F5',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  toggleCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  toggleTitle: {
    fontSize: sf(14),
    lineHeight: sf(19),
    color: ink,
  },
  toggleSub: {
    fontSize: sf(12),
    lineHeight: sf(16),
    color: color.muted,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(10),
    paddingHorizontal: s(14),
    paddingVertical: s(10),
    borderTopWidth: 1,
    borderTopColor: '#F0EAF6',
    backgroundColor: color.white,
  },
  linkAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingVertical: s(6),
    paddingHorizontal: s(4),
    borderRadius: s(8),
  },
  linkActionPressed: {
    opacity: 0.68,
  },
  linkActionText: {
    fontSize: sf(13),
    lineHeight: sf(18),
  },
  copyAction: {
    minHeight: s(32),
    paddingHorizontal: s(11),
    borderRadius: s(9),
    backgroundColor: '#F4EFFA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(5),
    flexShrink: 0,
  },
  copyActionDone: {
    backgroundColor: '#E8F6EE',
  },
  copyLabel: {
    fontSize: sf(12.5),
    color: ink,
  },
  copyLabelDone: {
    fontSize: sf(12.5),
    color: '#167262',
  },
  actions: {
    gap: s(8),
    paddingTop: s(2),
  },
});
