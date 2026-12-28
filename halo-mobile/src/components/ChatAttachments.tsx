import { requireOptionalNativeModule } from 'expo';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import type { ChatMedia, CircleMessage } from '../api';
import {
  compressImageWeb,
  isSupportedRasterDataUrl,
  normalizePostcardImage,
} from '../postcard-image';
import { useSeasonalTheme } from '../seasonal-theme';
import { color, Icon, Quiet } from './ui';

import { s, sf } from '../layout';
type ExpoAudioModule = typeof import('expo-audio');
type ExpoFileSystemModule = typeof import('expo-file-system');

export const hasVoiceSupport =
  Platform.OS === 'web' || Boolean(requireOptionalNativeModule('ExpoAudio'));

function loadAudioModule(): ExpoAudioModule | null {
  if (!hasVoiceSupport) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-audio') as ExpoAudioModule;
  } catch {
    return null;
  }
}

function loadFileSystemModule(): ExpoFileSystemModule | null {
  if (Platform.OS === 'web') return null;
  try {
    if (!requireOptionalNativeModule('FileSystem')) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-file-system') as ExpoFileSystemModule;
  } catch {
    return null;
  }
}

export async function pickChatPhoto(source: 'library' | 'camera' = 'library'): Promise<ChatMedia | null> {
  if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExponentImagePicker')) {
    throw new Error('Photo picker isn’t available on this build yet.');
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ImagePicker: typeof import('expo-image-picker') = require('expo-image-picker');
  const permission = source === 'camera'
    ? await ImagePicker.requestCameraPermissionsAsync()
    : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    throw new Error(source === 'camera' ? 'Allow camera access to take a photo.' : 'Allow photo access to send a photo.');
  }
  const options: import('expo-image-picker').ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: Platform.OS === 'web' ? 0.8 : 0.3,
    base64: true,
  };
  const result = source === 'camera'
    ? await ImagePicker.launchCameraAsync(options)
    : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  let data = normalizePostcardImage(asset.base64
    ? 'data:' + (asset.mimeType || 'image/jpeg') + ';base64,' + asset.base64
    : asset.uri);
  if (Platform.OS === 'web' && data) {
    data = await compressImageWeb(data, 960, 0.68);
  }
  if (!isSupportedRasterDataUrl(data) || data.length > 1950000) {
    throw new Error('Choose a smaller JPEG, PNG or WebP photo.');
  }
  return { kind: 'photo', data_url: data };
}

async function recordingData(uri: string): Promise<string> {
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    const blob = await response.blob();
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const comma = data.indexOf(',');
    const mime = blob.type.includes('mp4') ? 'mp4' : blob.type.includes('ogg') ? 'ogg' : 'webm';
    return 'data:audio/' + mime + ';base64,' + data.slice(comma + 1);
  }
  const fs = loadFileSystemModule();
  if (!fs) throw new Error('File storage isn’t available on this build yet.');
  return 'data:audio/mp4;base64,' + await new fs.File(uri).base64();
}

function clock(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return String(Math.floor(seconds / 60)) + ':' + String(seconds % 60).padStart(2, '0');
}

function buildWaveform(seed: string, count = 26): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    hash ^= i + 1;
    hash = Math.imul(hash, 16777619);
    const norm = ((hash >>> 0) % 100) / 100;
    const envelope = Math.sin(((i + 0.5) / count) * Math.PI);
    bars.push(Math.round(5 + (norm * 0.65 + envelope * 0.35) * 20));
  }
  return bars;
}

const SPEED_OPTIONS: (1 | 1.5 | 2)[] = [1, 1.5, 2];

function PlayGlyph({ color: tint = color.white }: { color?: string }) {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" style={{ marginLeft: 2 }}>
      <Path d="M6 4.5 19.5 12 6 19.5V4.5Z" fill={tint} />
    </Svg>
  );
}

function PauseGlyph({ color: tint = color.white }: { color?: string }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24">
      <Rect x={5} y={4} width={5} height={16} rx={1.5} fill={tint} />
      <Rect x={14} y={4} width={5} height={16} rx={1.5} fill={tint} />
    </Svg>
  );
}

