export type MetroLineId = 'yellow' | 'blue' | 'violet' | 'magenta';

export type MetroLine = {
  id: MetroLineId;
  name: string;
  shortName: string;
  color: string;
  softBg: string;
  textColor: string;
  lastTrainTowardStart: string;
  lastTrainTowardEnd: string;
  startTerminal: string;
  endTerminal: string;
};

export type MetroStation = {
  id: string;
  name: string;
  lines: readonly MetroLineId[];
  exitTip?: string;
  note?: string;
};

export type MetroRouteSegment = {
  lineId: MetroLineId;
  line: MetroLine;
  directionLabel: string;
  lastTrainTime: string;
  stations: readonly MetroStation[];
};

export type MetroRoutePlan = {
  origin: MetroStation;
  destination: MetroStation;
  stations: readonly MetroStation[];
  segments: readonly MetroRouteSegment[];
  interchanges: readonly { station: MetroStation; from: MetroLine; to: MetroLine }[];
  totalStops: number;
  estimatedMinutes: number;
  lastTrainSummary: string;
  exitTip: string;
};

export type MetroHelpContact = {
  id: string;
  label: string;
  subtitle: string;
  number: string;
};

export const DELHI_METRO_HELPLINES: readonly MetroHelpContact[] = [
  { id: 'dmrc', label: 'DMRC Helpline', subtitle: '24×7 metro assistance', number: '155370' },
  { id: 'cisf', label: 'CISF Security', subtitle: 'Station & train security', number: '155655' },
  { id: 'lost', label: 'Lost & Found', subtitle: 'Kashmere Gate desk', number: '01123417910' },
  { id: 'sos112', label: 'Emergency', subtitle: 'Police, medical, fire', number: '112' },
];

export const DELHI_METRO_LINES: Record<MetroLineId, MetroLine> = {
  yellow: {
    id: 'yellow',
    name: 'Yellow Line',
    shortName: 'Yellow',
    color: '#C99B0E',
    softBg: '#FCF5DA',
    textColor: '#7A5B00',
    lastTrainTowardStart: '11:30 PM',
    lastTrainTowardEnd: '11:00 PM',
    startTerminal: 'Samaypur Badli',
    endTerminal: 'Millennium City Centre',
  },
  blue: {
    id: 'blue',
    name: 'Blue Line',
    shortName: 'Blue',
    color: '#2B6CB0',
    softBg: '#EAF2FB',
    textColor: '#1E4E82',
    lastTrainTowardStart: '11:05 PM',
    lastTrainTowardEnd: '11:15 PM',
    startTerminal: 'Dwarka Sec 21',
    endTerminal: 'Noida Electronic City',
  },
  violet: {
    id: 'violet',
    name: 'Violet Line',
    shortName: 'Violet',
    color: '#6B46A8',
    softBg: '#F1EBFA',
    textColor: '#4A2B7D',
    lastTrainTowardStart: '11:00 PM',
    lastTrainTowardEnd: '11:20 PM',
    startTerminal: 'Kashmere Gate',
    endTerminal: 'Raja Nahar Singh',
  },
  magenta: {
    id: 'magenta',
    name: 'Magenta Line',
    shortName: 'Magenta',
    color: '#AC3973',
    softBg: '#F8EBF2',
    textColor: '#7A204E',
    lastTrainTowardStart: '11:10 PM',
    lastTrainTowardEnd: '11:00 PM',
    startTerminal: 'Janakpuri West',
    endTerminal: 'Botanical Garden',
  },
};

