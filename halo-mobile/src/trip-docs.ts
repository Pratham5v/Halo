import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { compressImageWeb } from './postcard-image';

export type TripDocSlotId = 'passport' | 'visa' | 'hotel' | 'ticket';

export type TripDocSlot = {
  id: TripDocSlotId;
  title: string;
  subtitle: string;
};

export const TRIP_DOC_SLOTS: TripDocSlot[] = [
  { id: 'passport', title: 'Passport', subtitle: 'Photo & details page' },
  { id: 'visa', title: 'Visa', subtitle: 'Entry permit or e-visa' },
  { id: 'hotel', title: 'Hotel voucher', subtitle: 'Address & booking reference' },
  { id: 'ticket', title: 'Return ticket', subtitle: 'Flight or onward confirmation' },
];

export type SavedTripDoc = {
  id: TripDocSlotId;
  uri: string;
  addedAt: string;
  localCopy?: boolean;
};

type ExpoFileSystemModule = typeof import('expo-file-system');

function docsKey(userId: number) {
  return `halo.trip-docs.${userId}`;
}

function webBlobKey(userId: number, slotId: TripDocSlotId) {
  return `halo.trip-doc-img.${userId}.${slotId}`;
}

function loadFileSystem(): ExpoFileSystemModule | null {
  if (Platform.OS === 'web') return null;
  try {
    if (!requireOptionalNativeModule('FileSystem')) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-file-system') as ExpoFileSystemModule;
  } catch {
    return null;
  }
}

export async function readTripDocs(userId: number): Promise<SavedTripDoc[]> {
  try {
    const raw =
      Platform.OS === 'web'
        ? globalThis.localStorage?.getItem(docsKey(userId))
        : await SecureStore.getItemAsync(docsKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const items: SavedTripDoc[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const id = entry.id as TripDocSlotId;
      if (!TRIP_DOC_SLOTS.some(s => s.id === id)) continue;
      let uri = typeof entry.uri === 'string' ? entry.uri : '';
      if (Platform.OS === 'web') {
        uri = globalThis.localStorage?.getItem(webBlobKey(userId, id)) || uri;
      }
      if (!uri) continue;
      items.push({
        id,
        uri,
        addedAt: typeof entry.addedAt === 'string' ? entry.addedAt : '',
        localCopy: Boolean(entry.localCopy),
      });
    }
    return items;
  } catch {
    return [];
  }
}

async function writeDocsMeta(userId: number, docs: SavedTripDoc[]): Promise<void> {
  // Keep metadata compact so SecureStore always stays well under Android's 2048-byte entry limit.
  const compact = docs.map(d => ({
    id: d.id,
    uri: Platform.OS === 'web' ? 'web-local' : d.uri,
    addedAt: d.addedAt,
    localCopy: Boolean(d.localCopy),
  }));
  const payload = JSON.stringify(compact);
  if (Platform.OS === 'web') {
    if (docs.length === 0) globalThis.localStorage?.removeItem(docsKey(userId));
    else globalThis.localStorage?.setItem(docsKey(userId), payload);
    return;
  }
  if (docs.length === 0) {
    await SecureStore.deleteItemAsync(docsKey(userId)).catch(() => undefined);
  } else {
    await SecureStore.setItemAsync(docsKey(userId), payload);
  }
}

export async function pickAndSaveTripDoc(
  userId: number,
  slotId: TripDocSlotId,
): Promise<{ docs: SavedTripDoc[] | null; error: string | null }> {
  if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExponentImagePicker')) {
    return { docs: null, error: 'Photo picker isn’t available on this build yet.' };
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ImagePicker: typeof import('expo-image-picker') = require('expo-image-picker');
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      return { docs: null, error: 'Allow photo access to save a document on this phone.' };
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: Platform.OS === 'web' ? 0.85 : 0.7,
      base64: Platform.OS === 'web',
    });
    if (picked.canceled || !picked.assets?.[0]) {
      return { docs: null, error: null };
    }
    const asset = picked.assets[0];
    let savedUri = asset.uri;
    let localCopy = false;

    if (Platform.OS === 'web') {
      const rawUrl = asset.base64
        ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`
        : asset.uri;
      const compressed = await compressImageWeb(rawUrl, 1200, 0.72);
      globalThis.localStorage?.setItem(webBlobKey(userId, slotId), compressed);
      savedUri = compressed;
      localCopy = true;
    } else {
      const fs = loadFileSystem();
      if (fs && asset.uri) {
        try {
          const dir = new fs.Directory(fs.Paths.document, 'halo-trip-docs');
          if (!dir.exists) dir.create({ intermediates: true });
          const dest = new fs.File(dir, `doc-${userId}-${slotId}.jpg`);
          if (dest.exists) dest.delete();
          new fs.File(asset.uri).copy(dest);
          savedUri = dest.uri;
          localCopy = true;
        } catch {
          // Keep original picker URI if copying fails.
        }
      }
    }

    const existing = await readTripDocs(userId);
    const entry: SavedTripDoc = {
      id: slotId,
      uri: savedUri,
      addedAt: new Date().toLocaleDateString([], { day: 'numeric', month: 'short' }),
      localCopy,
    };
    const next = [...existing.filter(d => d.id !== slotId), entry];
    await writeDocsMeta(userId, next);
    return { docs: next, error: null };
  } catch {
    return { docs: null, error: 'Could not save document on this phone right now.' };
  }
}

export async function removeTripDoc(
  userId: number,
  slotId: TripDocSlotId,
): Promise<SavedTripDoc[]> {
  const existing = await readTripDocs(userId);
  const target = existing.find(d => d.id === slotId);
  if (target) {
    if (Platform.OS === 'web') {
      globalThis.localStorage?.removeItem(webBlobKey(userId, slotId));
    } else if (target.localCopy) {
      const fs = loadFileSystem();
      if (fs) {
        try {
          const file = new fs.File(target.uri);
          if (file.exists) file.delete();
        } catch {
          // Ignore missing file on cleanup.
        }
      }
    }
  }
  const next = existing.filter(d => d.id !== slotId);
  await writeDocsMeta(userId, next);
  return next;
}

export async function clearTripDocs(userId: number): Promise<void> {
  const existing = await readTripDocs(userId);
  for (const doc of existing) {
    if (Platform.OS === 'web') {
      globalThis.localStorage?.removeItem(webBlobKey(userId, doc.id));
    } else if (doc.localCopy) {
      const fs = loadFileSystem();
      if (fs) {
        try {
          const file = new fs.File(doc.uri);
          if (file.exists) file.delete();
        } catch {
          // Ignore cleanup errors.
        }
      }
    }
  }
  await writeDocsMeta(userId, []);
}
