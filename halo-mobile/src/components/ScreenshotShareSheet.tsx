import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { hapticStart, hapticTap } from '../haptics';
import {
  shareTripContent,
  tripSharePreview,
  type ShareableJourney,
} from '../journey-share';
import { s, sf } from '../layout';
import { useSeasonalTheme } from '../seasonal-theme';
import { errorMessage, useSession } from '../session';
import { Button, color, Copy, Icon, Notice, Quiet, Strong } from './ui';

const ink = '#21193D';

export function ScreenshotShareSheet({
  visible,
  trip,
  onClose,
}: {
  visible: boolean;
  trip: ShareableJourney;
  onClose: () => void;
}) {
  const { api } = useSession();
  const seasonal = useSeasonalTheme();
  const { bottom } = useSafeAreaInsets();
  const [busyMode, setBusyMode] = useState<'link' | 'details' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const closeSheet = () => {
    setBusyMode(null);
    setError(null);
    onClose();
  };

  const preview = tripSharePreview(trip);
  const canCreateLink = Boolean(api && trip.status !== 'arrived' && trip.status !== 'cancelled');

  const handleShareWithLink = () => {
    if (!api || busyMode) return;
    setBusyMode('link');
    setError(null);
    void api
      .createShareLink(trip.id, trip.include_location)
      .then(async ({ share_url }) => {
        hapticStart();
        await shareTripContent(trip, share_url);
        closeSheet();
      })
      .catch(err => {
        setError(errorMessage(err) || 'Could not create a tracking link right now.');
      })
      .finally(() => setBusyMode(null));
  };

  const handleShareDetailsOnly = () => {
    if (busyMode) return;
    setBusyMode('details');
    setError(null);
    hapticStart();
    void shareTripContent(trip)
      .then(() => {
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

          <View style={[styles.eyebrow, { backgroundColor: seasonal.accentSoft }]}>
            <Icon name="camera-outline" size={14} tint={seasonal.accentText} />
            <Strong style={{ ...styles.eyebrowText, color: seasonal.accentText }}>Screenshot detected</Strong>
          </View>

          <Text accessibilityRole="header" style={styles.title}>
            Share a live link instead?
          </Text>
          <Copy style={styles.body}>
            A screenshot freezes your trip in time. Share an expiring Halo link so they get live status updates—no app needed.
          </Copy>

          <View style={styles.previewCard}>
            <View style={styles.previewTop}>
              <Icon name={trip.is_checkin ? 'time-outline' : 'route-outline'} size={17} tint={seasonal.accent} />
              <Strong numberOfLines={2} style={styles.previewHeadline}>{preview.headline}</Strong>
            </View>
            <Quiet style={styles.previewTiming}>{preview.timing}</Quiet>
            {preview.detail ? <Strong style={styles.previewDetail}>{preview.detail}</Strong> : null}
            <View style={styles.previewMeta}>
              <Icon
                name={trip.include_location ? 'locate-outline' : 'lock-closed-outline'}
                size={13}
                tint={color.muted}
              />
              <Quiet style={styles.previewPrivacy}>{preview.privacy}</Quiet>
            </View>
          </View>

          <Notice text={error} />

          <View style={styles.actions}>
            {canCreateLink ? (
              <Button
                label={busyMode === 'link' ? 'Creating link…' : 'Share link & trip details'}
                icon="arrow-forward"
                busy={busyMode === 'link'}
                disabled={busyMode !== null && busyMode !== 'link'}
                onPress={handleShareWithLink}
              />
            ) : null}
            <Button
              label="Share trip details only"
              variant={canCreateLink ? 'secondary' : 'primary'}
              busy={busyMode === 'details'}
              disabled={busyMode !== null && busyMode !== 'details'}
              onPress={handleShareDetailsOnly}
            />
            <Button
              label="Keep screenshot"
              variant="link"
              disabled={busyMode !== null}
              onPress={handleDismiss}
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
  eyebrow: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(10),
    paddingVertical: s(5),
    borderRadius: s(18),
  },
  eyebrowText: {
    fontSize: sf(12),
    lineHeight: sf(16),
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
    borderRadius: s(16),
    paddingHorizontal: s(14),
    paddingVertical: s(12),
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
    lineHeight: sf(17),
    color: color.muted,
  },
  previewDetail: {
    fontSize: sf(12.5),
    lineHeight: sf(17),
    color: ink,
  },
  previewMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    paddingTop: s(2),
  },
  previewPrivacy: {
    fontSize: sf(12),
    lineHeight: sf(16),
    color: color.muted,
  },
  actions: {
    gap: s(8),
    paddingTop: s(2),
  },
});