// Ordered station sequences per line (realistic DMRC corridors)
const LINE_ORDER: Record<MetroLineId, readonly string[]> = {
  yellow: [
    'samaypur-badli',
    'kashmere-gate',
    'chandni-chowk',
    'new-delhi',
    'rajiv-chowk',
    'central-secretariat',
    'ina',
    'aiims',
    'green-park',
    'hauz-khas',
    'saket',
    'qutab-minar',
    'mg-road',
    'millennium-city-centre',
  ],
  blue: [
    'dwarka-sec-21',
    'janakpuri-west',
    'rajouri-garden',
    'kirti-nagar',
    'karol-bagh',
    'rajiv-chowk',
    'mandi-house',
    'yamuna-bank',
    'noida-sec-18',
    'botanical-garden',
    'noida-electronic-city',
  ],
  violet: [
    'kashmere-gate',
    'lal-quila',
    'mandi-house',
    'central-secretariat',
    'lajpat-nagar',
    'kalkaji-mandir',
    'nehru-enclave',
    'govindpuri',
    'badarpur',
  ],
  magenta: [
    'janakpuri-west',
    'terminal-1-igi',
    'munirka',
    'hauz-khas',
    'kalkaji-mandir',
    'okhla-bird-sanctuary',
    'botanical-garden',
  ],
};

