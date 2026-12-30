import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { compressImageWeb } from './postcard-image';

export type DocRegion = 'IN' | 'AE' | 'GB' | 'US' | 'SG' | 'DEFAULT';

export type PersonalDocSlot = {
  id: string;
  title: string;
  subtitle: string;
  kind: 'passport' | 'id' | 'license' | 'insurance' | 'custom';
};

export type SavedPersonalDoc = {
  id: string;
  title: string;
  uri: string;
  addedAt: string;
  localCopy?: boolean;
  isCustom?: boolean;
};

type StoredDocMeta = {
  id: string;
  title: string;
  addedAt: string;
  localCopy: boolean;
  isCustom: boolean;
  fileName?: string;
  uri?: string;
};

type ExpoFileSystemModule = typeof import('expo-file-system');

const DOCS_DIR = 'halo-personal-docs';

const TIMEZONE_TO_REGION: Record<string, DocRegion> = {
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'Asia/Dubai': 'AE',
  'Asia/Abu_Dhabi': 'AE',
  'Europe/London': 'GB',
  'Asia/Singapore': 'SG',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Phoenix': 'US',
  'America/Anchorage': 'US',
  'Pacific/Honolulu': 'US',
};

export function detectDocRegion(phoneNumber?: string | null): DocRegion {
  const compact = (phoneNumber ?? '').replace(/[\s()-]/g, '');
  if (compact.startsWith('+971')) return 'AE';
  if (compact.startsWith('+91')) return 'IN';
  if (compact.startsWith('+44')) return 'GB';
  if (compact.startsWith('+65')) return 'SG';
  if (compact.startsWith('+1')) return 'US';

  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions();
    if (resolved.timeZone && TIMEZONE_TO_REGION[resolved.timeZone]) {
      return TIMEZONE_TO_REGION[resolved.timeZone];
    }
    const localeParts = (resolved.locale ?? '').split(/[-_]/);
    const regionTag = localeParts.length > 1 ? localeParts[localeParts.length - 1].toUpperCase() : '';
    if (regionTag === 'IN' || regionTag === 'AE' || regionTag === 'GB' || regionTag === 'US' || regionTag === 'SG') {
      return regionTag;
    }
  } catch {
    // Fallback to generic default slots below.
  }
  return 'DEFAULT';
}

export function getDefaultPersonalDocSlots(region: DocRegion): PersonalDocSlot[] {
  const passport: PersonalDocSlot = {
    id: 'passport',
    title: 'Passport',
    subtitle: 'Photo & details page',
    kind: 'passport',
  };
  const nationalId: PersonalDocSlot =
    region === 'IN'
      ? { id: 'national_id', title: 'Aadhaar', subtitle: 'Front & back or e-Aadhaar', kind: 'id' }
      : region === 'AE'
        ? { id: 'national_id', title: 'Emirates ID', subtitle: 'Front & back copy', kind: 'id' }
        : region === 'GB'
          ? { id: 'national_id', title: 'National ID / BRP', subtitle: 'Government photo ID', kind: 'id' }
          : region === 'SG'
            ? { id: 'national_id', title: 'NRIC / FIN', subtitle: 'Identity card copy', kind: 'id' }
            : region === 'US'
              ? { id: 'national_id', title: 'State ID', subtitle: 'Government-issued photo ID', kind: 'id' }
              : { id: 'national_id', title: 'Government ID', subtitle: 'National identity card', kind: 'id' };
  const license: PersonalDocSlot = {
    id: 'license',
    title: 'Driver’s license',
    subtitle: 'Front & back copy',
    kind: 'license',
  };
  const insurance: PersonalDocSlot = {
    id: 'insurance',
    title: 'Health insurance',
    subtitle: 'Policy card or member ID',
    kind: 'insurance',
  };
  const extras: PersonalDocSlot[] =
    region === 'IN'
      ? [{ id: 'secondary_id', title: 'PAN card', subtitle: 'Tax ID copy', kind: 'id' }]
      : region === 'AE'
        ? [{ id: 'secondary_id', title: 'Residence visa', subtitle: 'Entry permit or visa copy', kind: 'id' }]
        : [];
  return [passport, nationalId, license, insurance, ...extras];
}

function metaKey(userId: number) {
  return `halo.personal-docs.${userId}`;
}

function webBlobKey(userId: number, docId: string) {
  return `halo.personal-doc-img.${userId}.${docId}`;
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

function ensureDocsDir(fs: ExpoFileSystemModule) {
  const dir = new fs.Directory(fs.Paths.document, DOCS_DIR);
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

function safeFileSegment(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, '');
}

async function readMetaList(userId: number): Promise<StoredDocMeta[]> {
  let raw: string | null | undefined = null;
  if (Platform.OS === 'web') {
    raw = globalThis.localStorage?.getItem(metaKey(userId));
  } else {
    const fs = loadFileSystem();
    if (fs) {
      try {
        const file = new fs.File(fs.Paths.document, DOCS_DIR, `index-${userId}.json`);
        if (file.exists) {
          raw = await file.text();
        }
      } catch {
        raw = null;
      }
    }
    if (!raw) {
      raw = await SecureStore.getItemAsync(metaKey(userId)).catch(() => null);
    }
  }
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is StoredDocMeta =>
        Boolean(entry && typeof entry === 'object' && typeof entry.id === 'string' && typeof entry.title === 'string'),
    );
  } catch {
    return [];
  }
}

