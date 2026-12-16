import type { Journey } from '../api';
import { JourneyMapFallback } from './JourneyMapFallback';

export function RealJourneyMap({ trip, height }: { trip: Journey; height: number; sosEdge: 'left' | 'right' }) {
  return <JourneyMapFallback trip={trip} height={height} message="Open Halo on Android for the route map." />;
}

export function PreviewMap({ points }: { points: [number, number][] }) {
  if (points.length < 2) return null;
  const factor = Math.cos(points[0][1] * Math.PI / 180);
  const x = points.map(p => p[0] * factor);
  const y = points.map(p => -p[1]);
  const w = Math.max(...x) - Math.min(...x);
  const h = Math.max(...y) - Math.min(...y);
  const scale = Math.min(280 / (w || 1e-7), 140 / (h || 1e-7));
  const left = Math.min(...x) + w / 2;
  const top = Math.min(...y) + h / 2;
  return <svg viewBox="0 0 320 180" style={{ width: '100%', height: 180, background: '#F0ECFA', borderRadius: 16 }}>
    <polyline points={x.map((v,i) => [160 + (v-left)*scale,90 + (y[i]-top)*scale].join(',')).join(' ')} fill="none" stroke="#4527E7" strokeWidth={4} />
    {[0,x.length-1].map(i => <circle key={i} cx={160+(x[i]-left)*scale} cy={90+(y[i]-top)*scale} r={7} fill={i ? 'white' : '#4527E7'} stroke="#4527E7" strokeWidth={3} />)}
  </svg>;
}