export const DELHI_METRO_STATIONS: Record<string, MetroStation> = {
  'samaypur-badli': { id: 'samaypur-badli', name: 'Samaypur Badli', lines: ['yellow'], exitTip: 'Gate 1 opens to main GT Karnal Road & feeder buses.' },
  'kashmere-gate': { id: 'kashmere-gate', name: 'Kashmere Gate', lines: ['yellow', 'violet'], exitTip: 'Gate 7 connects directly to ISBT bus bay & auto stand.' },
  'chandni-chowk': { id: 'chandni-chowk', name: 'Chandni Chowk', lines: ['yellow'], exitTip: 'Gate 1 for Old Delhi Railway Station; Gate 5 for Town Hall.' },
  'new-delhi': { id: 'new-delhi', name: 'New Delhi', lines: ['yellow'], exitTip: 'Gate 1 for Ajmeri Gate & Paharganj auto stand.' },
  'rajiv-chowk': { id: 'rajiv-chowk', name: 'Rajiv Chowk', lines: ['yellow', 'blue'], exitTip: 'Gate 3 (B-Block) or Gate 6 (F-Block) for main CP inner circle.' },
  'central-secretariat': { id: 'central-secretariat', name: 'Central Secretariat', lines: ['yellow', 'violet'], exitTip: 'Gate 1 for Rafi Marg & well-lit bus corridor.' },
  ina: { id: 'ina', name: 'Dilli Haat – INA', lines: ['yellow'], exitTip: 'Gate 2 for Dilli Haat & main Aurobindo Marg.' },
  aiims: { id: 'aiims', name: 'AIIMS', lines: ['yellow'], exitTip: 'Gate 1 opens right to the hospital main entrance.' },
  'green-park': { id: 'green-park', name: 'Green Park', lines: ['yellow'], exitTip: 'Gate 2 for main market & cab pickup bay.' },
  'hauz-khas': { id: 'hauz-khas', name: 'Hauz Khas', lines: ['yellow', 'magenta'], exitTip: 'Gate 3 opens to Outer Ring Road auto stand.' },
  saket: { id: 'saket', name: 'Saket', lines: ['yellow'], exitTip: 'Gate 2 for Press Enclave Road & mall shuttle.' },
  'qutab-minar': { id: 'qutab-minar', name: 'Qutab Minar', lines: ['yellow'], exitTip: 'Gate 1 for Mehrauli-Gurgaon Road autos.' },
  'mg-road': { id: 'mg-road', name: 'MG Road', lines: ['yellow'], exitTip: 'Gate 2 for MGF Mall side & well-lit cab bay.' },
  'millennium-city-centre': { id: 'millennium-city-centre', name: 'Millennium City Centre', lines: ['yellow'], exitTip: 'Gate 1 opens to main Gurugram cab & e-rickshaw lane.' },
  'dwarka-sec-21': { id: 'dwarka-sec-21', name: 'Dwarka Sec 21', lines: ['blue'], exitTip: 'Gate 1 connects to Airport Express & bus bay.' },
  'janakpuri-west': { id: 'janakpuri-west', name: 'Janakpuri West', lines: ['blue', 'magenta'], exitTip: 'Gate 2 for District Centre & Najafgarh Road autos.' },
  'rajouri-garden': { id: 'rajouri-garden', name: 'Rajouri Garden', lines: ['blue'], exitTip: 'Gate 5 for main market & mall road.' },
  'kirti-nagar': { id: 'kirti-nagar', name: 'Kirti Nagar', lines: ['blue'], exitTip: 'Gate 2 opens toward Patel Road.' },
  'karol-bagh': { id: 'karol-bagh', name: 'Karol Bagh', lines: ['blue'], exitTip: 'Gate 2 for Ajmal Khan Road & auto lane.' },
  'mandi-house': { id: 'mandi-house', name: 'Mandi House', lines: ['blue', 'violet'], exitTip: 'Gate 2 for Copernicus Marg & cultural centres.' },
  'yamuna-bank': { id: 'yamuna-bank', name: 'Yamuna Bank', lines: ['blue'], exitTip: 'Stay on platform for Noida / Vaishali branch signage.' },
  'noida-sec-18': { id: 'noida-sec-18', name: 'Noida Sec 18', lines: ['blue'], exitTip: 'Gate 2 opens to DLF / market main road.' },
  'botanical-garden': { id: 'botanical-garden', name: 'Botanical Garden', lines: ['blue', 'magenta'], exitTip: 'Gate 1 for Noida bus terminal & cab bay.' },
  'noida-electronic-city': { id: 'noida-electronic-city', name: 'Noida Electronic City', lines: ['blue'], exitTip: 'Gate 2 for Sector 62 office corridor & autos.' },
  'lal-quila': { id: 'lal-quila', name: 'Lal Quila', lines: ['violet'], exitTip: 'Gate 4 for Red Fort promenade & well-lit road.' },
  'lajpat-nagar': { id: 'lajpat-nagar', name: 'Lajpat Nagar', lines: ['violet'], exitTip: 'Gate 2 for Central Market & main auto stand.' },
  'kalkaji-mandir': { id: 'kalkaji-mandir', name: 'Kalkaji Mandir', lines: ['violet', 'magenta'], exitTip: 'Gate 1 for Nehru Place side & well-lit main road.' },
  'nehru-enclave': { id: 'nehru-enclave', name: 'Nehru Enclave', lines: ['violet'], exitTip: 'Gate 1 for Outer Ring Road & cab pickups.' },
  govindpuri: { id: 'govindpuri', name: 'Govindpuri', lines: ['violet'], exitTip: 'Gate 2 for Kalkaji / Okhla side road.' },
  badarpur: { id: 'badarpur', name: 'Badarpur', lines: ['violet'], exitTip: 'Gate 1 opens directly to Mathura Road.' },
  'terminal-1-igi': { id: 'terminal-1-igi', name: 'Terminal 1 – IGI Airport', lines: ['magenta'], exitTip: 'Gate 1 connects straight to departures walkway.' },
  munirka: { id: 'munirka', name: 'Munirka', lines: ['magenta'], exitTip: 'Gate 2 opens to Outer Ring Road bus & auto lane.' },
  'okhla-bird-sanctuary': { id: 'okhla-bird-sanctuary', name: 'Okhla Bird Sanctuary', lines: ['magenta'], exitTip: 'Gate 1 for Kalindi Kunj / Noida Link Road.' },
};

export const DELHI_METRO_STATION_LIST: readonly MetroStation[] = Object.values(DELHI_METRO_STATIONS).sort(
  (a, b) => a.name.localeCompare(b.name),
);

export const DELHI_METRO_PRESETS: readonly {
  id: string;
  label: string;
  fromId: string;
  toId: string;
}[] = [
  { id: 'cp-ggn', label: 'Rajiv Chowk → Gurugram', fromId: 'rajiv-chowk', toId: 'millennium-city-centre' },
  { id: 'noida-hk', label: 'Noida Sec 18 → Hauz Khas', fromId: 'noida-sec-18', toId: 'hauz-khas' },
  { id: 'igi-kg', label: 'Airport T1 → Kashmere Gate', fromId: 'terminal-1-igi', toId: 'kashmere-gate' },
];

