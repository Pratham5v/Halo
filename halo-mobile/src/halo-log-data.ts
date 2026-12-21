export type TripMemoryStop = {
  id: string;
  label: string;
  detail: string;
  time: string;
};

export type TripMemoryPostcard = {
  id: string;
  moment: string;
  area: string;
  time: string;
  note: string;
};

export type PrivacyReceiptRow = {
  label: string;
  value: string;
};

export type HaloLogChapter = {
  id: 'lisbon' | 'jaipur' | 'daily';
  eyebrow: string;
  title: string;
  plainTitle: string;
  dateRange: string;
  highlight: string;
  summary: string;
  stat: string;
  bg: string;
  accent: string;
  softBg: string;
  pillBg: string;
  metrics: readonly { value: string; label: string }[];
  routeLabel: string;
  stops: readonly TripMemoryStop[];
  postcards: readonly TripMemoryPostcard[];
  circle: {
    label: string;
    names: readonly string[];
    roleNote: string;
  };
  privacyReceipt: {
    receiptId: string;
    badge: string;
    headline: string;
    rows: readonly PrivacyReceiptRow[];
    footer: string;
  };
};

export const HALO_LOG_CHAPTERS: readonly HaloLogChapter[] = [
  {
    id: 'lisbon',
    eyebrow: 'ABROAD · 5 NIGHTS',
    title: 'Lisbon,\nPortugal',
    plainTitle: 'Lisbon, Portugal',
    dateRange: 'Dec 17 – Dec 23, 2026',
    highlight: '5 postcards sent to Flatmates · Stayed at Hotel Alfama',
    summary:
      'Five slow winter days by the Tagus. Everyone back home knew you were safe without needing to check in twice.',
    stat: '14 km explored',
    bg: '#243054',
    accent: '#2B3A67',
    softBg: '#EEF2FA',
    pillBg: 'rgba(255,255,255,0.14)',
    metrics: [
      { value: '14 km', label: 'explored safely' },
      { value: '5', label: 'postcards sent' },
      { value: '0', label: 'emergencies' },
    ],
    routeLabel: 'Alfama & Riverfront',
    stops: [
      { id: 'lis-1', label: 'Hotel Alfama', detail: 'Saved safe stay · Home base', time: 'Day 1' },
      { id: 'lis-2', label: 'Time Out Market', detail: 'Evening walk · Back by 9:20 PM', time: 'Day 2' },
      { id: 'lis-3', label: 'Belém Tower', detail: 'Afternoon stroll by the river', time: 'Day 4' },
      { id: 'lis-4', label: 'Humberto Delgado Airport', detail: 'Departure check-in sent', time: 'Day 6' },
    ],
    postcards: [
      {
        id: 'pc-1',
        moment: 'Back at my stay',
        area: 'Alfama, Lisbon',
        time: '6:40 PM local',
        note: 'Quiet evening after a long walk by the river.',
      },
      {
        id: 'pc-2',
        moment: 'Morning coffee',
        area: 'Baixa, Lisbon',
        time: '10:15 AM local',
        note: 'Sunny morning, pastel de nata in hand. Calling home at 7 PM.',
      },
      {
        id: 'pc-3',
        moment: 'Landed safely',
        area: 'Lisbon Airport',
        time: '2:05 PM local',
        note: 'Passport check done, heading straight to the hotel.',
      },
    ],
    circle: {
      label: 'Flatmates & Mum',
      names: ['Riya', 'Dev', 'Mum'],
      roleNote: 'Temporary abroad circle · Dissolved automatically after Dec 23',
    },
    privacyReceipt: {
      receiptId: 'HL-2026-LIS-04',
      badge: 'VERIFIED CLEARED',
      headline: 'Temporary circle access ended',
      rows: [
        { label: 'Circle access', value: 'Expired Dec 23 · 11:59 PM' },
        { label: 'Live coordinates', value: 'Deleted from server' },
        { label: 'Offline trip pack', value: 'Cleared from device cache' },
        { label: 'Emergency alerts', value: '0 triggered' },
      ],
      footer: 'Halo keeps your memories, not your trail.',
    },
  },
  {
    id: 'jaipur',
    eyebrow: 'ROAD TRIP · 3 DAYS',
    title: 'Jaipur,\nRajasthan',
    plainTitle: 'Jaipur, Rajasthan',
    dateRange: 'Nov 14 – Nov 16, 2026',
    highlight: 'NH-48 drive · 3 stops planned · Hotel Pearl Palace',
    summary:
      'An early highway start down NH-48 with every stop shared calmly and offline fuel numbers tucked in your pocket.',
    stat: '540 km round trip',
    bg: '#7A432D',
    accent: '#8C4E19',
    softBg: '#FBF1E8',
    pillBg: 'rgba(255,255,255,0.16)',
    metrics: [
      { value: '540 km', label: 'round trip' },
      { value: '3', label: 'stops checked in' },
      { value: '0', label: 'emergencies' },
    ],
    routeLabel: 'Gurugram → NH-48 → Jaipur',
    stops: [
      { id: 'jai-1', label: 'Gurugram Home', detail: 'Departed early morning', time: '6:30 AM' },
      { id: 'jai-2', label: 'Neemrana Mid-stop', detail: 'Tea & fuel break on NH-48', time: '8:50 AM' },
      { id: 'jai-3', label: 'Hotel Pearl Palace', detail: 'Arrived safe · Circle notified', time: '11:40 AM' },
      { id: 'jai-4', label: 'Gurugram Home', detail: 'Returned Sunday evening', time: '7:15 PM' },
    ],
    postcards: [
      {
        id: 'jp-1',
        moment: 'Reached Jaipur',
        area: 'Hawa Mahal Rd',
        time: '12:05 PM',
        note: 'Smooth drive down NH-48. Checking into Pearl Palace now.',
      },
      {
        id: 'jp-2',
        moment: 'Evening tea',
        area: 'Amer Fort',
        time: '5:10 PM',
        note: 'Great sunset here, leaving before dark tomorrow.',
      },
    ],
    circle: {
      label: 'Flatmates',
      names: ['Riya', 'Dev'],
      roleNote: 'Trip sharing · Auto-ended when you arrived home',
    },
    privacyReceipt: {
      receiptId: 'HL-2026-JAI-02',
      badge: 'VERIFIED CLEARED',
      headline: 'Highway trip data closed out',
      rows: [
        { label: 'Live trip link', value: 'Closed Nov 16 · 7:18 PM' },
        { label: 'Route breadcrumbs', value: 'Removed after arrival' },
        { label: 'Saved stops', value: 'Kept only in your private log' },
        { label: 'Emergency alerts', value: '0 triggered' },
      ],
      footer: 'Halo keeps your memories, not your trail.',
    },
  },
  {
    id: 'daily',
    eyebrow: 'EVERYDAY · 29 TRIPS',
    title: 'Work,\nHome & Back',
    plainTitle: 'Work, Home & Back',
    dateRange: 'Throughout 2026',
    highlight: '18 Office → Home · 6 Metro → Home · 5 Gym → Home',
    summary:
      'The quiet backbone of your year — ordinary evening rides and late walks where nobody had to ask “did you reach?”',
    stat: 'Usually home by 6:15 PM',
    bg: '#3B1F7A',
    accent: '#4720EA',
    softBg: '#F2ECFB',
    pillBg: 'rgba(255,255,255,0.16)',
    metrics: [
      { value: '29', label: 'commutes logged' },
      { value: '1,386 km', label: 'total distance' },
      { value: '0', label: 'emergencies' },
    ],
    routeLabel: 'Your everyday routes',
    stops: [
      { id: 'd-1', label: 'Office → Home', detail: 'Most common weekday ride', time: '18 trips' },
      { id: 'd-2', label: 'Metro → Home', detail: 'Evening walk back', time: '6 trips' },
      { id: 'd-3', label: 'Gym → Home', detail: 'Late night check-ins', time: '5 trips' },
    ],
    postcards: [
      {
        id: 'dl-1',
        moment: 'Back home safe',
        area: 'Home',
        time: '6:12 PM',
        note: 'Quick check-in sent automatically to Flatmates.',
      },
      {
        id: 'dl-2',
        moment: 'Heading back',
        area: 'Metro Station',
        time: '8:40 PM',
        note: 'Walking the last 8 minutes, home soon.',
      },
    ],
    circle: {
      label: 'Flatmates',
      names: ['Riya', 'Dev'],
      roleNote: 'Leave & arrive updates only · Live location stays off by default',
    },
    privacyReceipt: {
      receiptId: 'HL-2026-DAY-29',
      badge: 'ALWAYS PRIVATE',
      headline: 'Live location stayed off by default',
      rows: [
        { label: 'Default mode', value: 'Leave & arrive updates only' },
        { label: 'Live location pings', value: 'Never shared passively' },
        { label: 'Arrival history', value: 'Summary count only' },
        { label: 'Emergency alerts', value: '0 triggered' },
      ],
      footer: 'Quiet days count. Your everyday routine stays yours.',
    },
  },
];

export function getHaloLogChapter(id: string | undefined): HaloLogChapter {
  return HALO_LOG_CHAPTERS.find(chapter => chapter.id === id) ?? HALO_LOG_CHAPTERS[0];
}
