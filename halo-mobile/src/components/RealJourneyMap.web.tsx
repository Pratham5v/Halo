import type { Journey } from '../api';
import { JourneyMapFallback } from './JourneyMapFallback';

export const hasRealMaps = false;

export function RealJourneyMap({ trip, height }: { trip: Journey; height: number; sosEdge: 'left' | 'right' }) {
  return <JourneyMapFallback trip={trip} height={height} message="Open Halo on Android for the route map." />;
}

export function PreviewMap({ points, accent = 'violet', height = 180 }: {
  points: [number, number][]; accent?: 'violet' | 'sos'; height?: number;
}) {
  if (!points.length) return null;
  const stroke = accent === 'sos' ? '#972B33' : '#4720EA';
  if (points.length === 1) {
    return <svg viewBox="0 0 320 180" style={{ width: '100%', height, background: '#EFEAF8', borderRadius: 16 }}>
      <circle cx={160} cy={90} r={22} fill={stroke} opacity={0.14} />
      <circle cx={160} cy={90} r={9} fill={stroke} stroke="#FFFFFF" strokeWidth={3} />
    </svg>;
  }
  const factor = Math.cos(points[0][1] * Math.PI / 180);
  const x = points.map(p => p[0] * factor);
  const y = points.map(p => -p[1]);
  const w = Math.max(...x) - Math.min(...x);
  const h = Math.max(...y) - Math.min(...y);
  const scale = Math.min(280 / (w || 1e-7), 140 / (h || 1e-7));
  const left = Math.min(...x) + w / 2;
  const top = Math.min(...y) + h / 2;
  return <svg viewBox="0 0 320 180" style={{ width: '100%', height, background: '#EFEAF8', borderRadius: 16 }}>
    <polyline points={x.map((v, i) => [160 + (v - left) * scale, 90 + (y[i] - top) * scale].join(',')).join(' ')} fill="none" stroke="#FFFFFF" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
    <polyline points={x.map((v, i) => [160 + (v - left) * scale, 90 + (y[i] - top) * scale].join(',')).join(' ')} fill="none" stroke={stroke} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
    {[0, x.length - 1].map(i => <circle key={i} cx={160 + (x[i] - left) * scale} cy={90 + (y[i] - top) * scale} r={7} fill={i ? 'white' : stroke} stroke={stroke} strokeWidth={3} />)}
  </svg>;
}

export function PinDropMap(_props: {
  point: [number, number]; onSelect: (next: [number, number]) => void; height?: number;
}) {
  return null;
}
