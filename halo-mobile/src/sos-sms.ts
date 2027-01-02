import { Platform } from 'react-native';

import type { EmergencyContact, SOSLocation } from './api';
import { formatTime } from './session';

function sanitizePhone(raw?: string | null): string {
  if (!raw) return '';
  return raw.replace(/[^\d+]/g, '').trim();
}

export type SmsContactTarget = {
  id: string;
  name: string;
  phone: string;
};

export function collectSmsContacts(contacts: EmergencyContact[]): SmsContactTarget[] {
  const seen = new Set<string>();
  const targets: SmsContactTarget[] = [];
  for (const contact of contacts) {
    const cleaned = sanitizePhone(contact.phone_number);
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      targets.push({ id: contact.id, name: contact.name, phone: cleaned });
    }
  }
  return targets;
}

export function buildSosSmsMessage({
  location,
  tripSummary,
}: {
  location?: SOSLocation | null;
  tripSummary?: string | null;
}): string {
  const lines = ['SOS from Halo — I need help.'];
  if (tripSummary) {
    lines.push(`Trip: ${tripSummary}`);
  }
  if (location) {
    const mapsUrl = `https://maps.google.com/?q=${location.latitude.toFixed(6)},${location.longitude.toFixed(6)}`;
    const captured = location.captured_at ? ` (${formatTime(location.captured_at)})` : '';
    lines.push(`Location${captured}: ${mapsUrl}`);
  }
  lines.push('Sent via offline SMS fallback.');
  return lines.join('\n');
}

/**
 * Always builds a single-recipient plain SMS URI (never comma-separated Group MMS),
 * because Android Google Messages / Samsung Messages reject multi-recipient sms: URIs
 * with "Can't start a conversation" when mobile data/MMS is off.
 */
export function buildSingleSosSmsUrl({
  phone,
  location,
  tripSummary,
}: {
  phone?: string | null;
  location?: SOSLocation | null;
  tripSummary?: string | null;
}): string {
  const cleaned = sanitizePhone(phone);
  const body = encodeURIComponent(buildSosSmsMessage({ location, tripSummary }));
  if (!cleaned) {
    return `sms:?body=${body}`;
  }
  const sep = Platform.OS === 'ios' ? '&' : '?';
  return `sms:${cleaned}${sep}body=${body}`;
}