async function writeMetaList(userId: number, items: StoredDocMeta[]): Promise<void> {
  const payload = JSON.stringify(items);
  if (Platform.OS === 'web') {
    if (items.length === 0) globalThis.localStorage?.removeItem(metaKey(userId));
    else globalThis.localStorage?.setItem(metaKey(userId), payload);
    return;
  }
  const fs = loadFileSystem();
  if (fs) {
    try {
      const dir = ensureDocsDir(fs);
      const indexFile = new fs.File(dir, `index-${userId}.json`);
      if (items.length === 0) {
        if (indexFile.exists) indexFile.delete();
      } else {
        if (!indexFile.exists) indexFile.create({ intermediates: true });
        indexFile.write(payload);
      }
      // Keep SecureStore empty once the index file holds metadata (no 2048-byte ceiling).
      await SecureStore.deleteItemAsync(metaKey(userId)).catch(() => undefined);
      return;
    } catch {
      // Fall through to SecureStore backup.
    }
  }
  if (items.length === 0) {
    await SecureStore.deleteItemAsync(metaKey(userId)).catch(() => undefined);
  } else {
    await SecureStore.setItemAsync(metaKey(userId), payload);
  }
}

export async function readPersonalDocs(userId: number): Promise<SavedPersonalDoc[]> {
  try {
    const meta = await readMetaList(userId);
    const fs = Platform.OS === 'web' ? null : loadFileSystem();
    const docs: SavedPersonalDoc[] = [];
    for (const entry of meta) {
      let uri = '';
      if (Platform.OS === 'web') {
        uri = globalThis.localStorage?.getItem(webBlobKey(userId, entry.id)) || '';
      } else if (entry.fileName && fs) {
        const file = new fs.File(fs.Paths.document, DOCS_DIR, entry.fileName);
        uri = file.exists ? file.uri : '';
      } else if (entry.uri) {
        uri = entry.uri;
      }
      if (!uri) continue;
      docs.push({
        id: entry.id,
        title: entry.title,
        uri,
        addedAt: typeof entry.addedAt === 'string' ? entry.addedAt : '',
        localCopy: Boolean(entry.localCopy),
        isCustom: Boolean(entry.isCustom),
      });
    }
    return docs;
  } catch {
    return [];
  }
}

export function createCustomDocId(): string {
  return `custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

export async function pickAndSavePersonalDoc(
  userId: number,
  slot: { id: string; title: string; isCustom?: boolean },
): Promise<{ docs: SavedPersonalDoc[] | null; error: string | null }> {
  if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExponentImagePicker')) {
    return { docs: null, error: 'Photo picker isn’t available on this build yet.' };
  }
  const cleanTitle = slot.title.trim().slice(0, 40);
  if (!cleanTitle) {
    return { docs: null, error: 'Enter a name for this document.' };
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
      quality: Platform.OS === 'web' ? 0.85 : 0.72,
      base64: Platform.OS === 'web',
    });
    if (picked.canceled || !picked.assets?.[0]) {
      return { docs: null, error: null };
    }
    const asset = picked.assets[0];
    let localCopy = false;
    let fileName: string | undefined;
    let fallbackUri: string | undefined;

    if (Platform.OS === 'web') {
      const rawUrl = asset.base64
        ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`
        : asset.uri;
      const compressed = await compressImageWeb(rawUrl, 1200, 0.74);
      globalThis.localStorage?.setItem(webBlobKey(userId, slot.id), compressed);
      localCopy = true;
    } else {
      const fs = loadFileSystem();
      if (fs && asset.uri) {
        try {
          const dir = ensureDocsDir(fs);
          fileName = `doc-${userId}-${safeFileSegment(slot.id)}.jpg`;
          const dest = new fs.File(dir, fileName);
          if (dest.exists) dest.delete();
          new fs.File(asset.uri).copy(dest);
          localCopy = true;
        } catch {
          fileName = undefined;
          fallbackUri = asset.uri;
        }
      } else {
        fallbackUri = asset.uri;
      }
    }

    const existing = await readMetaList(userId);
    const entry: StoredDocMeta = {
      id: slot.id,
      title: cleanTitle,
      addedAt: new Date().toLocaleDateString([], { day: 'numeric', month: 'short' }),
      localCopy,
      isCustom: Boolean(slot.isCustom),
      ...(fileName ? { fileName } : {}),
      ...(fallbackUri ? { uri: fallbackUri } : {}),
    };
    const next = [...existing.filter(item => item.id !== slot.id), entry];
    await writeMetaList(userId, next);
    return { docs: await readPersonalDocs(userId), error: null };
  } catch {
    return { docs: null, error: 'Could not save this document on your phone right now.' };
  }
}

export async function removePersonalDoc(
  userId: number,
  docId: string,
): Promise<SavedPersonalDoc[]> {
  const existing = await readMetaList(userId);
  const target = existing.find(item => item.id === docId);
  if (target) {
    if (Platform.OS === 'web') {
      globalThis.localStorage?.removeItem(webBlobKey(userId, docId));
    } else if (target.localCopy && target.fileName) {
      const fs = loadFileSystem();
      if (fs) {
        try {
          const file = new fs.File(fs.Paths.document, DOCS_DIR, target.fileName);
          if (file.exists) file.delete();
        } catch {
          // Ignore cleanup errors.
        }
      }
    }
  }
  const next = existing.filter(item => item.id !== docId);
  await writeMetaList(userId, next);
  return readPersonalDocs(userId);
}
