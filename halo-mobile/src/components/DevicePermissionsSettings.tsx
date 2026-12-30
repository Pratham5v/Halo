import { requireOptionalNativeModule } from 'expo';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';

import { s, sf } from '../layout';
import { useSeasonalTheme } from '../seasonal-theme';
import { Button, color, Icon, Page, Quiet, Strong, type IconName } from './ui';

type PermStatus = 'granted' | 'denied' | 'undetermined' | 'unavailable';

type PermItem = {
  id: 'notifications' | 'location' | 'background_location' | 'contacts' | 'photos' | 'microphone';
  title: string;
  detail: string;
  icon: IconName;
  status: PermStatus;
  canAskAgain: boolean;
};

type PermResult = { granted?: boolean; status?: string; canAskAgain?: boolean };

function mapStatus(res: PermResult): { status: PermStatus; canAskAgain: boolean } {
  if (res.granted || res.status === 'granted') {
    return { status: 'granted', canAskAgain: true };
  }
  const canAskAgain = res.canAskAgain !== false;
  if (res.status === 'denied') {
    return { status: 'denied', canAskAgain };
  }
  return { status: 'undetermined', canAskAgain };
}

async function readAllPermissions(): Promise<PermItem[]> {
  const items: PermItem[] = [];

  // Notifications
  try {
    if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoNotificationPermissionsModule')) {
      items.push({
        id: 'notifications',
        title: 'Notifications',
        detail: 'Journey updates, check-in reminders & SOS alerts',
        icon: 'mail-outline',
        status: 'unavailable',
        canAskAgain: false,
      });
    } else {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Notifications: typeof import('expo-notifications') = require('expo-notifications');
      const res = await Notifications.getPermissionsAsync();
      items.push({
        id: 'notifications',
        title: 'Notifications',
        detail: 'Journey updates, check-in reminders & SOS alerts',
        icon: 'mail-outline',
        ...mapStatus(res),
      });
    }
  } catch {
    items.push({
      id: 'notifications',
      title: 'Notifications',
      detail: 'Journey updates, check-in reminders & SOS alerts',
      icon: 'mail-outline',
      status: 'undetermined',
      canAskAgain: true,
    });
  }

  // Foreground + background location
  try {
    if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoLocation')) {
      items.push(
        {
          id: 'location',
          title: 'Location',
          detail: 'Route previews, city search & SOS location',
          icon: 'locate-outline',
          status: 'unavailable',
          canAskAgain: false,
        },
        {
          id: 'background_location',
          title: 'Background location',
          detail: 'Optional live location while a trip is active',
          icon: 'pin-outline',
          status: 'unavailable',
          canAskAgain: false,
        },
      );
    } else {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Location: typeof import('expo-location') = require('expo-location');
      const fg = await Location.getForegroundPermissionsAsync();
      const bg = await Location.getBackgroundPermissionsAsync();
      items.push(
        {
          id: 'location',
          title: 'Location',
          detail: 'Route previews, city search & SOS location',
          icon: 'locate-outline',
          ...mapStatus(fg),
        },
        {
          id: 'background_location',
          title: 'Background location',
          detail: 'Optional live location while a trip is active',
          icon: 'pin-outline',
          ...mapStatus(bg),
        },
      );
    }
  } catch {
    items.push(
      {
        id: 'location',
        title: 'Location',
        detail: 'Route previews, city search & SOS location',
        icon: 'locate-outline',
        status: 'undetermined',
        canAskAgain: true,
      },
      {
        id: 'background_location',
        title: 'Background location',
        detail: 'Optional live location while a trip is active',
        icon: 'pin-outline',
        status: 'undetermined',
        canAskAgain: true,
      },
    );
  }

  // Contacts
  try {
    if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoContacts')) {
      items.push({
        id: 'contacts',
        title: 'Contacts',
        detail: 'Pick emergency contacts from your phone',
        icon: 'people-outline',
        status: 'unavailable',
        canAskAgain: false,
      });
    } else {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Contacts: typeof import('expo-contacts') = require('expo-contacts');
      const res = await Contacts.getPermissionsAsync();
      items.push({
        id: 'contacts',
        title: 'Contacts',
        detail: 'Pick emergency contacts from your phone',
        icon: 'people-outline',
        ...mapStatus(res),
      });
    }
  } catch {
    items.push({
      id: 'contacts',
      title: 'Contacts',
      detail: 'Pick emergency contacts from your phone',
      icon: 'people-outline',
      status: 'undetermined',
      canAskAgain: true,
    });
  }

  // Photos / Media library
  try {
    if (Platform.OS === 'web' || !requireOptionalNativeModule('ExponentImagePicker')) {
      items.push({
        id: 'photos',
        title: 'Photos',
        detail: 'Profile photo, chat photos & local saved docs',
        icon: 'image-outline',
        status: 'unavailable',
        canAskAgain: false,
      });
    } else {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ImagePicker: typeof import('expo-image-picker') = require('expo-image-picker');
      const res = await ImagePicker.getMediaLibraryPermissionsAsync();
      items.push({
        id: 'photos',
        title: 'Photos',
        detail: 'Profile photo, chat photos & local saved docs',
        icon: 'image-outline',
        ...mapStatus(res),
      });
    }
  } catch {
    items.push({
      id: 'photos',
      title: 'Photos',
      detail: 'Profile photo, chat photos & local saved docs',
      icon: 'image-outline',
      status: 'undetermined',
      canAskAgain: true,
    });
  }

  // Microphone
  try {
    if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoAudio')) {
      items.push({
        id: 'microphone',
        title: 'Microphone',
        detail: 'Optional voice notes in circle chats',
        icon: 'microphone-outline',
        status: 'unavailable',
        canAskAgain: false,
      });
    } else {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Audio: typeof import('expo-audio') = require('expo-audio');
      const res = await Audio.getRecordingPermissionsAsync();
      items.push({
        id: 'microphone',
        title: 'Microphone',
        detail: 'Optional voice notes in circle chats',
        icon: 'microphone-outline',
        ...mapStatus(res),
      });
    }
  } catch {
    items.push({
      id: 'microphone',
      title: 'Microphone',
      detail: 'Optional voice notes in circle chats',
      icon: 'microphone-outline',
      status: 'undetermined',
      canAskAgain: true,
    });
  }

  return items;
}

