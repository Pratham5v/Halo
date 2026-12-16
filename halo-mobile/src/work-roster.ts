export const arrivals = [
  ['Riya Sen', '8:32 PM'], ['Kabir Mehta', '8:38 PM'], ['Dev Shah', '8:45 PM'],
  ['Neha', '8:47 PM'], ['Aarav', '8:50 PM'], ['Meera', '8:55 PM'],
  ['Ishaan', '9:03 PM'], ['Ananya', '9:08 PM'], ['Vikram', '9:15 PM'],
];

export const mayaPhone = '+917000107108';

export type Member = { name: string; eta?: string; overdue?: boolean; phone?: string };
export type Shift = { team: string; label: string; start: number; end: number; members: Member[] };
export const shifts: Shift[] = [
  { team: 'Operations', label: 'Evening shift', start: 18, end: 22, members: [
    { name: 'Maya Rao', overdue: true, phone: mayaPhone },
    ...arrivals.map(([name, eta]) => ({ name, eta })),
  ] },
  { team: 'Operations', label: 'Night shift', start: 22, end: 30, members: [
    { name: 'Priya' }, { name: 'Sam' }, { name: 'Ira' },
  ] },
  { team: 'Field services', label: 'Evening shift', start: 16, end: 21, members: [
    { name: 'Nisha' }, { name: 'Arjun' }, { name: 'Karan' },
  ] },
];
export type Directory = Record<string, Member[]>;

export const shiftKey = (shift: Shift) => shift.team + ' · ' + shift.label;
export const hour = (value: number) => (value % 12 || 12) + (value % 24 >= 12 ? ' PM' : ' AM');


export const directoryKey = (account: string | null) =>
  'halo.teams.' + encodeURIComponent(account ?? 'local').replaceAll('%', '_');
export const profileRoute = (name: string, shift = shifts[0]) => ({
  pathname: '/employee' as const, params: { name, shift: shiftKey(shift) },
});
