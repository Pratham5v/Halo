import type { TravelPocketCheckItemRecord } from './api';

export type PhraseCategory = 'medical' | 'lost' | 'police' | 'directions' | 'stay';

export type PhraseEntry = {
  id: string;
  category: PhraseCategory;
  local: string;
  english: string;
  phonetic: string;
};

export type EmbassyInfo = {
  name: string;
  shortName: string;
  address: string;
  hours: string;
  phone: string;
  emergencyPhone?: string;
  latitude: number;
  longitude: number;
};

export type CountryPack = {
  code: string;
  name: string;
  capitalCity: string;
  languageName: string;
  timezone: string;
  emergencyNumber: string;
  emergencySummary: string;
  ambulanceNumber: string;
  policeNumber: string;
  highwayHelpline?: string;
  homeReferenceNote?: string;
  embassy?: EmbassyInfo;
  phrases: PhraseEntry[];
};

export const PORTUGAL_COUNTRY_PACK: CountryPack = {
  code: 'PT',
  name: 'Portugal',
  capitalCity: 'Lisbon',
  languageName: 'Portuguese',
  timezone: 'Europe/Lisbon',
  emergencyNumber: '112',
  emergencySummary: 'One number for police, ambulance and fire',
  ambulanceNumber: '112',
  policeNumber: '112',
  embassy: {
    name: 'Embassy of India, Lisbon',
    shortName: 'Embassy of India',
    address: 'Rua Pêro da Covilhã 16, 1400-297 Lisboa',
    hours: 'Mon–Fri · 9:00 AM to 5:30 PM',
    phone: '+351 21 304 1090',
    emergencyPhone: '+351 91 299 5771',
    latitude: 38.7037,
    longitude: -9.2108,
  },
  phrases: [
    // Medical
    {
      id: 'pt-med-doctor',
      category: 'medical',
      local: 'Preciso de um médico.',
      english: 'I need a doctor.',
      phonetic: 'preh-SEE-zoo deh oom MEH-dee-koo',
    },
    {
      id: 'pt-med-ambulance',
      category: 'medical',
      local: 'Chame uma ambulância.',
      english: 'Call an ambulance.',
      phonetic: 'SHAH-meh OO-mah ahm-boo-LAHN-syah',
    },
    {
      id: 'pt-med-allergy',
      category: 'medical',
      local: 'Sou alérgico a penicilina.',
      english: 'I am allergic to penicillin.',
      phonetic: 'soh ah-LEHR-zhee-koo ah peh-nee-see-LEE-nah',
    },
    {
      id: 'pt-med-pain',
      category: 'medical',
      local: 'Dói-me aqui.',
      english: 'It hurts here.',
      phonetic: 'DOY-meh ah-KEE',
    },
    {
      id: 'pt-med-pharmacy',
      category: 'medical',
      local: 'Onde fica a farmácia mais próxima?',
      english: 'Where is the nearest pharmacy?',
      phonetic: 'OHN-deh FEE-kah ah far-MAH-syah mice PROH-see-mah',
    },
    // Lost
    {
      id: 'pt-lost-passport',
      category: 'lost',
      local: 'Perdi o meu passaporte.',
      english: 'I lost my passport.',
      phonetic: 'pehr-DEE oo meh-oo pah-sah-POR-teh',
    },
    {
      id: 'pt-lost-wallet',
      category: 'lost',
      local: 'Perdi a minha carteira.',
      english: 'I lost my wallet.',
      phonetic: 'pehr-DEE ah MEE-nyah kar-TAY-rah',
    },
    {
      id: 'pt-lost-phone',
      category: 'lost',
      local: 'Perdi ou roubaram o meu telemóvel.',
      english: 'My phone is lost or stolen.',
      phonetic: 'pehr-DEE oh roh-BAH-rahm oo meh-oo teh-leh-MOH-vehl',
    },
    {
      id: 'pt-lost-embassy',
      category: 'lost',
      local: 'Preciso ir à embaixada da Índia.',
      english: 'I need to go to the Indian embassy.',
      phonetic: 'preh-SEE-zoo eer ah ehm-bye-SHAH-dah dah EEN-dyah',
    },
    // Police
    {
      id: 'pt-pol-help',
      category: 'police',
      local: 'Por favor, chame a polícia.',
      english: 'Please call the police.',
      phonetic: 'por fah-VOR, SHAH-meh ah poh-LEE-syah',
    },
    {
      id: 'pt-pol-report',
      category: 'police',
      local: 'Preciso fazer uma participação.',
      english: 'I need to file a police report.',
      phonetic: 'preh-SEE-zoo fah-ZEHR OO-mah par-tee-see-pah-SOW',
    },
    {
      id: 'pt-pol-station',
      category: 'police',
      local: 'Onde fica a esquadra mais próxima?',
      english: 'Where is the nearest police station?',
      phonetic: 'OHN-deh FEE-kah ah ehs-KWAH-drah mice PROH-see-mah',
    },
    // Directions
    {
      id: 'pt-dir-lost',
      category: 'directions',
      local: 'Estou perdido. Pode ajudar-me?',
      english: 'I am lost. Can you help me?',
      phonetic: 'ehs-TOH pehr-DEE-doo. POH-deh ah-zhoo-DAR-meh',
    },
    {
      id: 'pt-dir-metro',
      category: 'directions',
      local: 'Onde fica a estação de metro?',
      english: 'Where is the metro station?',
      phonetic: 'OHN-deh FEE-kah ah ehs-tah-SOW deh MEH-troo',
    },
    {
      id: 'pt-dir-english',
      category: 'directions',
      local: 'Fala inglês?',
      english: 'Do you speak English?',
      phonetic: 'FAH-lah een-GLEHSH',
    },
    // Stay
    {
      id: 'pt-stay-take',
      category: 'stay',
      local: 'Pode levar-me a esta morada?',
      english: 'Can you take me to this address?',
      phonetic: 'POH-deh leh-VAR-meh ah EHS-tah moh-RAH-dah',
    },
    {
      id: 'pt-stay-cost',
      category: 'stay',
      local: 'Quanto custa até lá?',
      english: 'How much does it cost to get there?',
      phonetic: 'KWAHN-too KOOS-tah ah-TEH lah',
    },
  ],
};

