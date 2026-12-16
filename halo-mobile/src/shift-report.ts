import { arrivals } from './work-roster';

export type RecordRow = { name: string; left: string; arrived: string; due: string; incident: boolean };
export type ShiftReport = {
  id: string; day: string; label: string; records: RecordRow[];
  excluded: { name: string; reason: 'leave' | 'remote' | 'opt_out' }[];
};

const stamp = (minutes: number) => new Date(Date.UTC(2026, 11, 15, 14, 30 + minutes)).toISOString();
export const demoReport: ShiftReport = {
  id: 'demo', label: 'Operations · Evening shift', day: '2026-12-15',
  records: [
    { name: 'Maya Rao', left: stamp(-22), due: stamp(10), arrived: stamp(29), incident: true },
    ...arrivals.map(([name, eta], i) => {
      const due = (Number(eta[0]) - 8) * 60 + Number(eta.slice(2, 4));
      return { name, left: stamp(Math.min(24, due - 32 - i % 4)), due: stamp(due),
        arrived: stamp(due + [0, -1, 1, 0, -1, -2, 0, -1, 0][i]), incident: false };
    }),
  ],
  excluded: [{ name: 'Anika', reason: 'leave' }, { name: 'Kunal', reason: 'remote' }, { name: 'Zoya', reason: 'opt_out' }],
};
export const reasons = { leave: 'On leave', remote: 'Remote', opt_out: 'Opted out' };
export function clock(iso: string) {
  return new Date(iso).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
}
export function stats(report: ShiftReport) {
  const rows = report.records;
  const first = new Date(Math.min(...rows.map(r => Date.parse(r.left)))).toISOString();
  const last = rows[rows.length - 1].arrived;
  const average = Math.round(rows.reduce((sum, r) => sum + Date.parse(r.arrived) - Date.parse(r.left), 0) / rows.length / 60000);
  const delayed = rows.filter(r => Date.parse(r.arrived) > Date.parse(r.due)).length;
  const resolved = rows.filter(r => r.incident).length;
  const summary = 'All ' + rows.length + ' travellers arrived safely. Last arrival at ' + clock(last) + '.';
  return { first, last, average, delayed, resolved, summary };
}
