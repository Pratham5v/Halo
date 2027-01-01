import { trackEvent } from '../analytics';
import { requireOptionalNativeModule } from 'expo';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, StyleSheet, Text, View } from 'react-native';

import { savePlanDraft, type PlanDraft } from '../plan-draft';
import { eligibleCircles, estimateArrival } from '../saved-journeys';
import { useSession } from '../session';
import { parseSharedTripInput } from '../share-import';
import { color } from './ui';

import { s, sf } from '../layout';
function hasShareIntentNative(): boolean {
  if (Platform.OS === 'web') return false;
  return Boolean(requireOptionalNativeModule('ExpoShareIntentModule'));
}

export function ShareIntentHandler() {
  if (!hasShareIntentNative()) return null;
  return <ShareIntentHandlerNative />;
}

function ShareIntentHandlerNative() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useShareIntent } = require('expo-share-intent') as typeof import('expo-share-intent');
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent({ debug: false });
  const { account, api, data, ready, needsOnboarding } = useSession();
  const handlingRef = useRef<string | null>(null);
  const [loadingSource, setLoadingSource] = useState<string | null>(null);

  useEffect(() => {
    if (!hasShareIntent || !ready || !account || needsOnboarding || !data) return;
    const rawText = shareIntent.text ?? '';
    const webUrl = shareIntent.webUrl ?? null;
    const fingerprint = `${rawText}|${webUrl ?? ''}`.trim();
    if (!fingerprint || handlingRef.current === fingerprint) return;
    handlingRef.current = fingerprint;

    void (async () => {
      try {
        let parsed = parseSharedTripInput(rawText, webUrl);
        if (!parsed) return;
        setLoadingSource(parsed.sourceLabel);

        // Expand short links (maps.app.goo.gl, goo.gl/maps, trip.uber.com) via safe backend resolver.
        if (parsed.needsResolve && parsed.rawUrl && api) {
          try {
            const resolved = await api.resolveSharedLink(parsed.rawUrl);
            const reparsed = parseSharedTripInput(rawText, resolved.resolved_url);
            parsed = {
              ...parsed,
              ...(reparsed ?? {}),
              destinationLabel: reparsed?.destinationLabel || resolved.title || parsed.destinationLabel,
              latitude: resolved.latitude ?? reparsed?.latitude ?? parsed.latitude,
              longitude: resolved.longitude ?? reparsed?.longitude ?? parsed.longitude,
              sourceLabel: parsed.sourceLabel,
            };
          } catch {
            // Keep locally parsed fallback cleanly if offline or timed out.
          }
        }

        const hasCoords = typeof parsed.latitude === 'number' && typeof parsed.longitude === 'number';
        const destLabel = parsed.destinationLabel || parsed.sourceLabel;
        const circles = eligibleCircles(data.circles, data.me.id);
        const defaultCircleId = circles[0]?.id ?? '';

        const draft: PlanDraft = {
          mode: parsed.mode ?? 'cab',
          plate: parsed.plate ?? '',
          selectedCircle: defaultCircleId,
          shareRoute: false,
          grace: 10,
          eta: estimateArrival(parsed.etaMinutes ?? 20),
          from: { label: 'Current location', place: null, current: true },
          to: destLabel
            ? {
                label: destLabel,
                place: hasCoords
                  ? {
                      name: destLabel,
                      address: destLabel,
                      latitude: parsed.latitude as number,
                      longitude: parsed.longitude as number,
                    }
                  : null,
              }
            : null,
        };

        const openJourney = () => {
          savePlanDraft(`${account}/new`, draft);
          router.push({
            pathname: '/plan-journey',
            params: { imported: '1', sourceLabel: parsed?.sourceLabel ?? 'Shared link' },
          });
        };

        const active = data.journeys.find(j => j.sender_id === data.me.id && (j.status === 'active' || j.status === 'overdue'));
        trackEvent('ride_link_imported', { has_active_journey: Boolean(active) });
        setLoadingSource(null);
        if (active) {
          Alert.alert(
            `Imported from ${parsed.sourceLabel}`,
            'You already have an active journey. Open your current journey instead?',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Open active',
                onPress: () => router.push({ pathname: '/journey/[id]', params: { id: active.id } }),
              },
            ],
          );
        } else {
          openJourney();
        }
      } finally {
        setLoadingSource(null);
        resetShareIntent(true);
        setTimeout(() => {
          if (handlingRef.current === fingerprint) handlingRef.current = null;
        }, 1200);
      }
    })();
  }, [account, api, data, hasShareIntent, needsOnboarding, ready, resetShareIntent, shareIntent]);

  if (!loadingSource) return null;

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <ActivityIndicator size="large" color={color.violet} />
          <Text maxFontSizeMultiplier={1.1} style={styles.title}>Setting up your trip…</Text>
          <Text maxFontSizeMultiplier={1.1} style={styles.subtitle}>Fetching details from {loadingSource}</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(30, 21, 52, 0.36)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: s(32),
  },
  card: {
    width: '100%',
    maxWidth: s(300),
    backgroundColor: '#FFFCFA',
    borderRadius: s(20),
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: s(24),
    paddingVertical: s(26),
    alignItems: 'center',
    gap: s(10),
    shadowColor: '#1E1534',
    shadowOffset: { width: 0, height: s(12) },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 10,
  },
  title: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(16),
    color: color.ink,
    textAlign: 'center',
    marginTop: s(4),
  },
  subtitle: {
    fontFamily: 'DMSans_400Regular',
    fontSize: sf(13.5),
    color: color.muted,
    textAlign: 'center',
  },
});