async function requestPermission(id: PermItem['id']): Promise<boolean> {
  try {
    if (id === 'notifications') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Notifications: typeof import('expo-notifications') = require('expo-notifications');
      const res = await Notifications.requestPermissionsAsync();
      return Boolean(res.granted || res.status === 'granted');
    }
    if (id === 'location') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Location: typeof import('expo-location') = require('expo-location');
      const res = await Location.requestForegroundPermissionsAsync();
      return Boolean(res.granted);
    }
    if (id === 'background_location') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Location: typeof import('expo-location') = require('expo-location');
      const fg = await Location.requestForegroundPermissionsAsync();
      if (!fg.granted) return false;
      const bg = await Location.requestBackgroundPermissionsAsync();
      return Boolean(bg.granted);
    }
    if (id === 'contacts') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Contacts: typeof import('expo-contacts') = require('expo-contacts');
      const res = await Contacts.requestPermissionsAsync();
      return Boolean(res.granted);
    }
    if (id === 'photos') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ImagePicker: typeof import('expo-image-picker') = require('expo-image-picker');
      const res = await ImagePicker.requestMediaLibraryPermissionsAsync();
      return Boolean(res.granted);
    }
    if (id === 'microphone') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Audio: typeof import('expo-audio') = require('expo-audio');
      const res = await Audio.requestRecordingPermissionsAsync();
      return Boolean(res.granted);
    }
  } catch {
    return false;
  }
  return false;
}