type Edge = { to: string; lineId: MetroLineId };

function buildAdjacency(): Record<string, Edge[]> {
  const adj: Record<string, Edge[]> = {};
  for (const [lineId, order] of Object.entries(LINE_ORDER) as [MetroLineId, readonly string[]][]) {
    for (let i = 0; i < order.length - 1; i++) {
      const a = order[i];
      const b = order[i + 1];
      (adj[a] ??= []).push({ to: b, lineId });
      (adj[b] ??= []).push({ to: a, lineId });
    }
  }
  return adj;
}

const ADJACENCY = buildAdjacency();

export function planDelhiMetroRoute(fromId: string, toId: string): MetroRoutePlan | null {
  const origin = DELHI_METRO_STATIONS[fromId];
  const destination = DELHI_METRO_STATIONS[toId];
  if (!origin || !destination || fromId === toId) return null;

  // BFS minimising (interchanges * 3 + stops)
  type Node = { stationId: string; lineId: MetroLineId | null; cost: number; path: string[]; edgeLines: MetroLineId[] };
  const best = new Map<string, number>();
  const queue: Node[] = [{ stationId: fromId, lineId: null, cost: 0, path: [fromId], edgeLines: [] }];
  let winner: Node | null = null;

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift()!;
    const key = `${cur.stationId}:${cur.lineId ?? 'start'}`;
    if ((best.get(key) ?? Infinity) <= cur.cost) continue;
    best.set(key, cur.cost);

    if (cur.stationId === toId) {
      winner = cur;
      break;
    }

    for (const edge of ADJACENCY[cur.stationId] ?? []) {
      const transferCost = cur.lineId && cur.lineId !== edge.lineId ? 3 : 0;
      queue.push({
        stationId: edge.to,
        lineId: edge.lineId,
        cost: cur.cost + 1 + transferCost,
        path: [...cur.path, edge.to],
        edgeLines: [...cur.edgeLines, edge.lineId],
      });
    }
  }

  if (!winner) return null;

  const stations = winner.path.map(id => DELHI_METRO_STATIONS[id]);
  const segments: MetroRouteSegment[] = [];
  const interchanges: { station: MetroStation; from: MetroLine; to: MetroLine }[] = [];

  let segLine = winner.edgeLines[0];
  let segStations: MetroStation[] = [stations[0]];

  const pushSegment = (lineId: MetroLineId, list: MetroStation[]) => {
    const line = DELHI_METRO_LINES[lineId];
    const order = LINE_ORDER[lineId];
    const idxStart = order.indexOf(list[0].id);
    const idxEnd = order.indexOf(list[list.length - 1].id);
    const towardEnd = idxEnd >= idxStart;
    segments.push({
      lineId,
      line,
      directionLabel: towardEnd ? `Toward ${line.endTerminal}` : `Toward ${line.startTerminal}`,
      lastTrainTime: towardEnd ? line.lastTrainTowardEnd : line.lastTrainTowardStart,
      stations: list,
    });
  };

  for (let i = 0; i < winner.edgeLines.length; i++) {
    const edgeLine = winner.edgeLines[i];
    const nextStation = stations[i + 1];
    if (edgeLine !== segLine) {
      pushSegment(segLine, segStations);
      interchanges.push({
        station: stations[i],
        from: DELHI_METRO_LINES[segLine],
        to: DELHI_METRO_LINES[edgeLine],
      });
      segLine = edgeLine;
      segStations = [stations[i], nextStation];
    } else {
      segStations.push(nextStation);
    }
  }
  pushSegment(segLine, segStations);

  const totalStops = stations.length - 1;
  const estimatedMinutes = Math.round(totalStops * 3 + interchanges.length * 5);

  return {
    origin,
    destination,
    stations,
    segments,
    interchanges,
    totalStops,
    estimatedMinutes,
    lastTrainSummary: segments[0].lastTrainTime,
    exitTip: destination.exitTip ?? 'Follow exit signs toward the main well-lit road & auto stand.',
  };
}
