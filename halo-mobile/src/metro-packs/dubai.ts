export type DubaiLineId = 'red' | 'green';

export type DubaiMetroLine = {
  id: DubaiLineId;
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

export type DubaiMetroStation = {
  id: string;
  name: string;
  lines: readonly DubaiLineId[];
  exitTip?: string;
};

export type DubaiRouteSegment = {
  lineId: DubaiLineId;
  line: DubaiMetroLine;
  directionLabel: string;
  lastTrainTime: string;
  stations: readonly DubaiMetroStation[];
};

export type DubaiRoutePlan = {
  origin: DubaiMetroStation;
  destination: DubaiMetroStation;
  stations: readonly DubaiMetroStation[];
  segments: readonly DubaiRouteSegment[];
  interchanges: readonly { station: DubaiMetroStation; from: DubaiMetroLine; to: DubaiMetroLine }[];
  totalStops: number;
  estimatedMinutes: number;
  lastTrainSummary: string;
  exitTip: string;
};

export const DUBAI_METRO_HELPLINES = [
  { id: 'rta', label: 'RTA Helpline', subtitle: '24×7 metro & transit help', number: '8009090' },
  { id: 'police', label: 'Dubai Police', subtitle: 'Emergency response', number: '999' },
  { id: 'amb', label: 'Ambulance', subtitle: 'Medical emergency', number: '998' },
  { id: 'nonemerg', label: 'Police (Non-emergency)', subtitle: 'Lost items & assistance', number: '901' },
] as const;

export const DUBAI_METRO_LINES: Record<DubaiLineId, DubaiMetroLine> = {
  red: {
    id: 'red',
    name: 'Red Line',
    shortName: 'Red',
    color: '#C53030',
    softBg: '#FCEAEA',
    textColor: '#8B1E1E',
    lastTrainTowardStart: '12:00 AM',
    lastTrainTowardEnd: '12:00 AM',
    startTerminal: 'Centrepoint',
    endTerminal: 'Expo 2020',
  },
  green: {
    id: 'green',
    name: 'Green Line',
    shortName: 'Green',
    color: '#2F855A',
    softBg: '#E6F4EC',
    textColor: '#1E5B3E',
    lastTrainTowardStart: '12:00 AM',
    lastTrainTowardEnd: '12:00 AM',
    startTerminal: 'Etisalat',
    endTerminal: 'Creek',
  },
};

const LINE_ORDER: Record<DubaiLineId, readonly string[]> = {
  red: [
    'centrepoint',
    'airport-t3',
    'airport-t1',
    'deira-city-centre',
    'union',
    'burjuman',
    'world-trade-centre',
    'difc',
    'burj-khalifa',
    'business-bay',
    'mall-of-emirates',
    'internet-city',
    'sobha-realty',
    'dmcc',
    'expo-2020',
  ],
  green: [
    'etisalat',
    'al-qiyadah',
    'union',
    'baniyas-square',
    'burjuman',
    'oud-metha',
    'healthcare-city',
    'creek',
  ],
};

export const DUBAI_METRO_STATIONS: Record<string, DubaiMetroStation> = {
  centrepoint: { id: 'centrepoint', name: 'Centrepoint', lines: ['red'], exitTip: 'Exit 1 for main bus interchange & taxi rank.' },
  'airport-t3': { id: 'airport-t3', name: 'Airport Terminal 3', lines: ['red'], exitTip: 'Direct lift & walkway into Emirates arrivals hall.' },
  'airport-t1': { id: 'airport-t1', name: 'Airport Terminal 1', lines: ['red'], exitTip: 'Follow covered walkway straight into Terminal 1.' },
  'deira-city-centre': { id: 'deira-city-centre', name: 'City Centre Deira', lines: ['red'], exitTip: 'Direct bridge into mall & shaded taxi bay.' },
  union: { id: 'union', name: 'Union', lines: ['red', 'green'], exitTip: 'Exit 1 for Al Ghurair side & well-lit bus terminal.' },
  burjuman: { id: 'burjuman', name: 'BurJuman', lines: ['red', 'green'], exitTip: 'Exit 2 for BurJuman Mall & taxi pickup lane.' },
  'world-trade-centre': { id: 'world-trade-centre', name: 'World Trade Centre', lines: ['red'], exitTip: 'Direct exit to DWTC plaza & Sheikh Zayed Road taxis.' },
  difc: { id: 'difc', name: 'Financial Centre (DIFC)', lines: ['red'], exitTip: 'Gate 2 for Gate Village & rideshare pickup.' },
  'burj-khalifa': { id: 'burj-khalifa', name: 'Burj Khalifa / Dubai Mall', lines: ['red'], exitTip: 'Air-conditioned metro link directly to Dubai Mall.' },
  'business-bay': { id: 'business-bay', name: 'Business Bay', lines: ['red'], exitTip: 'Exit 2 for Bay Avenue & taxi stand.' },
  'mall-of-emirates': { id: 'mall-of-emirates', name: 'Mall of the Emirates', lines: ['red'], exitTip: 'Direct bridge into mall; Exit 1 for bus station.' },
  'internet-city': { id: 'internet-city', name: 'Dubai Internet City', lines: ['red'], exitTip: 'Exit 2 for Media / Internet City shaded drop-off.' },
  'sobha-realty': { id: 'sobha-realty', name: 'Sobha Realty (Marina)', lines: ['red'], exitTip: 'Connects straight to Dubai Tram & Marina walk.' },
  dmcc: { id: 'dmcc', name: 'DMCC (JLT)', lines: ['red'], exitTip: 'Exit 1 for JLT lakes; Exit 2 for Dubai Marina side.' },
  'expo-2020': { id: 'expo-2020', name: 'Expo 2020', lines: ['red'], exitTip: 'Main gate opens straight to Expo City plaza.' },
  etisalat: { id: 'etisalat', name: 'Etisalat by e&', lines: ['green'], exitTip: 'Park-and-ride & main bus bay directly outside.' },
  'al-qiyadah': { id: 'al-qiyadah', name: 'Al Qiyadah', lines: ['green'], exitTip: 'Exit 1 for Al Ittihad Road & taxi stand.' },
  'baniyas-square': { id: 'baniyas-square', name: 'Baniyas Square', lines: ['green'], exitTip: 'Exit 1 for main Deira square & buses.' },
  'oud-metha': { id: 'oud-metha', name: 'Oud Metha', lines: ['green'], exitTip: 'Exit 1 for hospitals & Lamcy Road side.' },
  'healthcare-city': { id: 'healthcare-city', name: 'Dubai Healthcare City', lines: ['green'], exitTip: 'Exit 1 opens directly to clinic & hospital corridor.' },
  creek: { id: 'creek', name: 'Creek', lines: ['green'], exitTip: 'Walkway to Al Jaddaf Marine Transport station.' },
};

export const DUBAI_METRO_STATION_LIST: readonly DubaiMetroStation[] = Object.values(DUBAI_METRO_STATIONS).sort(
  (a, b) => a.name.localeCompare(b.name),
);

export const DUBAI_METRO_PRESETS = [
  { id: 't3-mall', label: 'Airport T3 → Dubai Mall', fromId: 'airport-t3', toId: 'burj-khalifa' },
  { id: 'creek-marina', label: 'Creek → Dubai Marina', fromId: 'creek', toId: 'sobha-realty' },
  { id: 'union-moe', label: 'Union → Mall of Emirates', fromId: 'union', toId: 'mall-of-emirates' },
] as const;

type Edge = { to: string; lineId: DubaiLineId };
const ADJACENCY: Record<string, Edge[]> = {};
for (const [lineId, order] of Object.entries(LINE_ORDER) as [DubaiLineId, readonly string[]][]) {
  for (let i = 0; i < order.length - 1; i++) {
    const a = order[i];
    const b = order[i + 1];
    (ADJACENCY[a] ??= []).push({ to: b, lineId });
    (ADJACENCY[b] ??= []).push({ to: a, lineId });
  }
}

export function planDubaiMetroRoute(fromId: string, toId: string): DubaiRoutePlan | null {
  const origin = DUBAI_METRO_STATIONS[fromId];
  const destination = DUBAI_METRO_STATIONS[toId];
  if (!origin || !destination || fromId === toId) return null;

  type Node = { stationId: string; lineId: DubaiLineId | null; cost: number; path: string[]; edgeLines: DubaiLineId[] };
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
  const stations = winner.path.map(id => DUBAI_METRO_STATIONS[id]);
  const segments: DubaiRouteSegment[] = [];
  const interchanges: { station: DubaiMetroStation; from: DubaiMetroLine; to: DubaiMetroLine }[] = [];
  let segLine = winner.edgeLines[0];
  let segStations: DubaiMetroStation[] = [stations[0]];

  const pushSegment = (lineId: DubaiLineId, list: DubaiMetroStation[]) => {
    const line = DUBAI_METRO_LINES[lineId];
    const order = LINE_ORDER[lineId];
    const towardEnd = order.indexOf(list[list.length - 1].id) >= order.indexOf(list[0].id);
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
    if (edgeLine !== segLine) {
      pushSegment(segLine, segStations);
      interchanges.push({ station: stations[i], from: DUBAI_METRO_LINES[segLine], to: DUBAI_METRO_LINES[edgeLine] });
      segLine = edgeLine;
      segStations = [stations[i], stations[i + 1]];
    } else {
      segStations.push(stations[i + 1]);
    }
  }
  pushSegment(segLine, segStations);

  const totalStops = stations.length - 1;
  return {
    origin,
    destination,
    stations,
    segments,
    interchanges,
    totalStops,
    estimatedMinutes: Math.round(totalStops * 3 + interchanges.length * 5),
    lastTrainSummary: segments[0].lastTrainTime,
    exitTip: destination.exitTip ?? 'Follow station exit signs to the shaded taxi bay.',
  };
}
