import { requireOptionalNativeModule } from 'expo';
import type {
  CameraView as CameraViewType,
  scanFromURLAsync as ScanFromURLAsyncFn,
  useCameraPermissions as UseCameraPermissionsHook,
} from 'expo-camera';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Linking, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError } from '../api';
import { Button, color, Copy, Field, Icon, Notice, Quiet, Strong } from '../components/ui';
import { hapticTap } from '../haptics';
import { s, sf } from '../layout';
import { useSession } from '../session';

type CameraModule = {
  CameraView: typeof CameraViewType;
  useCameraPermissions: typeof UseCameraPermissionsHook;
  scanFromURLAsync?: typeof ScanFromURLAsyncFn;
};

function loadCameraModule(): CameraModule | null {
  if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoCamera')) return null;
  try {
    // Load lazily so older native builds without ExpoCamera do not crash on route registration.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-camera') as Partial<CameraModule>;
    if (mod.CameraView && mod.useCameraPermissions) {
      return {
        CameraView: mod.CameraView,
        useCameraPermissions: mod.useCameraPermissions,
        scanFromURLAsync: mod.scanFromURLAsync,
      };
    }
    return null;
  } catch {
    return null;
  }
}

const cameraModule = loadCameraModule();
const canPickPhotos = Platform.OS !== 'web' && Boolean(requireOptionalNativeModule('ExponentImagePicker'));

function parseScannedHaloQR(raw: string): { target: 'connect' | 'invite' | 'unknown'; code: string } {
  const value = raw.trim();
  if (!value) return { target: 'unknown', code: '' };

  const connectPath = value.match(/\/c\/([A-Za-z0-9_-]{12,})\/?/);
  if (connectPath) return { target: 'connect', code: connectPath[1] };

  if (/halo:\/\/connect/i.test(value)) {
    const match = value.match(/[?&]code=([^&\s]+)/i);
    if (match) return { target: 'connect', code: decodeURIComponent(match[1]) };
  }

  if (/halo:\/\/invite/i.test(value) || /\/invite\b/i.test(value)) {
    const match = value.match(/[?&]code=([^&\s]+)/i);
    if (match) return { target: 'invite', code: decodeURIComponent(match[1]) };
  }

  return { target: 'unknown', code: value };
}

function LiveCameraScanner({
  camera,
  manualOpen,
  photoBusy,
  photoError,
  onBarcodeScanned,
  onPickPhoto,
  onClose,
  onOpenManual,
}: {
  camera: CameraModule;
  manualOpen: boolean;
  photoBusy: boolean;
  photoError: string;
  onBarcodeScanned: (event: { data: string }) => void;
  onPickPhoto?: () => void;
  onClose: () => void;
  onOpenManual: () => void;
}) {
  const { CameraView, useCameraPermissions } = camera;
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);

  const hasCamera = Boolean(permission?.granted);

  return (
    <>
      {hasCamera ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={manualOpen ? undefined : onBarcodeScanned}
        />
      ) : null}

      <SafeAreaView edges={['top', 'bottom']} style={styles.overlay}>
        <View style={styles.topBar}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close scanner" onPress={onClose} style={styles.roundBtn}>
            <Text maxFontSizeMultiplier={1.2} style={styles.closeText}>×</Text>
          </Pressable>
          <Strong style={styles.headerLabel}>Scan QR</Strong>
          {hasCamera ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={torch ? 'Turn flash off' : 'Turn flash on'}
              onPress={() => setTorch(prev => !prev)}
              style={[styles.roundBtn, torch && styles.roundBtnOn]}
            >
              <Icon name="locate-outline" size={18} tint={torch ? color.ink : color.white} />
            </Pressable>
          ) : (
            <View style={{ width: s(44) }} />
          )}
        </View>

        {hasCamera ? (
          <View style={styles.frameZone}>
            <View style={styles.reticle}>
              <View style={[styles.corner, styles.tl]} />
              <View style={[styles.corner, styles.tr]} />
              <View style={[styles.corner, styles.bl]} />
              <View style={[styles.corner, styles.br]} />
            </View>
            <Quiet style={styles.hint}>Point at a Halo personal or Circle QR code</Quiet>
            {photoError ? <Quiet style={styles.photoErrText}>{photoError}</Quiet> : null}
          </View>
        ) : (
          <View style={styles.permCard}>
            <Icon name="qr-code-outline" size={32} tint={color.white} />
            <Text maxFontSizeMultiplier={1.15} style={styles.permTitle}>Camera access needed</Text>
            <Quiet style={styles.permSub}>
              Allow camera access to scan a friend’s Halo QR code directly, or pick a screenshot below.
            </Quiet>
            {photoError ? <Quiet style={styles.photoErrText}>{photoError}</Quiet> : null}
            {permission?.canAskAgain !== false ? (
              <Button label="Allow camera" onPress={() => void requestPermission()} />
            ) : (
              <Button label="Open settings" onPress={() => void Linking.openSettings()} />
            )}
          </View>
        )}

        <ScannerBottomBar
          onOpenManual={onOpenManual}
          onPickPhoto={onPickPhoto}
          photoBusy={photoBusy}
        />
      </SafeAreaView>
    </>
  );
}

