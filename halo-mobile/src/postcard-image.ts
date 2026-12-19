import { Platform } from 'react-native';

export const ALLOWED_IMAGE_PREFIXES = [
  'data:image/jpeg;base64,',
  'data:image/png;base64,',
  'data:image/webp;base64,',
] as const;

export function isSupportedRasterDataUrl(uri: string): boolean {
  return ALLOWED_IMAGE_PREFIXES.some(prefix => uri.startsWith(prefix));
}

// ImagePicker may report the original file type after exporting compressed bytes.
export function normalizePostcardImage(uri: string): string {
  const match = /^data:image\/[^;,]+;base64,(.*)$/is.exec(uri);
  if (!match) return uri;
  const bytes = match[1].replace(/\s/g, '');
  const mime = bytes.startsWith('/9j/') ? 'image/jpeg'
    : bytes.startsWith('iVBORw0KGgo') ? 'image/png'
    : bytes.startsWith('UklGR') ? 'image/webp'
    : bytes.startsWith('R0lGOD') ? 'image/gif'
    : null;
  return mime ? 'data:' + mime + ';base64,' + bytes : uri;
}

export async function compressImageWeb(
  src: string,
  maxWidth = 960,
  quality = 0.68,
): Promise<string> {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof document === 'undefined') {
    return src;
  }
  return new Promise(resolve => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(src);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}