export function VoiceTranscript({
  transcript,
  status,
  canTranscribe = false,
  mine = false,
  onTranscribe,
}: {
  transcript?: string;
  status?: CircleMessage['transcript_status'];
  canTranscribe?: boolean;
  mine?: boolean;
  onTranscribe?: () => void;
}) {
  const seasonal = useSeasonalTheme();
  const [expanded, setExpanded] = useState(false);
  const text = transcript?.trim();
  const divider = mine ? 'rgba(96, 72, 138, 0.2)' : '#E7DCE8';
  const accent = seasonal.accent;
  const muted = mine ? '#60488A' : color.muted;

  if (status === 'completed' && text) {
    return (
      <View style={[styles.transcriptSection, { borderTopColor: divider }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(v => !v)}
          style={({ pressed }) => [styles.transcriptControl, pressed && { opacity: 0.7 }]}
        >
          <Icon name="document-text-outline" size={14} tint={accent} />
          <Text maxFontSizeMultiplier={1.2} style={[styles.transcriptAction, { color: accent }]}>
            {expanded ? 'Hide transcript' : 'Show transcript'}
          </Text>
          <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={14} tint={accent} />
        </Pressable>
        {expanded ? (
          <Text maxFontSizeMultiplier={1.12} selectable style={styles.transcriptBody}>
            {text}
          </Text>
        ) : null}
      </View>
    );
  }

  if (status === 'pending') {
    return (
      <View style={[styles.transcriptSection, styles.transcriptStatusRow, { borderTopColor: divider }]}>
        <View style={styles.transcriptSpinnerWrap}>
          <ActivityIndicator size="small" color={accent} style={{ transform: [{ scale: 0.7 }] }} />
        </View>
        <Text maxFontSizeMultiplier={1.12} accessibilityLiveRegion="polite" style={[styles.transcriptStatus, { color: muted }]}>
          Transcribing…
        </Text>
      </View>
    );
  }

  if (status === 'no_speech') {
    return (
      <View style={[styles.transcriptSection, { borderTopColor: divider }]}>
        <Text maxFontSizeMultiplier={1.12} accessibilityLiveRegion="polite" style={[styles.transcriptStatus, { color: muted }]}>
          No speech detected
        </Text>
      </View>
    );
  }

  if (status === 'failed') {
    return (
      <View style={[styles.transcriptSection, { borderTopColor: divider }]}>
        {canTranscribe && onTranscribe ? (
          <Pressable
            accessibilityRole="button"
            onPress={onTranscribe}
            hitSlop={4}
            style={({ pressed }) => [styles.transcriptControl, pressed && { opacity: 0.68 }]}
          >
            <Icon name="document-text-outline" size={14} tint={muted} />
            <Text maxFontSizeMultiplier={1.2} style={[styles.transcriptAction, { color: muted }]}>
              Couldn’t transcribe · Retry
            </Text>
          </Pressable>
        ) : (
          <Text maxFontSizeMultiplier={1.12} accessibilityLiveRegion="polite" style={[styles.transcriptStatus, { color: muted }]}>
            Transcript unavailable
          </Text>
        )}
      </View>
    );
  }

  if (canTranscribe && onTranscribe) {
    return (
      <View style={[styles.transcriptSection, { borderTopColor: divider }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Transcribe voice message"
          onPress={onTranscribe}
          hitSlop={4}
          style={({ pressed }) => [styles.transcriptControl, pressed && { opacity: 0.68 }]}
        >
          <Icon name="document-text-outline" size={14} tint={accent} />
          <Text maxFontSizeMultiplier={1.2} style={[styles.transcriptAction, { color: accent }]}>Transcribe</Text>
        </Pressable>
      </View>
    );
  }

  return null;
}

export function ChatVoiceRecorder({ onCancel, onReady }: {
  onCancel: () => void; onReady: (media: ChatMedia) => void;
}) {
  const audio = loadAudioModule();
  if (!audio) {
    return (
      <View style={styles.recorder}>
        <View style={styles.copy}>
          <Text maxFontSizeMultiplier={1.12} style={styles.label}>Voice notes need an updated build</Text>
          <Quiet>You can still send text or photos right now.</Quiet>
        </View>
        <Pressable accessibilityRole="button" onPress={onCancel} style={styles.action}>
          <Text maxFontSizeMultiplier={1.2} style={styles.link}>Close</Text>
        </Pressable>
      </View>
    );
  }
  return <NativeVoiceRecorder audio={audio} onCancel={onCancel} onReady={onReady} />;
}

function NativeVoiceRecorder({ audio, onCancel, onReady }: {
  audio: ExpoAudioModule; onCancel: () => void; onReady: (media: ChatMedia) => void;
}) {
  const recorder = audio.useAudioRecorder({
    ...audio.RecordingPresets.HIGH_QUALITY,
    numberOfChannels: 1,
    bitRate: 64000,
    web: { ...audio.RecordingPresets.HIGH_QUALITY.web, bitsPerSecond: 64000 },
  });
  const recording = useRef(false);
  const started = useRef(0);
  const [elapsed, setElapsed] = useState(0);
  const [phase, setPhase] = useState<'starting' | 'recording' | 'finishing' | 'error'>('starting');
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const permission = await audio.requestRecordingPermissionsAsync();
        if (!alive) return;
        if (!permission.granted) throw new Error('Allow microphone access to record a voice message.');
        await audio.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        if (!alive) return;
        recorder.record();
        recording.current = true;
        started.current = Date.now();
        setPhase('recording');
      } catch (err) {
        if (alive) {
          setError(err instanceof Error ? err.message : 'Could not start recording.');
          setPhase('error');
        }
      }
    })();
    return () => {
      alive = false;
      if (recording.current) {
        recording.current = false;
        void recorder.stop().catch(() => undefined);
      }
      void audio.setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    };
  }, [audio, recorder]);

  const finish = useCallback(async () => {
    if (!recording.current) return;
    recording.current = false;
    setPhase('finishing');
    const duration = Math.min(60000, Math.max(1, Date.now() - started.current));
    try {
      await recorder.stop();
      await audio.setAudioModeAsync({ allowsRecording: false });
      if (!recorder.uri) throw new Error('The recording could not be saved.');
      const data = await recordingData(recorder.uri);
      if (data.length > 1950000) throw new Error('Recording is too large. Try a shorter note.');
      onReady({ kind: 'voice', data_url: data, duration_ms: duration });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save recording.');
      setPhase('error');
    }
  }, [audio, onReady, recorder]);

  useEffect(() => {
    if (phase !== 'recording') return;
    const timer = setInterval(() => {
      const ms = Date.now() - started.current;
      setElapsed(ms);
      if (ms >= 60000) void finish();
    }, 200);
    return () => clearInterval(timer);
  }, [phase, finish]);

  return (
    <View style={styles.recorder}>
      <View style={styles.copy}>
        <Text maxFontSizeMultiplier={1.12} style={styles.label}>
          {phase === 'recording' ? 'Recording - ' + clock(elapsed) : phase === 'error' ? 'Recording unavailable' : 'Preparing recording...'}
        </Text>
        <Quiet>{error || 'Voice message - up to 1 minute'}</Quiet>
      </View>
      <Pressable accessibilityRole="button" onPress={onCancel} style={styles.action}>
        <Text maxFontSizeMultiplier={1.2} style={styles.link}>Cancel</Text>
      </Pressable>
      {phase === 'recording' ? (
        <Pressable accessibilityRole="button" onPress={() => void finish()} style={styles.stop}>
          <Text maxFontSizeMultiplier={1.2} style={styles.stopText}>Stop</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function VoicePlayer({
  audio,
  source,
  duration,
  id,
  mine,
  transcript,
  transcriptStatus,
  canTranscribe,
  onTranscribe,
  timestamp,
  receiptTicks,
}: {
  audio: ExpoAudioModule;
  source: string;
  duration: number;
  id: number;
  mine: boolean;
  transcript?: string;
  transcriptStatus?: CircleMessage['transcript_status'];
  canTranscribe?: boolean;
  onTranscribe?: () => void;
  timestamp?: string;
  receiptTicks?: ReactNode;
}) {
  const seasonal = useSeasonalTheme();
  const player = audio.useAudioPlayer(source);
  const status = audio.useAudioPlayerStatus(player);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [waveWidth, setWaveWidth] = useState(0);
  const playbackRate = SPEED_OPTIONS[speedIdx];
  const bars = useMemo(() => buildWaveform(String(id), 26), [id]);

  async function toggle() {
    if (status.playing) {
      player.pause();
    } else {
      if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.1)) {
        await player.seekTo(0);
      }
      if (typeof (player as { setPlaybackRate?: (r: number) => void }).setPlaybackRate === 'function') {
        try {
          (player as { setPlaybackRate: (r: number) => void }).setPlaybackRate(playbackRate);
        } catch {
          // Ignore on platforms that don't support playback rate changes.
        }
      }
      player.play();
    }
  }

  function cycleSpeed() {
    const nextIdx = (speedIdx + 1) % SPEED_OPTIONS.length;
    const nextRate = SPEED_OPTIONS[nextIdx];
    setSpeedIdx(nextIdx);
    if (typeof (player as { setPlaybackRate?: (r: number) => void }).setPlaybackRate === 'function') {
      try {
        (player as { setPlaybackRate: (r: number) => void }).setPlaybackRate(nextRate);
      } catch {
        // Ignore on platforms that don't support playback rate changes.
      }
    }
  }

  const total = status.duration > 0 ? status.duration : duration / 1000;
  const fraction = total ? Math.min(1, status.currentTime / total) : 0;
  const hasProgress = status.playing || status.currentTime > 0;
  const activeBars = hasProgress ? Math.max(1, Math.round(fraction * bars.length)) : 0;
  const displayMs = hasProgress ? status.currentTime * 1000 : duration;

  function seekToX(x: number) {
    if (!waveWidth || !total) return;
    const ratio = Math.max(0, Math.min(1, x / waveWidth));
    void player.seekTo(ratio * total).catch(() => undefined);
  }

  const activeBarColor = seasonal.accent;
  const idleBarColor = mine ? 'rgba(96, 72, 138, 0.28)' : '#D9CFE4';
  const playBg = mine ? seasonal.accent : '#5D4B70';
  const metaInk = mine ? '#5B4580' : color.muted;
  const durInk = mine ? '#4E3A73' : color.muted;
  const speedBorder = mine ? 'rgba(96, 72, 138, 0.26)' : '#DDD2E8';
  const speedBg = mine ? 'rgba(255, 255, 255, 0.62)' : '#F5F0FA';

  return (
    <View style={styles.voiceWrap}>
      <View style={styles.voiceTopRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={status.playing ? 'Pause voice message' : 'Play voice message'}
          onPress={() => void toggle()}
          style={({ pressed }) => [
            styles.voicePlayBtn,
            { backgroundColor: playBg },
            pressed && { opacity: 0.88, transform: [{ scale: 0.94 }] },
          ]}
        >
          {status.playing ? <PauseGlyph /> : <PlayGlyph />}
        </Pressable>
        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel="Voice message waveform"
          onLayout={e => setWaveWidth(e.nativeEvent.layout.width)}
          onPress={e => seekToX(e.nativeEvent.locationX)}
          style={styles.waveformRow}
        >
          {bars.map((height, barIdx) => {
            const filled = mine ? (hasProgress ? barIdx < activeBars : true) : barIdx < activeBars;
            return (
              <View
                key={barIdx}
                style={[
                  styles.waveBar,
                  { height, backgroundColor: filled ? activeBarColor : idleBarColor },
                ]}
              />
            );
          })}
        </Pressable>
        <Text maxFontSizeMultiplier={1.12} style={[styles.voiceDurLabel, { color: durInk }]}>
          {clock(displayMs)}
        </Text>
      </View>
      <View style={styles.voiceMetaRail}>
        <Text maxFontSizeMultiplier={1.1} style={[styles.voiceTimestamp, { color: metaInk }]}>
          {timestamp ?? ''}
        </Text>
        {mine ? (
          <View style={styles.voiceMetaRight}>{receiptTicks}</View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Playback speed ${playbackRate}x`}
            onPress={cycleSpeed}
            hitSlop={6}
            style={({ pressed }) => [
              styles.speedPill,
              { borderColor: speedBorder, backgroundColor: speedBg },
              pressed && { opacity: 0.7 },
            ]}
          >
            <Text maxFontSizeMultiplier={1.1} style={[styles.speedPillText, { color: metaInk }]}>{playbackRate}×</Text>
          </Pressable>
        )}
      </View>
      <VoiceTranscript
        transcript={transcript}
        status={transcriptStatus}
        canTranscribe={canTranscribe}
        mine={mine}
        onTranscribe={onTranscribe}
      />
    </View>
  );
}

export function ChatVoiceMessage({
  media,
  id,
  mine = false,
  transcript,
  transcriptStatus,
  canTranscribe = false,
  onTranscribe,
  timestamp,
  receiptTicks,
}: {
  media: ChatMedia;
  id: number;
  mine?: boolean;
  transcript?: string;
  transcriptStatus?: CircleMessage['transcript_status'];
  canTranscribe?: boolean;
  onTranscribe?: () => void;
  timestamp?: string;
  receiptTicks?: ReactNode;
}) {
  const audio = loadAudioModule();
  const [source, setSource] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!audio) return;
    let active = true;
    async function prepare(): Promise<string> {
      if (Platform.OS === 'web') return media.data_url;
      const fs = loadFileSystemModule();
      if (!fs) throw new Error('File storage unavailable');
      const comma = media.data_url.indexOf(',');
      const mime = media.data_url.slice(0, comma);
      const ext = mime.includes('webm') ? 'webm' : mime.includes('ogg') ? 'ogg' : 'm4a';
      const file = new fs.File(fs.Paths.cache, 'halo-voice-' + id + '.' + ext);
      if (!file.exists) {
        file.create({ overwrite: true });
        file.write(media.data_url.slice(comma + 1), { encoding: 'base64' });
      }
      return file.uri;
    }
    void prepare().then(uri => { if (active) setSource(uri); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [audio, id, media.data_url]);

  if (!audio) {
    return (
      <View style={styles.voiceWrap}>
        <View style={styles.voiceFallbackRow}>
          <Quiet style={{ fontSize: 13, flex: 1 }}>
            Voice message ({clock(media.duration_ms ?? 0)}) · update app to play
          </Quiet>
          {timestamp ? <Text maxFontSizeMultiplier={1.12} style={styles.voiceTimestamp}>{timestamp}</Text> : null}
          {receiptTicks}
        </View>
        <VoiceTranscript
          transcript={transcript}
          status={transcriptStatus}
          canTranscribe={canTranscribe}
          mine={mine}
          onTranscribe={onTranscribe}
        />
      </View>
    );
  }
  if (failed) return <Quiet>Could not load voice message.</Quiet>;
  return source ? (
    <VoicePlayer
      audio={audio}
      source={source}
      duration={media.duration_ms ?? 0}
      id={id}
      mine={mine}
      transcript={transcript}
      transcriptStatus={transcriptStatus}
      canTranscribe={canTranscribe}
      onTranscribe={onTranscribe}
      timestamp={timestamp}
      receiptTicks={receiptTicks}
    />
  ) : null;
}

export function ChatPhoto({ media }: { media: ChatMedia }) {
  const [failed, setFailed] = useState(false);
  return failed ? <Quiet>Could not load photo.</Quiet> : (
    <Image
      source={{ uri: normalizePostcardImage(media.data_url) }}
      style={styles.photo}
      resizeMode="cover"
      onError={() => setFailed(true)}
    />
  );
}

const styles = StyleSheet.create({
  recorder: { flexDirection: 'row', alignItems: 'center', gap: s(8), padding: s(10), borderRadius: s(16), backgroundColor: color.rose },
  copy: { flex: 1, minWidth: 0, gap: s(4) },
  label: { fontFamily: 'DMSans_700Bold', color: color.red, fontSize: sf(14) },
  action: { minHeight: s(44), justifyContent: 'center', paddingHorizontal: s(8) },
  link: { fontFamily: 'DMSans_700Bold', color: color.violet, fontSize: sf(13) },
  stop: { minHeight: s(44), paddingHorizontal: s(14), justifyContent: 'center', backgroundColor: color.red, borderRadius: s(22) },
  stopText: { color: color.white, fontFamily: 'DMSans_700Bold' },
  voiceWrap: { width: '100%', gap: s(6) },
  voiceTopRow: { flexDirection: 'row', alignItems: 'center', gap: s(10) },
  voicePlayBtn: { width: s(38), height: s(38), borderRadius: s(19), alignItems: 'center', justifyContent: 'center' },
  waveformRow: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: s(28), gap: 2 },
  waveBar: { width: s(2.5), borderRadius: 2 },
  voiceDurLabel: { fontFamily: 'DMSans_700Bold', fontSize: sf(12), minWidth: s(32), textAlign: 'right', fontVariant: ['tabular-nums'] },
  voiceMetaRail: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: s(48), minHeight: s(18) },
  voiceTimestamp: { fontFamily: 'DMSans_400Regular', fontSize: sf(11), color: color.muted },
  voiceMetaRight: { flexDirection: 'row', alignItems: 'center', gap: s(4) },
  voiceFallbackRow: { flexDirection: 'row', alignItems: 'center', gap: s(8) },
  speedPill: { borderWidth: 1, borderRadius: s(10), paddingHorizontal: s(7), paddingVertical: 1.5 },
  speedPillText: { fontFamily: 'DMSans_700Bold', fontSize: sf(10.5), lineHeight: sf(14) },
  transcriptSection: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: s(4) },
  transcriptControl: { minHeight: s(40), flexDirection: 'row', alignItems: 'center', gap: s(7), paddingTop: s(6), paddingBottom: 2 },
  transcriptAction: { flex: 1, fontFamily: 'DMSans_700Bold', fontSize: sf(13) },
  transcriptBody: { fontFamily: 'DMSans_400Regular', fontSize: sf(14), lineHeight: sf(21), color: color.ink, paddingTop: 2, paddingBottom: s(6) },
  transcriptSpinnerWrap: { width: s(15), height: s(15), alignItems: 'center', justifyContent: 'center' },
  transcriptStatusRow: { flexDirection: 'row', alignItems: 'center', gap: s(7), minHeight: s(38), paddingTop: s(5) },
  transcriptStatus: { fontFamily: 'DMSans_400Regular', fontSize: sf(12), paddingVertical: s(6) },
  photo: { width: '100%', height: s(165), borderRadius: s(11), backgroundColor: color.lilac },
});