export const INDIA_COUNTRY_PACK: CountryPack = {
  code: 'IN',
  name: 'India',
  capitalCity: 'New Delhi',
  languageName: 'English & Hindi',
  timezone: 'Asia/Kolkata',
  emergencyNumber: '112',
  emergencySummary: 'One number for police, ambulance and fire',
  ambulanceNumber: '108',
  policeNumber: '100',
  highwayHelpline: '1033',
  phrases: [
    {
      id: 'in-med-doctor',
      category: 'medical',
      local: 'मुझे डॉक्टर की ज़रूरत है।',
      english: 'I need a doctor.',
      phonetic: 'Mujhe doctor ki zaroorat hai',
    },
    {
      id: 'in-dir-help',
      category: 'directions',
      local: 'क्या आप इस पते का रास्ता बता सकते हैं?',
      english: 'Can you help with directions to this address?',
      phonetic: 'Kya aap is pate ka raasta bata sakte hain?',
    },
  ],
};

export const UAE_COUNTRY_PACK: CountryPack = {
  code: 'AE',
  name: 'United Arab Emirates',
  capitalCity: 'Dubai',
  languageName: 'Arabic',
  timezone: 'Asia/Dubai',
  emergencyNumber: '999',
  emergencySummary: 'Police 999 · Ambulance 998 · Fire 997',
  ambulanceNumber: '998',
  policeNumber: '999',
  embassy: {
    name: 'Consulate General of India, Dubai',
    shortName: 'Indian Consulate',
    address: 'Al Hamriya, Diplomatic Enclave, Dubai, UAE',
    hours: 'Mon–Fri · 8:30 AM to 4:30 PM',
    phone: '+971 4 397 1222',
    emergencyPhone: '+971 50 734 7676',
    latitude: 25.2528,
    longitude: 55.3081,
  },
  phrases: [
    {
      id: 'ae-med-doctor',
      category: 'medical',
      local: 'أحتاج إلى طبيب من فضلك.',
      english: 'I need a doctor, please.',
      phonetic: 'Ah-taaj ila tabeeb min fad-lak',
    },
    {
      id: 'ae-med-ambulance',
      category: 'medical',
      local: 'اتصل بالإسعاف (998).',
      english: 'Please call an ambulance (998).',
      phonetic: 'It-ta-sil bil-is-aaf',
    },
    {
      id: 'ae-lost-passport',
      category: 'lost',
      local: 'لقد فقدت جواز سفري.',
      english: 'I lost my passport.',
      phonetic: 'La-qad fa-qad-tu ja-waz sa-fa-ree',
    },
    {
      id: 'ae-police-help',
      category: 'police',
      local: 'من فضلك ساعدني، اتصل بالشرطة (999).',
      english: 'Please help me, call the police (999).',
      phonetic: 'Min fad-lak saa-id-nee, it-ta-sil bish-shur-ta',
    },
    {
      id: 'ae-dir-metro',
      category: 'directions',
      local: 'أين أقرب محطة مترو؟',
      english: 'Where is the nearest metro station?',
      phonetic: 'Ay-na aq-rab ma-hat-tat met-ro?',
    },
    {
      id: 'ae-stay-take',
      category: 'stay',
      local: 'من فضلك خذني إلى هذا العنوان.',
      english: 'Please take me to this address.',
      phonetic: 'Min fad-lak khudh-nee ila ha-dha al-un-waan',
    },
  ],
};

