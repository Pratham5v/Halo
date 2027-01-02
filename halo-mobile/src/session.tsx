import { usePathname } from 'expo-router';
import { bindLocationAccount, leaveAccount } from './live-location';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

import { betaEmailLogin, betaEmailRegister, createApi, demoAccounts, demoPhoneSignIn, type Circle, type ConnectRequestItem, type EmergencyContact, type InvitePreview, type InboxItem, type JourneySummary, type Me, type SavedTrip, type SOSIncident } from './api';
import { authorizeWithCognito, CognitoSessionExpired, restoreCognitoSession, saveCognitoSession, type CognitoSession } from './cognito';
import { demoCode, demoPhone, readDemoSignIn, readOnboardingDone, saveDemoSignIn, saveOnboardingDone } from './demo-sign-in';
import { flushOfflineQueue } from './offline-queue';
import { changePushAccount, restorePushAccount, usesAndroidPush } from './push-device';
import { readAvatarChoice } from './user-preferences';

import type { WorkFeed } from './work-inbox';

type Data = { assignments: WorkFeed[]; shift?: WorkFeed; me: Me; circles: Circle[]; pendingInvites: InvitePreview[]; connectionRequests: ConnectRequestItem[]; trips: SavedTrip[]; journeys: JourneySummary[]; inbox: InboxItem[]; emergencyContacts: EmergencyContact[] };
type Account =
  | { kind: 'demo'; name: string; token: string }
  | { kind: 'cognito'; name: string; session: CognitoSession };
export type Mode = 'personal' | 'work';
const duressKey = (userId: number) => `halo.sos.duress-hidden.${userId}`;
async function readDuressHidden(userId: number): Promise<string | null> {
  try {
    return Platform.OS === 'web'
      ? globalThis.localStorage?.getItem(duressKey(userId)) ?? null
      : await SecureStore.getItemAsync(duressKey(userId));
  } catch {
    return null;
  }
}
async function writeDuressHidden(userId: number, incidentId: string | null): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (incidentId) globalThis.localStorage?.setItem(duressKey(userId), incidentId);
      else globalThis.localStorage?.removeItem(duressKey(userId));
    } else {
      if (incidentId) await SecureStore.setItemAsync(duressKey(userId), incidentId);
      else await SecureStore.deleteItemAsync(duressKey(userId));
    }
  } catch {
    // Non-blocking.
  }
}
type Session = {
  mode: Mode;
  employee: boolean;
  switchPerspective: () => Promise<void>;
  selectShift: (id:string) => void;
  ready: boolean;
  api: ReturnType<typeof createApi> | null;
  account: string | null;
  profileName: string | undefined;
  profileAvatar: string | null;
  memberAvatars: Record<string, string>;
  setProfileAvatar: (choice: string | null) => void;
  activeSos: SOSIncident | null;
  setActiveSos: (incident: SOSIncident | null) => void;
  hideSosForDuress: (incidentId: string) => void;
  displaySosActive: boolean;
  displaySosStartedAt: string | null;
  isDemo: boolean;
  signInCognito: (mode: Mode) => Promise<void>;
  signOutCognito: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  registerEmail: (email: string, password: string, firstName?: string) => Promise<void>;
  signInDemo: (code: string, mode: Mode, phone?: string) => Promise<void>;
  needsOnboarding: boolean;
  completeOnboarding: () => Promise<void>;
  resetDemoSignIn: () => Promise<void>;
  switchAccount: (name: string) => Promise<void>;
  data: Data | null;
  error: string | null;
  refreshing: boolean;
  refresh: () => Promise<void>;
};

const Context = createContext<Session | undefined>(undefined);

