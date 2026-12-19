import { requireOptionalNativeModule } from 'expo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import type { ChatMedia } from '../api';
import {
  compressImageWeb,
  isSupportedRasterDataUrl,
  normalizePostcardImage,
} from '../postcard-image';
import { color, Quiet } from './ui';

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

export function ChatVoiceRecorder({ onCancel, onReady }: {
  onCancel: () => void; onReady: (media: ChatMedia) => void;
}) {
  const audio = loadAudioModule();
  if (!audio) {
    return (
      <View style={styles.recorder}>
        <View style={styles.copy}>
          <Text style={styles.label}>Voice notes need an updated build</Text>
          <Quiet>You can still send text or photos right now.</Quiet>
        </View>
        <Pressable accessibilityRole="button" onPress={onCancel} style={styles.action}>
          <Text style={styles.link}>Close</Text>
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
        <Text style={styles.label}>
          {phase === 'recording' ? 'Recording - ' + clock(elapsed) : phase === 'error' ? 'Recording unavailable' : 'Preparing recording...'}
        </Text>
        <Quiet>{error || 'Voice message - up to 1 minute'}</Quiet>
      </View>
      <Pressable accessibilityRole="button" onPress={onCancel} style={styles.action}>
        <Text style={styles.link}>Cancel</Text>
      </Pressable>
      {phase === 'recording' ? (
        <Pressable accessibilityRole="button" onPress={() => void finish()} style={styles.stop}>
          <Text style={styles.stopText}>Stop</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function VoicePlayer({ audio, source, duration }: {
  audio: ExpoAudioModule; source: string; duration: number;
}) {
  const player = audio.useAudioPlayer(source);
  const status = audio.useAudioPlayerStatus(player);
  async function toggle() {
    if (status.playing) player.pause();
    else {
      if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.1)) await player.seekTo(0);
      player.play();
    }
  }
  const total = status.duration > 0 ? status.duration : duration / 1000;
  const fraction = total ? Math.min(1, status.currentTime / total) : 0;
  return (
    <View style={styles.voiceRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={status.playing ? 'Pause voice message' : 'Play voice message'}
        onPress={() => void toggle()}
        style={styles.play}
      >
        <Text style={styles.stopText}>{status.playing ? 'Pause' : 'Play'}</Text>
      </Pressable>
      <View style={styles.copy}>
        <View style={styles.track}><View style={[styles.fill, { width: (fraction * 100) + '%' as `${number}%` }]} /></View>
        <Quiet style={{ fontSize: 12 }}>{clock(status.currentTime > 0 ? status.currentTime * 1000 : duration)}</Quiet>
      </View>
    </View>
  );
}

export function ChatVoiceMessage({ media, id }: { media: ChatMedia; id: number }) {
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
      <Quiet style={{ fontSize: 13 }}>
        Voice message ({clock(media.duration_ms ?? 0)}) · update app to play
      </Quiet>
    );
  }
  if (failed) return <Quiet>Could not load voice message.</Quiet>;
  return source ? <VoicePlayer audio={audio} source={source} duration={media.duration_ms ?? 0} /> : null;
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
  recorder: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 16, backgroundColor: color.rose },
  copy: { flex: 1, minWidth: 0, gap: 4 },
  label: { fontFamily: 'DMSans_700Bold', color: color.red, fontSize: 14 },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  link: { fontFamily: 'DMSans_700Bold', color: color.violet, fontSize: 13 },
  stop: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: color.red, borderRadius: 22 },
  stopText: { color: color.white, fontFamily: 'DMSans_700Bold' },
  voiceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 190 },
  play: { minHeight: 40, paddingHorizontal: 10, borderRadius: 20, backgroundColor: color.violet, alignItems: 'center', justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: '#D4C5EA', overflow: 'hidden' },
  fill: { height: 4, backgroundColor: color.violet },
  photo: { width: '100%', height: 165, borderRadius: 11, backgroundColor: color.lilac },
});