export const COUNTRY_PACKS: Record<string, CountryPack> = {
  PT: PORTUGAL_COUNTRY_PACK,
  AE: UAE_COUNTRY_PACK,
  IN: INDIA_COUNTRY_PACK,
};

export function getCountryPack(countryCode?: string | null): CountryPack {
  const code = (countryCode || 'IN').trim().toUpperCase();
  return COUNTRY_PACKS[code] ?? INDIA_COUNTRY_PACK;
}

export const PHRASE_CATEGORIES: { id: PhraseCategory; label: string }[] = [
  { id: 'medical', label: 'Medical' },
  { id: 'lost', label: 'Lost' },
  { id: 'police', label: 'Police' },
  { id: 'directions', label: 'Directions' },
  { id: 'stay', label: 'My stay' },
];

export const DEFAULT_POCKET_CHECKLIST: TravelPocketCheckItemRecord[] = [
  { id: 'pk-passport', label: 'Passport & ID', group: 'departure', checked: false },
  { id: 'pk-tickets', label: 'Tickets & booking confirmations', group: 'departure', checked: false },
  { id: 'pk-charger', label: 'Phone charger & power bank', group: 'departure', checked: false },
  { id: 'pk-meds', label: 'Everyday medication', group: 'departure', checked: false },
  { id: 'pk-cards', label: 'Cards & a little local cash', group: 'departure', checked: false },
  { id: 'pk-keys', label: 'Room key & stay address saved', group: 'stepping_out', checked: false },
  { id: 'pk-copy', label: 'Passport copy / photo ID', group: 'stepping_out', checked: false },
  { id: 'pk-battery', label: 'Phone charged above 50%', group: 'stepping_out', checked: false },
  { id: 'pk-transit', label: 'Transit card or small cash', group: 'stepping_out', checked: false },
];

export const LISBON_DEMO_PRESET = {
  title: 'New Delhi to Lisbon',
  scope: 'abroad' as const,
  transport_mode: 'road' as const,
  phase: 'arrived' as const,
  country_code: 'PT',
  home_timezone: 'Asia/Kolkata',
  destination_timezone: 'Europe/Lisbon',
  origin_label: 'New Delhi',
  origin_place: {
    name: 'New Delhi',
    address: 'New Delhi, India',
    latitude: 28.6139,
    longitude: 77.209,
  },
  destination_label: 'Lisbon',
  destination_place: {
    name: 'Lisbon',
    address: 'Lisbon, Portugal',
    latitude: 38.7223,
    longitude: -9.1393,
  },
  stay_name: 'Hotel Alfama',
  stay_place: {
    name: 'Hotel Alfama',
    address: 'Rua de São Pedro 24, Alfama, 1100-556 Lisboa',
    latitude: 38.7116,
    longitude: -9.1286,
  },
  safe_places: [
    {
      id: 'lisbon-stay-alfama',
      label: 'Hotel Alfama',
      kind: 'stay' as const,
      address: 'Rua de São Pedro 24, Alfama, 1100-556 Lisboa',
      local_note: 'Pode levar-me a Rua de São Pedro 24, Alfama?',
      phone: '+351 21 886 0000',
      latitude: 38.7116,
      longitude: -9.1286,
    },
    {
      id: 'lisbon-embassy-in',
      label: 'Embassy of India',
      kind: 'other' as const,
      address: 'Rua Pêro da Covilhã 16, 1400-297 Lisboa',
      local_note: 'Mon–Fri · Open until 5:30 PM',
      phone: '+351 21 304 1090',
      latitude: 38.7037,
      longitude: -9.2108,
    },
  ],
  stops: [
    {
      id: 'lisbon-hotel-alfama',
      title: 'Hotel Alfama',
      address: 'Rua de São Pedro 24, Alfama, Lisboa',
      latitude: 38.7116,
      longitude: -9.1286,
      eta_minutes: 15,
      arrived_at: null,
    },
    {
      id: 'lisbon-timeout-market',
      title: 'Time Out Market',
      address: 'Av. 24 de Julho 49, 1200-479 Lisboa',
      latitude: 38.707,
      longitude: -9.1459,
      eta_minutes: 12,
      arrived_at: null,
    },
    {
      id: 'lisbon-baixa',
      title: 'Rua Augusta',
      address: 'Rua Augusta 118, Baixa, Lisboa',
      latitude: 38.7107,
      longitude: -9.1369,
      eta_minutes: 10,
      arrived_at: null,
    },
  ],
};

