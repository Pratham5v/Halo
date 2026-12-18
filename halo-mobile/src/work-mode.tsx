import { createContext, useContext, useEffect, useState, useRef, type ReactNode } from 'react';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { directoryKey } from './work-roster';
import { useSession } from './session';
import { demoReport, stats } from './shift-report';

type Mode = 'personal' | 'work';
const Context = createContext({ mode: 'personal' as Mode,
  checking: false, acknowledge: () => {}, mayaSafe: false, markMayaSafe: async () => {}, complete: false, ready: false, finish: async (_value: boolean) => {} });

export function WorkModeProvider({ children }: { children: ReactNode }) {
  const { account, mode } = useSession();
  const key = 'halo.work.evening.v1.' + encodeURIComponent(account ?? '').replaceAll('%', '_');
  const [state, setState] = useState({ key: '', complete: false, mayaSafe: false });
  const [checkingKey, setCheckingKey] = useState('');
  const busy = useRef(false);
  const ready = state.key === key;
  const complete = ready && state.complete;
  useEffect(() => {
    let current = true;
    const read = async () => Platform.OS === 'web' ? localStorage.getItem(key) : SecureStore.getItemAsync(key);
    void read().then(value => { if (current) setState({ key, complete: value === '1', mayaSafe: value === 'safe' }); }).catch(() => undefined);
    return () => { current = false; };
  }, [key]);

  async function markMayaSafe() {
    if (!ready || busy.current) return;
    busy.current = true;
    try {
      if (Platform.OS === 'web') localStorage.setItem(key, 'safe');
      else await SecureStore.setItemAsync(key, 'safe');
      setCheckingKey('');
      setState({ key, complete: false, mayaSafe: true });
    } finally {
      busy.current = false;
    }
  }

  async function finish(value: boolean) {
    if (busy.current || !ready || value === complete) return;
    busy.current = true;
    try {
      if (!value) {
        const sosKey = directoryKey(account)+'.sos';
        if (Platform.OS === 'web') localStorage.removeItem(sosKey);
        else await SecureStore.deleteItemAsync(sosKey);
      }
      if (Platform.OS === 'web') localStorage.setItem(key, value ? '1' : '0');
      else await SecureStore.setItemAsync(key, value ? '1' : '0');
      setCheckingKey('');
      setState({ key, complete: value, mayaSafe: false });
      if (value && Platform.OS === 'android') {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const notifications: typeof import('expo-notifications') = require('expo-notifications');
        if ((await notifications.getPermissionsAsync()).granted) {
          await notifications.scheduleNotificationAsync({
            content: { title: 'Demo · Everyone’s home safe.', body: stats(demoReport).summary,
              data: { kind: 'shift_complete', shift_id: 'demo', demoKey: key } },
            trigger: { channelId: 'halo-safe-v1' },
          });
        }
      }
    } finally { busy.current = false; }
  }
  return <Context.Provider value={{ mode, complete, ready, finish, mayaSafe: ready && state.mayaSafe, markMayaSafe, checking: checkingKey === key, acknowledge: () => setCheckingKey(key) }}>{children}</Context.Provider>;
}
export const useWorkMode = () => useContext(Context);