export function DevicePermissionsSettings({ onBack }: { onBack: () => void }) {
  const seasonal = useSeasonalTheme();
  const [items, setItems] = useState<PermItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busyId, setBusyId] = useState<PermItem['id'] | null>(null);

  const load = useCallback(async () => {
    const next = await readAllPermissions();
    setItems(next);
    setLoaded(true);
  }, []);

  useEffect(() => {
    let active = true;
    void readAllPermissions().then(next => {
      if (!active) return;
      setItems(next);
      setLoaded(true);
    });
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') void load();
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [load]);

  const available = items.filter(item => item.status !== 'unavailable');
  const grantedItems = available.filter(item => item.status === 'granted');
  const remainingItems = available.filter(item => item.status !== 'granted');

  const handlePress = async (item: PermItem) => {
    if (busyId || item.status === 'unavailable') return;
    if (item.status === 'granted' || !item.canAskAgain) {
      void Linking.openSettings().catch(() => undefined);
      return;
    }
    setBusyId(item.id);
    try {
      await requestPermission(item.id);
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const renderRow = (item: PermItem, idx: number) => {
    const granted = item.status === 'granted';
    const busy = busyId === item.id;
    const badgeLabel = busy
      ? 'Opening…'
      : granted
        ? 'Allowed'
        : !item.canAskAgain
          ? 'Settings'
          : 'Enable';
    return (
      <Pressable
        key={item.id}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}, ${granted ? 'Allowed' : 'Not enabled'}`}
        onPress={() => void handlePress(item)}
        style={({ pressed }) => [styles.row, idx > 0 && styles.divider, pressed && styles.pressed]}
      >
        <View
          style={[
            styles.iconCircle,
            { backgroundColor: granted ? '#E4F2ED' : seasonal.accentSoft },
          ]}
        >
          <Icon
            name={item.icon}
            size={18}
            tint={granted ? '#16745D' : seasonal.accent}
          />
        </View>
        <View style={styles.rowCopy}>
          <Strong style={styles.rowTitle}>{item.title}</Strong>
          <Quiet style={styles.rowDetail}>{item.detail}</Quiet>
        </View>
        <View
          style={[
            styles.badge,
            granted
              ? styles.badgeAllowed
              : { backgroundColor: seasonal.accentSoft },
          ]}
        >
          <Strong
            style={{
              ...styles.badgeText,
              color: granted ? '#16745D' : seasonal.accentText,
            }}
          >
            {badgeLabel}
          </Strong>
        </View>
      </Pressable>
    );
  };

  return (
    <Page headerTitle="Device permissions" onBack={onBack} contentStyle={styles.content}>
      <View style={[styles.summaryCard, { backgroundColor: seasonal.accentSoft, borderColor: seasonal.accentBorder }]}>
        <Strong style={{ fontSize: sf(15), color: seasonal.accentText }}>
          {loaded
            ? `${grantedItems.length} of ${available.length} permissions enabled`
            : 'Checking permissions…'}
        </Strong>
        <Quiet style={{ fontSize: sf(12.5), lineHeight: sf(18), color: color.ink }}>
          {loaded
            ? remainingItems.length === 0
              ? 'Everything Halo uses is turned on.'
              : 'Tap any permission below to turn it on, or open system settings.'
            : 'Reading live status from this device.'}
        </Quiet>
      </View>

      {remainingItems.length > 0 ? (
        <View style={styles.section}>
          <Strong style={styles.sectionTitle}>Not enabled yet</Strong>
          <View style={styles.card}>
            {remainingItems.map((item, idx) => renderRow(item, idx))}
          </View>
        </View>
      ) : null}

      {grantedItems.length > 0 ? (
        <View style={styles.section}>
          <Strong style={styles.sectionTitle}>Enabled</Strong>
          <View style={styles.card}>
            {grantedItems.map((item, idx) => renderRow(item, idx))}
          </View>
        </View>
      ) : null}

      <Button
        variant="secondary"
        label="Open system settings"
        onPress={() => void Linking.openSettings().catch(() => undefined)}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: s(28), gap: s(15) },
  summaryCard: {
    borderWidth: 1,
    borderRadius: s(16),
    paddingHorizontal: s(15),
    paddingVertical: s(13),
    gap: 3,
  },
  section: { gap: s(8) },
  sectionTitle: { fontSize: sf(14.5), color: color.ink },
  card: {
    backgroundColor: '#FFFCFA',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: s(16),
    paddingHorizontal: s(13),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(11),
    paddingVertical: s(12),
  },
  divider: { borderTopWidth: 1, borderColor: '#EFE7F2' },
  iconCircle: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: { flex: 1, minWidth: 0, gap: 1 },
  rowTitle: { fontSize: sf(14.5), color: color.ink },
  rowDetail: { fontSize: sf(12.5), lineHeight: sf(17) },
  badge: {
    paddingHorizontal: s(11),
    paddingVertical: s(5),
    borderRadius: 999,
  },
  badgeAllowed: { backgroundColor: '#E4F2ED' },
  badgeText: { fontSize: sf(12), lineHeight: sf(16) },
  pressed: { opacity: 0.78 },
});