function getZoneParts(date: Date, timeZone: string) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const get = (type: string) => Number(parts.find(p => p.type === type)?.value ?? '0');
    const year = get('year');
    const month = get('month');
    const day = get('day');
    const hour = get('hour') % 24;
    const minute = get('minute');
    const second = get('second');
    if (
      !Number.isFinite(year) ||
      !Number.isFinite(month) ||
      !Number.isFinite(day) ||
      !Number.isFinite(hour) ||
      !Number.isFinite(minute)
    ) {
      throw new Error('Invalid parts');
    }
    return { year, month, day, hour, minute, second };
  } catch {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      hour: date.getHours(),
      minute: date.getMinutes(),
      second: date.getSeconds(),
    };
  }
}

export function formatClockLabel(hour24: number, minute = 0): string {
  const normalizedHour = ((Math.round(hour24) % 24) + 24) % 24;
  const suffix = normalizedHour >= 12 ? 'PM' : 'AM';
  const displayHour = normalizedHour % 12 === 0 ? 12 : normalizedHour % 12;
  const mm = String(Math.max(0, Math.min(59, Math.round(minute)))).padStart(2, '0');
  return `${displayHour}:${mm} ${suffix}`;
}

export function formatCompactHour(hour24: number): string {
  const normalizedHour = ((Math.round(hour24) % 24) + 24) % 24;
  const suffix = normalizedHour >= 12 ? 'PM' : 'AM';
  const displayHour = normalizedHour % 12 === 0 ? 12 : normalizedHour % 12;
  return `${displayHour} ${suffix}`;
}

function getZoneHourMinute(date: Date, timeZone: string): { hour: number; minute: number; label: string } {
  const p = getZoneParts(date, timeZone);
  return {
    hour: p.hour,
    minute: p.minute,
    label: formatClockLabel(p.hour, p.minute),
  };
}

function getZoneOffsetMinutes(date: Date, timeZone: string): number {
  const p = getZoneParts(date, timeZone);
  const asUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const refUtcMs = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
  );
  const diff = Math.round((asUtcMs - refUtcMs) / 60000);
  return Number.isFinite(diff) ? diff : 0;
}

export function convertHomeHourToDestinationLabel(
  homeHour: number,
  homeTimezone: string,
  destinationTimezone: string,
  now = new Date(),
): string {
  const homeOffset = getZoneOffsetMinutes(now, homeTimezone);
  const destOffset = getZoneOffsetMinutes(now, destinationTimezone);
  const destTotalMinutes = homeHour * 60 + (destOffset - homeOffset);
  const wrapped = ((destTotalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return m === 0 ? formatCompactHour(h) : formatClockLabel(h, m);
}

export function getCallWindowStatus(
  homeTimezone: string,
  destinationTimezone: string,
  now = new Date(),
  startHour = 18,
  endHour = 22,
) {
  const local = getZoneHourMinute(now, destinationTimezone);
  const home = getZoneHourMinute(now, homeTimezone);
  const homeOffset = getZoneOffsetMinutes(now, homeTimezone);
  const destOffset = getZoneOffsetMinutes(now, destinationTimezone);
  const diffMinutes = homeOffset - destOffset;
  const absHrs = Math.floor(Math.abs(diffMinutes) / 60);
  const absMins = Math.abs(diffMinutes) % 60;
  const amount = absMins > 0 ? `${absHrs}h ${absMins}m` : `${absHrs}h`;
  const offsetLabel =
    diffMinutes === 0
      ? 'Same time'
      : diffMinutes > 0
        ? `${amount} behind home`
        : `${amount} ahead of home`;
  const shortOffsetLabel =
    diffMinutes === 0
      ? 'Same time'
      : diffMinutes > 0
        ? `${amount} ahead`
        : `${amount} behind`;

  const goodTime =
    startHour <= endHour
      ? home.hour >= startHour && home.hour < endHour
      : home.hour >= startHour || home.hour < endHour;

  const statusLabel = goodTime
    ? 'Good time to call'
    : 'Outside your calling hours';

  const localCity = destinationTimezone.split('/').pop()?.replace(/_/g, ' ') || 'Local';
  const homeCity = homeTimezone === 'Asia/Kolkata' ? 'Home' : homeTimezone.split('/').pop()?.replace(/_/g, ' ') || 'Home';

  return {
    localCity,
    homeCity,
    localTime: local.label,
    homeTime: home.label,
    offsetLabel,
    shortOffsetLabel,
    goodTime,
    statusLabel,
    homeWindowLabel: `${formatCompactHour(startHour)}–${formatCompactHour(endHour)}`,
    localWindowLabel: `${convertHomeHourToDestinationLabel(startHour, homeTimezone, destinationTimezone, now)} – ${convertHomeHourToDestinationLabel(endHour, homeTimezone, destinationTimezone, now)}`,
  };
}
