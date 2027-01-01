import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import {
  TravelGlyph,
  TravelHeader,
  TravelPrimaryButton,
} from '../../components/TravelChrome';
import { Icon, Quiet, Strong, color } from '../../components/ui';
import { useSession } from '../../session';
import { useTravelAudience, useTravelMode } from '../../travel-mode';

import { s, sf } from '../../layout';
type WalkthroughKind = 'passport' | 'phone';

type StepDef = {
  id: string;
  title: string;
  detail: string;
  mapsQuery?: string;
  phraseId?: string;
  phraseLabel?: string;
  callEmbassy?: boolean;
  openStay?: boolean;
  notifyCircle?: boolean;
};

async function readDoneSteps(key: string): Promise<string[]> {
  try {
    const raw =
      Platform.OS === 'web'
        ? globalThis.localStorage?.getItem(key)
        : await SecureStore.getItemAsync(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(x => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

async function writeDoneSteps(key: string, ids: string[]): Promise<void> {
  const payload = JSON.stringify(ids);
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, payload);
  else await SecureStore.setItemAsync(key, payload).catch(() => undefined);
}

export function TravelWalkthroughScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ kind?: string }>();
  const kind: WalkthroughKind = params.kind === 'phone' ? 'phone' : 'passport';

  const { data } = useSession();
  const userId = data?.me.id ?? 0;
  const {
    palette,
    activeTrip,
    countryPack,
    destinationPlace,
    stayPlace,
    postTripUpdate,
    syncBusy,
  } = useTravelMode();
  const { audience } = useTravelAudience();

  const storageKey = `halo.walkthrough.${userId}.${activeTrip?.id ?? 'local'}.${kind}`;
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const [sentNote, setSentNote] = useState(false);

  useEffect(() => {
    let active = true;
    void readDoneSteps(storageKey).then(list => {
      if (active) setDoneIds(list);
    });
    return () => {
      active = false;
    };
  }, [storageKey]);

  const toggleStep = async (id: string) => {
    const next = doneIds.includes(id)
      ? doneIds.filter(x => x !== id)
      : [...doneIds, id];
    setDoneIds(next);
    await writeDoneSteps(storageKey, next);
  };

  const steps: StepDef[] =
    kind === 'phone'
      ? [
          {
            id: 'lock-device',
            title: 'Lock your phone & SIM',
            detail: 'Use Find My Device / iCloud Lost Mode from another device, then pause your SIM.',
          },
          {
            id: 'police-phone',
            title: 'Report it to the police',
            detail: 'Helpful for insurance and blocking your IMEI number.',
            mapsQuery: 'police station near me',
            phraseId: 'pt-lost-phone',
            phraseLabel: 'Show local phrase',
          },
          {
            id: 'stay-backup',
            title: `Head back to ${stayPlace.name}`,
            detail: 'Ask reception or a trusted contact to call home or open your trip backup.',
            openStay: true,
          },
          {
            id: 'circle-phone',
            title: `Let ${audience.shortTitle} know`,
            detail: 'Share a short calm note so nobody worries if calls stop going through.',
            notifyCircle: true,
          },
        ]
      : [
          {
            id: 'police-passport',
            title: 'Report it to the police',
            detail: 'File a report at the nearest station. The embassy will ask for a copy.',
            mapsQuery: 'police station near me',
            phraseId: 'pt-lost-passport',
            phraseLabel: 'Perdi o meu passaporte.',
          },
          {
            id: 'tell-embassy',
            title: 'Tell the embassy',
            detail: countryPack.embassy
              ? `${countryPack.embassy.name} · ${countryPack.embassy.hours}`
              : 'Contact your home country embassy or consulate.',
            callEmbassy: Boolean(countryPack.embassy),
            phraseId: 'pt-lost-embassy',
            phraseLabel: 'Show embassy phrase',
          },
          {
            id: 'emergency-doc',
            title: 'Get an emergency travel document',
            detail: 'Bring the police report, 2 passport photos and any ID copy you have.',
          },
          {
            id: 'circle-passport',
            title: 'Let your circle know',
            detail: `${audience.shortTitle} get a short calm note that you’re sorting it out.`,
            notifyCircle: true,
          },
        ];

  const firstPending = steps.find(s => !doneIds.includes(s.id));
  const doneCount = steps.filter(s => doneIds.includes(s.id)).length;

  const handleNotifyCircle = async () => {
    const label =
      kind === 'phone'
        ? `My phone is lost or stolen on my trip in ${countryPack.name}. Reaching out safely from my stay (${stayPlace.name}).`
        : `Lost my passport or wallet in ${countryPack.name}. I’m following the steps with police & embassy.`;
    const res = await postTripUpdate('eta_update', undefined, label);
    if (res.deliveredCount > 0 || res.postedThreads.length > 0) {
      setSentNote(true);
    }
    if (!doneIds.includes(steps[3].id)) {
      await toggleStep(steps[3].id);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.page}>
      <TravelHeader
        modeTag={kind === 'phone' ? 'LOST PHONE' : 'LOST PASSPORT'}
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
          <Text maxFontSizeMultiplier={1.12} style={styles.eyebrow}>
            {doneCount} OF {steps.length} DONE
          </Text>
          <Text maxFontSizeMultiplier={1.1} style={styles.headline}>
            {kind === 'phone' ? 'Let’s secure your phone.' : 'Let’s sort your passport.'}
          </Text>
          <Quiet style={styles.lede}>
            Progress is saved here, so you can switch apps to make calls.
          </Quiet>
        </View>

        <View style={styles.stepsWrap}>
          {steps.map((step, index) => {
            const done = doneIds.includes(step.id);
            const isCurrent = firstPending?.id === step.id;
            return (
              <View
                key={step.id}
                style={[
                  styles.stepCard,
                  isCurrent && { borderColor: palette.accent, backgroundColor: '#FFFCFA' },
                ]}
              >
                <Pressable
                  onPress={() => void toggleStep(step.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: done }}
                  style={styles.stepHead}
                >
                  <View
                    style={[
                      styles.stepBadge,
                      done
                        ? { backgroundColor: '#16745D' }
                        : isCurrent
                          ? { backgroundColor: palette.accent }
                          : { backgroundColor: palette.mist },
                    ]}
                  >
                    {done ? (
                      <TravelGlyph name="check" tint={color.white} size={13} />
                    ) : (
                      <Text maxFontSizeMultiplier={1.2}
                        style={[
                          styles.stepNum,
                          { color: isCurrent ? color.white : palette.mistInk },
                        ]}>
                        {index + 1}
                      </Text>
                    )}
                  </View>
                  <View style={styles.stepCopy}>
                    <Strong
                      style={
                        done
                          ? { ...styles.stepTitle, color: color.muted }
                          : styles.stepTitle
                      }
                    >
                      {step.title}
                    </Strong>
                    <Quiet style={styles.stepDetail}>{step.detail}</Quiet>
                  </View>
                </Pressable>

                {(step.mapsQuery || step.phraseId || step.callEmbassy || step.openStay || step.notifyCircle) ? (
                  <View style={styles.actionStack}>
                    {step.mapsQuery ? (
                      <Pressable
                        onPress={() =>
                          void Linking.openURL(
                            `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${step.mapsQuery} ${destinationPlace.name}`)}`,
                          ).catch(() => undefined)
                        }
                        style={[styles.inlineBtn, { backgroundColor: palette.mist }]}
                      >
                        <TravelGlyph name="navigation" tint={palette.mistInk} size={14} />
                        <Strong style={{ color: palette.mistInk, fontSize: 13 }}>
                          Find police station nearby
                        </Strong>
                        <Icon name="chevron-forward" tint={palette.mistInk} size={14} />
                      </Pressable>
                    ) : null}

                    {step.phraseId && countryPack.phrases.some(p => p.id === step.phraseId) ? (
                      <Pressable
                        onPress={() =>
                          router.push({
                            pathname: '/travel-phrases',
                            params: { phraseId: step.phraseId },
                          })
                        }
                        style={styles.inlineBtnOutline}
                      >
                        <Strong style={{ fontSize: 13 }}>
                          {step.phraseLabel || 'Show local phrase'}
                        </Strong>
                        <Icon name="chevron-forward" tint={color.muted} size={14} />
                      </Pressable>
                    ) : null}

                    {step.openStay ? (
                      <Pressable
                        onPress={() => router.push('/travel-stay')}
                        style={[styles.inlineBtn, { backgroundColor: palette.mist }]}
                      >
                        <TravelGlyph name="home" tint={palette.mistInk} size={14} />
                        <Strong style={{ color: palette.mistInk, fontSize: 13 }}>
                          Go to {stayPlace.name}
                        </Strong>
                        <Icon name="chevron-forward" tint={palette.mistInk} size={14} />
                      </Pressable>
                    ) : null}

                    {step.callEmbassy && countryPack.embassy ? (
                      <Pressable
                        onPress={() =>
                          void Linking.openURL(
                            `tel:${countryPack.embassy!.phone.replace(/\s+/g, '')}`,
                          ).catch(() => undefined)
                        }
                        style={[styles.inlineBtn, { backgroundColor: palette.mist }]}
                      >
                        <TravelGlyph name="phone" tint={palette.mistInk} size={14} />
                        <Strong style={{ color: palette.mistInk, fontSize: 13 }}>
                          Call {countryPack.embassy.shortName}
                        </Strong>
                      </Pressable>
                    ) : null}

                    {step.notifyCircle ? (
                      <Pressable
                        onPress={() => {
                          if (!syncBusy && !sentNote) void handleNotifyCircle();
                        }}
                        style={[
                          styles.inlineBtn,
                          { backgroundColor: sentNote ? '#E4F2ED' : palette.mist },
                        ]}
                      >
                        <TravelGlyph
                          name={sentNote ? 'check' : 'pin'}
                          tint={sentNote ? '#16745D' : palette.mistInk}
                          size={14}
                        />
                        <Strong
                          style={{
                            color: sentNote ? '#16745D' : palette.mistInk,
                            fontSize: 13,
                          }}
                        >
                          {sentNote
                            ? 'Sent to your circle'
                            : `Send calm update to ${audience.shortTitle}`}
                        </Strong>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <TravelPrimaryButton
          label={firstPending ? 'Done, next step' : 'All steps checked ✓'}
          palette={palette}
          onPress={() => {
            if (firstPending) void toggleStep(firstPending.id);
            else if (router.canGoBack()) router.back(); else router.replace('/');
          }}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(20),
    gap: s(15),
  },
  titleBlock: { gap: s(4) },
  eyebrow: {
    fontFamily: 'DMSans_700Bold',
    fontSize: sf(11),
    letterSpacing: 1.2,
    color: color.muted,
  },
  headline: {
    fontFamily: 'PlayfairDisplay_700Bold',
    fontSize: sf(33),
    lineHeight: sf(37),
    letterSpacing: -1,
    color: color.ink,
  },
  lede: { fontSize: sf(14), lineHeight: sf(20) },
  stepsWrap: { gap: s(10) },
  stepCard: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(18),
    padding: s(14),
    gap: s(11),
  },
  stepHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: s(11),
  },
  stepBadge: {
    width: s(26),
    height: s(26),
    borderRadius: s(13),
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepNum: { fontFamily: 'DMSans_700Bold', fontSize: sf(12) },
  stepCopy: { flex: 1, gap: 2 },
  stepTitle: { fontSize: sf(15) },
  stepDetail: { fontSize: sf(13), lineHeight: sf(18) },
  actionStack: { gap: s(7), paddingLeft: s(37) },
  inlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    paddingHorizontal: s(12),
    paddingVertical: s(10),
    borderRadius: s(12),
  },
  inlineBtnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(12),
    paddingVertical: s(10),
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
  },
  footer: {
    paddingHorizontal: s(22),
    paddingTop: s(10),
    paddingBottom: s(14),
    backgroundColor: color.paper,
    borderTopWidth: 1,
    borderColor: color.line,
  },
});
