import { createContext, useContext, useState, type ReactNode } from 'react';
type Mode = 'personal' | 'work';
const Context = createContext<{ mode: Mode; setMode: (value: Mode) => void }>({ mode: 'personal', setMode: () => {} });
export function WorkModeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>('personal');
  return <Context.Provider value={{ mode, setMode }}>{children}</Context.Provider>;
}
export const useWorkMode = () => useContext(Context);