function SosRouteObserver({ onChange }: { onChange: (isSos: boolean) => void }) {
  const pathname = usePathname();
  const isSos = pathname === '/sos' || pathname.startsWith('/sos-alert/');
  useEffect(() => {
    onChange(isSos);
  }, [isSos, onChange]);
  return null;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);
  const api = useMemo(() => {
    if (!account) return null;
    if (account.kind === 'demo') return createApi(account.token);
    return createApi(async () => {
      try {
        return await account.session.getAccessToken();
      } catch (error) {
        if (error instanceof CognitoSessionExpired) {
          await account.session.clear();
          setAccount(current => current === account ? null : current);
        }
        throw error;
      }
    }, 'Bearer');
  }, [account]);
  useEffect(() => {
    bindLocationAccount(account?.name, api);
    return () => bindLocationAccount();
  }, [account, api]);
  const [snapshot, setSnapshot] = useState<{ account: string; data: Data } | null>(null);
  const [activeSosState, setActiveSosState] = useState<{ account: string; incident: SOSIncident | null } | null>(null);
  const [duressHiddenState, setDuressHiddenState] = useState<{ userId: number; id: string | null } | null>(null);
  const [failure, setFailure] = useState<{ account: string; message: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const sequence = useRef(0);

  useEffect(() => {
    let mounted = true;
    void (async (): Promise<Account | null> => {
      const cognito = await restoreCognitoSession().catch(() => null);
      if (cognito) return { kind: 'cognito', name: cognito.account, session: cognito };
      const stored = await readDemoSignIn();
      if (!stored) return null;
      if (typeof stored === 'object') return { kind: 'demo', ...stored };
      const demo = demoAccounts.find(item => item.name === stored);
      return demo ? { kind: 'demo', ...demo } : null;
    })().catch(() => null).then(restored => {
      if (mounted) {
        setAccount(restored);
        setReady(true);
      }
    });
    return () => { mounted = false; };
  }, []);

  const [employeeKey,setEmployeeKey] = useState('');
  const [onboardingState, setOnboardingState] = useState<{ account: string; done: boolean }>({ account: '', done: true });
  const [choice,setChoice] = useState('');
  const employee = account?.kind === 'demo' ? account.name === 'WorkMaya' :
    !!account?.session.work && employeeKey === account.name;
  const work = account?.kind === 'cognito' ? account.session.work : account?.name === 'Prathmesh' || employee;
  useEffect(() => {
    let active = true;
    if (!account || work) return;
    void readOnboardingDone(account.name).then(done => {
      if (active) setOnboardingState({ account: account.name, done });
    }).catch(() => {
      if (active) setOnboardingState({ account: account.name, done: true });
    });
    return () => { active = false; };
  }, [account, work]);
  const [onSosRoute, setOnSosRoute] = useState(false);
  const personal = employee || !work || onSosRoute;
  const refresh = useCallback(async (quiet = false) => {
    if (!api || !account) return;
    const attempt = ++sequence.current;
    if (!quiet) setRefreshing(true);
    try {
      await flushOfflineQueue(account.name, api).catch(() => undefined);
      const [me, allCircles, pendingInvites, connectionRequests, trips, journeys, inbox, feeds, emergencyContacts, sosList] = await Promise.all([
        api.me(), personal ? api.circles() : [], personal && !employee ? api.pendingInvites().catch(() => []) : [],
        personal && !employee ? api.connectRequests().catch(() => [] as ConnectRequestItem[]) : [],
        employee || !work ? api.savedTrips() : [],
        personal ? api.journeys() : [], !work ? api.inbox() : [],
        employee ? api.workInbox('', '') : [],
        personal ? api.emergencyContacts().catch(() => [] as EmergencyContact[]) : [],
        personal ? api.sosIncidents().catch(() => [] as SOSIncident[]) : [],
      ]);
      const openSos = sosList.find(item => item.status === 'active') ?? null;
      const assignments = feeds.filter(f=>!f.manager);
      const shift = assignments.find(f=>['active','overdue'].includes(f.trip_status ?? '')) ??
        assignments.find(f=>f.id===choice && !f.completed) ?? assignments.find(f=>!f.completed) ?? assignments[0];
      // Work journeys may only use a private audience with this shift's manager.
      const circles = employee ? allCircles.filter(c=>c.members.length===2 &&
        c.members.some(m=>m.user_id===shift?.manager_id)) : allCircles;
      if (sequence.current === attempt) {
        setSnapshot(previous => {
          if (!personal && previous?.account === account.name && !previous.data.circles.length &&
              !previous.data.journeys.length && JSON.stringify(previous.data.me) === JSON.stringify(me)) return previous;
          return { account: account.name, data: { me, circles, pendingInvites, connectionRequests, trips, journeys, inbox, assignments, shift, emergencyContacts } };
        });
        setActiveSosState({ account: account.name, incident: openSos });
        if (!openSos) {
          setDuressHiddenState({ userId: me.id, id: null });
          void writeDuressHidden(me.id, null);
        }
        setFailure(null);
      }
    } catch (error) {
      if (sequence.current === attempt) setFailure({ account: account.name, message: errorMessage(error) });
    } finally {
      if (sequence.current === attempt) setRefreshing(false);
    }
  }, [api, account, personal, work, employee, choice]);

  useEffect(() => {
    if (!api || !account) return;
    let alive = true;
    const syncPending = () => {
      if (AppState.currentState !== 'active') return;
      void flushOfflineQueue(account.name, api)
        .then(({ synced }) => {
          if (alive && synced > 0) void refresh(true);
        })
        .catch(() => undefined);
    };
    syncPending();
    const timer = setInterval(syncPending, 15_000);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') syncPending();
    });
    return () => {
      alive = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [account, api, refresh]);

  useEffect(() => {
    const initial = setTimeout(() => void refresh(true), 0);
    const interval = personal && setInterval(() => {
      if (AppState.currentState === 'active') void refresh(true);
    }, 12_000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh(true);
    });
    return () => {
      sequence.current += 1;
      clearTimeout(initial);
      if (interval) clearInterval(interval);
      subscription.remove();
    };
  }, [refresh, personal]);

  const data = useMemo(
    () => (snapshot && snapshot.account === account?.name ? snapshot.data : null),
    [snapshot, account?.name],
  );
  const accountName = account?.name ?? null;
  const isDemo = account?.kind === 'demo' && !account.name.startsWith('email:');
  const mode: Mode = work ? 'work' : 'personal';
  const profileName = data?.me.first_name || (account?.kind === 'demo' && !account.name.startsWith('email:') ? account.name : undefined);
  const meUserId = data?.me.id;
  const [avatarState, setAvatarState] = useState<{ userId: number; value: string | null } | null>(null);
  useEffect(() => {
    if (meUserId === undefined) return;
    let active = true;
    void readAvatarChoice(meUserId)
      .then(choice => { if (active) setAvatarState({ userId: meUserId, value: choice }); })
      .catch(() => { if (active) setAvatarState({ userId: meUserId, value: null }); });
    return () => { active = false; };
  }, [meUserId]);
  const localAvatar = meUserId !== undefined && avatarState?.userId === meUserId ? avatarState.value : null;
  const serverAvatar = data?.me.avatar?.trim() || null;
  const profileAvatar = localAvatar || serverAvatar;
  const setProfileAvatar = useCallback((choice: string | null) => {
    if (meUserId !== undefined) setAvatarState({ userId: meUserId, value: choice });
  }, [meUserId]);
  const syncedAvatarRef = useRef<string | null>(null);
  useEffect(() => {
    if (!api || meUserId === undefined || !localAvatar) return;
    if (/^(file|content|https?|data):/i.test(localAvatar)) return;
    const key = `${meUserId}:${localAvatar}`;
    if (syncedAvatarRef.current === key || data?.me.avatar === localAvatar) return;
    if (data?.me.avatar) return;
    syncedAvatarRef.current = key;
    void api.updateMe({ avatar: localAvatar }).catch(() => {
      syncedAvatarRef.current = null;
    });
  }, [api, meUserId, localAvatar, data?.me.avatar]);
  const meFirstName = data?.me.first_name;
  const memberCircles = data?.circles;
  const memberAvatars = useMemo(() => {
    const map: Record<string, string> = {};
    for (const circle of memberCircles ?? []) {
      for (const member of circle.members) {
        const key = member.name?.trim().toLowerCase();
        const choice = member.avatar?.trim();
        if (key && choice && !map[key]) {
          map[key] = choice;
        }
      }
    }
    const meKey = meFirstName?.trim().toLowerCase();
    if (meKey && profileAvatar) {
      map[meKey] = profileAvatar;
    }
    return map;
  }, [memberCircles, meFirstName, profileAvatar]);
  useEffect(() => {
    if (meUserId === undefined) return;
    let active = true;
    void readDuressHidden(meUserId).then(id => {
      if (active) setDuressHiddenState({ userId: meUserId, id });
    });
    return () => { active = false; };
  }, [meUserId]);
  const activeSos = activeSosState && activeSosState.account === account?.name ? activeSosState.incident : null;
  const setActiveSos = useCallback((incident: SOSIncident | null) => {
    if (!account) return;
    setActiveSosState({ account: account.name, incident });
    if (!incident && meUserId !== undefined) {
      setDuressHiddenState({ userId: meUserId, id: null });
      void writeDuressHidden(meUserId, null);
    }
  }, [account, meUserId]);
  const hideSosForDuress = useCallback((incidentId: string) => {
    if (meUserId === undefined) return;
    setDuressHiddenState({ userId: meUserId, id: incidentId });
    void writeDuressHidden(meUserId, incidentId);
  }, [meUserId]);
  const duressHiddenId = meUserId !== undefined && duressHiddenState?.userId === meUserId ? duressHiddenState.id : null;
  const realVisibleSos = activeSos && activeSos.id !== duressHiddenId ? activeSos : null;
  const displaySosActive = Boolean(realVisibleSos);
  const displaySosStartedAt = realVisibleSos?.started_at ?? null;
  const needsOnboarding = Boolean(
    ready && account && !work && data &&
    onboardingState.account === account.name && !onboardingState.done &&
    (account.name.startsWith('phone:') || account.name.startsWith('email:') || (!data.me.first_name && !data.circles.length)),
  );
  const error = failure && failure.account === account?.name ? failure.message : null;

  const value = useMemo<Session>(() => ({
    ready,
    employee,
    selectShift: setChoice,
    switchPerspective: async () => {
      if (!work || !account) return;
      if (account.kind === 'demo') {
        const next = demoAccounts.find(a=>a.name===(employee?'Prathmesh':'WorkMaya'));
        if (!next) throw new Error('Employee demo is not configured. Reload Expo with the employee demo token.');
        if (data?.journeys.some(j=>j.sender_id===data.me.id && j.location_active)) {
          throw new Error('Stop live sharing before changing demo accounts.');
        }
        await leaveAccount(account.name,api);
        if (usesAndroidPush) await changePushAccount(next.name,api);
        await saveDemoSignIn(next.name);
        setAccount({kind:'demo', ...next});
      } else setEmployeeKey(employee?'':account.name);
      sequence.current++;
      setChoice('');
      setSnapshot(null);
      setFailure(null);
    },
    mode,
    api,
    account: accountName,
    profileName,
    profileAvatar,
    memberAvatars,
    setProfileAvatar,
    activeSos,
    setActiveSos,
    hideSosForDuress,
    displaySosActive,
    displaySosStartedAt,
    isDemo,
    signInCognito: async (nextMode) => {
      const tokens = await authorizeWithCognito();
      if (!tokens) return;
      const me = await createApi(tokens.accessToken, 'Bearer').me();
      const name = `cognito:${me.id}`;
      await saveDemoSignIn(false);
      const session = await saveCognitoSession(name, tokens, nextMode === 'work');
      if (usesAndroidPush) {
        const previousName = await restorePushAccount().catch(() => null);
        const previousDemo = demoAccounts.find(item => item.name === previousName);
        void changePushAccount(name, previousDemo ? createApi(previousDemo.token) : null).catch(() => undefined);
      }
      setAccount({ kind: 'cognito', name, session });
    },
    signOutCognito: async () => {
      if (account?.kind !== 'cognito') return;
      await leaveAccount(account.name, api);
      if (usesAndroidPush) await changePushAccount(null, api).catch(() => undefined);
      await account.session.clear();
      setEmployeeKey('');
      setSnapshot(null);
      setFailure(null);
      setAccount(null);
    },
    signInEmail: async (email, password) => {
      const res = await betaEmailLogin(email, password);
      const next = { name: `email:${res.email.toLowerCase()}`, token: res.token };
      if (usesAndroidPush) {
        const previousName = await restorePushAccount().catch(() => null);
        const previous = demoAccounts.find(item => item.name === previousName);
        await changePushAccount(next.name, previous ? createApi(previous.token) : null).catch(() => undefined);
      }
      if (res.is_new) await saveOnboardingDone(next.name, false);
      await saveDemoSignIn(next);
      setAccount({ kind: 'demo', ...next });
    },
    registerEmail: async (email, password, firstName = '') => {
      const res = await betaEmailRegister(email, password, firstName);
      const next = { name: `email:${res.email.toLowerCase()}`, token: res.token };
      if (usesAndroidPush) {
        const previousName = await restorePushAccount().catch(() => null);
        const previous = demoAccounts.find(item => item.name === previousName);
        await changePushAccount(next.name, previous ? createApi(previous.token) : null).catch(() => undefined);
      }
      await saveOnboardingDone(next.name, false);
      await saveDemoSignIn(next);
      setAccount({ kind: 'demo', ...next });
    },
    signInDemo: async (code, nextMode, phone) => {
      if (code !== demoCode) throw new Error('That code doesn’t match. Try again.');
      const cleanPhone = (phone ?? '').replace(/\D/g, '');
      if (nextMode === 'personal' && cleanPhone.length === 10 && cleanPhone !== demoPhone) {
        const res = await demoPhoneSignIn(`+91${cleanPhone}`, code);
        const next = { name: `phone:${cleanPhone}`, token: res.token };
        if (usesAndroidPush) {
          const previousName = await restorePushAccount();
          const previous = demoAccounts.find(item => item.name === previousName);
          await changePushAccount(next.name, previous ? createApi(previous.token) : null).catch(() => undefined);
        }
        if (res.is_new) await saveOnboardingDone(next.name, false);
        await saveDemoSignIn(next);
        setAccount({ kind: 'demo', ...next });
        return;
      }
      const name = nextMode === 'work' ? 'Prathmesh' : 'Maya';
      const selected = demoAccounts.find(item => item.name === name);
      if (!selected) throw new Error(name + ' demo account is unavailable in this build.');
      if (usesAndroidPush) {
        const previousName = await restorePushAccount();
        const previous = demoAccounts.find(item => item.name === previousName);
        const change = changePushAccount(selected.name, previous ? createApi(previous.token) : null);
        if (previousName?.startsWith('cognito:')) await change.catch(() => undefined);
        else await change;
      }
      await saveDemoSignIn(selected.name);
      setAccount({ kind: 'demo', ...selected });
    },
    needsOnboarding,
    completeOnboarding: async () => {
      if (!account) return;
      await saveOnboardingDone(account.name, true);
      setOnboardingState({ account: account.name, done: true });
    },
    resetDemoSignIn: async () => {
      if (account) await leaveAccount(account.name, api);
      if (usesAndroidPush) await changePushAccount(null, api);
      if (account?.name === 'phone:8080808080') {
        await api?.resetDemoPhone().catch(() => undefined);
        await saveOnboardingDone(account.name, false);
      }
      if (account?.name.startsWith('email:')) {
        await api?.logout().catch(() => undefined);
      }
      await saveDemoSignIn(false);
      setSnapshot(null);
      setFailure(null);
      setAccount(null);
    },
    switchAccount: async (name: string) => {
      if (account?.kind !== 'demo' || work || ['Prathmesh','WorkMaya'].includes(name)) return;
      const next = demoAccounts.find(item => item.name === name);
      if (!next || next.name === account.name) return;
      if (usesAndroidPush) await changePushAccount(name, api);
      await saveDemoSignIn(next.name);
      setAccount({ kind: 'demo', ...next });
    },
    data,
    error,
    refreshing,
    refresh,
  }), [
    ready,
    employee,
    work,
    account,
    data,
    api,
    mode,
    accountName,
    profileName,
    profileAvatar,
    memberAvatars,
    setProfileAvatar,
    activeSos,
    setActiveSos,
    hideSosForDuress,
    displaySosActive,
    displaySosStartedAt,
    isDemo,
    needsOnboarding,
    error,
    refreshing,
    refresh,
  ]);

  return (
    <Context.Provider value={value}>
      <SosRouteObserver onChange={setOnSosRoute} />
      {children}
    </Context.Provider>
  );
}

export function useSession() {
  const session = useContext(Context);
  if (!session) throw new Error('Halo session is unavailable.');
  return session;
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

export function useAction() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (action: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);

  return { busy, error, run, clear: () => setError(null) };
}

export function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