function ScannerBottomBar({
  onOpenManual,
  onPickPhoto,
  photoBusy,
}: {
  onOpenManual: () => void;
  onPickPhoto?: () => void;
  photoBusy?: boolean;
}) {
  return (
    <View style={styles.bottomBar}>
      <Pressable
        accessibilityRole="button"
        onPress={onOpenManual}
        style={({ pressed }) => [styles.manualPill, pressed && { opacity: 0.78 }]}
      >
        <Strong style={styles.manualPillText}>Enter code instead</Strong>
      </Pressable>
      <View style={styles.secondaryRow}>
        {onPickPhoto ? (
          <Pressable
            accessibilityRole="button"
            disabled={photoBusy}
            onPress={onPickPhoto}
            style={({ pressed }) => [styles.secondaryAction, photoBusy && { opacity: 0.5 }, pressed && { opacity: 0.78 }]}
          >
            <Icon name="image-outline" size={16} tint={color.white} />
            <Strong style={styles.showMyQrText}>{photoBusy ? 'Scanning…' : 'From photos'}</Strong>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => router.replace('/my-qr')}
          style={({ pressed }) => [styles.secondaryAction, pressed && { opacity: 0.78 }]}
        >
          <Icon name="qr-code-outline" size={16} tint={color.white} />
          <Strong style={styles.showMyQrText}>Show my QR</Strong>
        </Pressable>
      </View>
    </View>
  );
}

export default function ScanQRScreen() {
  const { api } = useSession();
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [error, setError] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const handledRef = useRef(false);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/my-qr'));

  const routeCode = async (raw: string) => {
    if (!api || checking) return;
    const parsed = parseScannedHaloQR(raw);
    if (!parsed.code) return;

    if (parsed.target === 'connect') {
      router.replace({ pathname: '/connect', params: { code: parsed.code } });
      return;
    }
    if (parsed.target === 'invite') {
      router.replace({ pathname: '/invite', params: { code: parsed.code } });
      return;
    }

    // Ambiguous 8-character code: probe personal connect first, otherwise try Circle invite.
    setChecking(true);
    setError('');
    try {
      await api.previewConnect(parsed.code);
      router.replace({ pathname: '/connect', params: { code: parsed.code } });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404 && /paused/i.test(err.message)) {
        setError(err.message);
        return;
      }
      if (err instanceof ApiError && err.status === 404) {
        router.replace({ pathname: '/invite', params: { code: parsed.code } });
        return;
      }
      setError('Can’t reach Halo right now. Check your connection and try again.');
    } finally {
      setChecking(false);
    }
  };

  const onBarcodeScanned = ({ data }: { data: string }) => {
    if (handledRef.current || manualOpen) return;
    handledRef.current = true;
    setPhotoError('');
    hapticTap();
    void routeCode(data).finally(() => {
      setTimeout(() => { handledRef.current = false; }, 1600);
    });
  };

  const pickPhotoAndScan = async () => {
    if (!cameraModule?.scanFromURLAsync || !canPickPhotos || photoBusy) return;
    setPhotoError('');
    setPhotoBusy(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ImagePicker = require('expo-image-picker') as typeof import('expo-image-picker');
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setPhotoError('Allow photo access to scan a saved QR screenshot.');
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 1,
      });
      if (picked.canceled || !picked.assets?.[0]?.uri) return;
      const results = await cameraModule.scanFromURLAsync(picked.assets[0].uri, ['qr']);
      const data = results.find(item => item.data?.trim())?.data;
      if (!data) {
        setPhotoError('Couldn’t find a QR code in that photo. Try a clearer screenshot.');
        return;
      }
      hapticTap();
      await routeCode(data);
    } catch {
      setPhotoError('Couldn’t read that photo. Try entering the code instead.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const submitManual = () => {
    if (!manualCode.trim()) return;
    void routeCode(manualCode.trim());
  };

  const isWeb = Platform.OS === 'web';
  const showPhotoScan = Boolean(cameraModule?.scanFromURLAsync && canPickPhotos);

  return (
    <View style={styles.root}>
      {cameraModule ? (
        <LiveCameraScanner
          camera={cameraModule}
          manualOpen={manualOpen}
          photoBusy={photoBusy}
          photoError={photoError}
          onBarcodeScanned={onBarcodeScanned}
          onPickPhoto={showPhotoScan ? () => void pickPhotoAndScan() : undefined}
          onClose={back}
          onOpenManual={() => setManualOpen(true)}
        />
      ) : (
        <SafeAreaView edges={['top', 'bottom']} style={styles.overlay}>
          <View style={styles.topBar}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close scanner" onPress={back} style={styles.roundBtn}>
              <Text maxFontSizeMultiplier={1.2} style={styles.closeText}>×</Text>
            </Pressable>
            <Strong style={styles.headerLabel}>Scan QR</Strong>
            <View style={{ width: s(44) }} />
          </View>

          <View style={styles.permCard}>
            <Icon name="qr-code-outline" size={32} tint={color.white} />
            <Text maxFontSizeMultiplier={1.15} style={styles.permTitle}>
              {isWeb ? 'Enter a code to connect' : 'Camera scanner needs an app update'}
            </Text>
            <Quiet style={styles.permSub}>
              {isWeb
                ? 'Paste a Halo link or 8-character code below.'
                : 'This installed build does not include the camera scanner module yet. Install the latest Halo build to scan QR codes, or enter a code below.'}
            </Quiet>
          </View>

          <ScannerBottomBar onOpenManual={() => setManualOpen(true)} />
        </SafeAreaView>
      )}

      <Modal transparent visible={manualOpen} animationType="fade" onRequestClose={() => setManualOpen(false)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalScrim} onPress={() => setManualOpen(false)} />
          <View style={styles.modalSheet}>
            <Text maxFontSizeMultiplier={1.12} style={styles.modalTitle}>Enter Halo code</Text>
            <Copy>Paste a personal link, Circle invite link, or 8-character code.</Copy>
            <Field
              label="Code or link"
              placeholder="e.g. ABCD-1234"
              autoCapitalize="characters"
              autoCorrect={false}
              value={manualCode}
              onChangeText={setManualCode}
              onSubmitEditing={submitManual}
            />
            <Notice text={error} />
            <Button label="Continue" icon="arrow-forward" busy={checking} disabled={!manualCode.trim()} onPress={submitManual} />
            <Button label="Cancel" variant="link" onPress={() => setManualOpen(false)} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#120E24' },
  overlay: { flex: 1, justifyContent: 'space-between', paddingHorizontal: s(20), paddingVertical: s(12) },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roundBtn: {
    width: s(44),
    height: s(44),
    borderRadius: s(22),
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundBtnOn: { backgroundColor: color.white, borderColor: color.white },
  closeText: { color: color.white, fontSize: sf(26), lineHeight: sf(28) },
  headerLabel: { color: color.white, fontSize: sf(16) },
  frameZone: { alignItems: 'center', gap: s(20) },
  reticle: { width: s(244), height: s(244), position: 'relative' },
  corner: { position: 'absolute', width: s(34), height: s(34), borderColor: '#FFFFFF' },
  tl: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: s(16) },
  tr: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: s(16) },
  bl: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: s(16) },
  br: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: s(16) },
  hint: { color: '#EAE3F7', fontSize: sf(14), textAlign: 'center' },
  photoErrText: { color: '#FFD6D2', fontSize: sf(13), textAlign: 'center', maxWidth: s(290) },
  permCard: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    borderRadius: s(22),
    padding: s(22),
    alignItems: 'center',
    gap: s(12),
  },
  permTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(24), color: color.white, textAlign: 'center' },
  permSub: { color: '#D6CEE8', textAlign: 'center' },
  bottomBar: { gap: s(10), paddingBottom: s(8), alignItems: 'center' },
  manualPill: {
    width: '100%',
    minHeight: s(50),
    borderRadius: s(14),
    backgroundColor: color.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  manualPillText: { color: color.ink, fontSize: sf(15) },
  secondaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(20) },
  secondaryAction: { flexDirection: 'row', alignItems: 'center', gap: s(7), minHeight: s(44), paddingHorizontal: s(10) },
  showMyQrText: { color: color.white, fontSize: sf(14.5) },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0E0A1EA6' },
  modalScrim: { flex: 1 },
  modalSheet: {
    backgroundColor: '#FFFCFA',
    borderTopLeftRadius: s(26),
    borderTopRightRadius: s(26),
    padding: s(22),
    paddingBottom: s(34),
    gap: s(12),
  },
  modalTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: sf(24), color: color.ink },
});
