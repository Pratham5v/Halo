import { requireOptionalNativeModule } from 'expo';
import type { TokenResponse } from 'expo-auth-session';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { apiBase } from './api';

const domain = process.env.EXPO_PUBLIC_HALO_COGNITO_DOMAIN?.trim().replace(/\/+$/, '') ?? '';
const clientId = process.env.EXPO_PUBLIC_HALO_COGNITO_CLIENT_ID?.trim() ?? '';
const redirectUri = 'halo://auth/callback';
const key = 'halo.cognito.session';
const refreshWindowMs = 60_000;
const localDevApi = __DEV__ && /^http:\/\/(?:localhost|127\.0\.0\.1|10\.0\.2\.2)(?::\d+)?(?:\/|$)/i.test(apiBase);
const secureApi = /^https:\/\//i.test(apiBase) || localDevApi;

export const cognitoAvailable = Platform.OS === 'android' &&
  Constants.executionEnvironment !== ExecutionEnvironment.StoreClient &&
  /^https:\/\/[a-z0-9.-]+$/i.test(domain) && /^[a-z0-9]+$/i.test(clientId);

const browserAvailable = cognitoAvailable && Boolean(requireOptionalNativeModule('ExpoWebBrowser'));

const discovery = {
  authorizationEndpoint: `${domain}/oauth2/authorize`,
  tokenEndpoint: `${domain}/oauth2/token`,
};
const provider = `${domain}/${clientId}`;

type Tokens = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
};
type SavedSession = Tokens & { work?: boolean; provider: string; account: string };

export class CognitoSessionExpired extends Error {
  constructor() {
    super('Your email session has expired. Sign in again to continue.');
  }
}

function sessionTokens(response: TokenResponse, previousRefreshToken?: string): Tokens {
  const refreshToken = response.refreshToken ?? previousRefreshToken;
  if (!response.accessToken || !refreshToken || !response.expiresIn || !Number.isFinite(response.expiresIn) || response.expiresIn <= 0) {
    throw new Error('Cognito returned an incomplete session. Try signing in again.');
  }
  return { accessToken: response.accessToken, refreshToken, expiresAt: Date.now() + response.expiresIn * 1000 };
}

export async function authorizeWithCognito(): Promise<Tokens | null> {
  if (!cognitoAvailable) throw new Error('Email sign-in is unavailable in this build.');
  if (!browserAvailable) {
    throw new Error('Install the latest Halo Android development build to use email sign-in.');
  }
  if (!secureApi) {
    throw new Error('Email sign-in requires an HTTPS Halo API or a local Android development connection.');
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { AuthRequest, CodeChallengeMethod, Prompt, ResponseType, exchangeCodeAsync }: typeof import('expo-auth-session') = require('expo-auth-session');
    const request = new AuthRequest({
      clientId,
      redirectUri,
      responseType: ResponseType.Code,
      scopes: ['openid', 'email'],
      codeChallengeMethod: CodeChallengeMethod.S256,
      usePKCE: true,
      prompt: Prompt.Login,
    });
    const response = await request.promptAsync(discovery);
    if (response.type === 'cancel' || response.type === 'dismiss') return null;
    if (response.type !== 'success' || !response.params.code || !request.codeVerifier) {
      throw new Error('The Cognito authorization did not complete.');
    }
    const tokens = await exchangeCodeAsync({
      clientId, code: response.params.code, redirectUri,
      extraParams: { code_verifier: request.codeVerifier },
    }, discovery);
    return sessionTokens(tokens);
  } catch {
    throw new Error('Couldn’t finish email sign-in. Try again.');
  }
}

function sessionFor(initial: SavedSession) {
  let saved = initial;
  let refresh: Promise<string> | undefined;
  let clearing: Promise<void> | undefined;
  let closed = false;

  async function refreshAccessToken() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { TokenError, refreshAsync }: typeof import('expo-auth-session') = require('expo-auth-session');
    let response: TokenResponse;
    try {
      response = await refreshAsync({ clientId, refreshToken: saved.refreshToken }, discovery);
    } catch (error) {
      if (error instanceof TokenError && error.code === 'invalid_grant') throw new CognitoSessionExpired();
      throw new Error('Couldn’t refresh your Halo session. Check your connection and try again.');
    }
    if (closed) throw new CognitoSessionExpired();
    const next = { ...saved, ...sessionTokens(response, saved.refreshToken) };
    await SecureStore.setItemAsync(key, JSON.stringify(next));
    saved = next;
    return saved.accessToken;
  }

  return {
    account: initial.account, work: initial.work === true,
    getAccessToken: async () => {
      if (closed) throw new CognitoSessionExpired();
      if (saved.expiresAt - Date.now() > refreshWindowMs) return saved.accessToken;
      refresh ??= refreshAccessToken().finally(() => { refresh = undefined; });
      return refresh;
    },
    clear: () => {
      closed = true;
      clearing ??= (async () => {
        // An in-flight refresh may already be writing its new token to SecureStore.
        await refresh?.catch(() => undefined);
        await SecureStore.deleteItemAsync(key);
      })().catch(error => { clearing = undefined; throw error; });
      return clearing;
    },
  };
}

export async function restoreCognitoSession() {
  if (!browserAvailable || !secureApi) return null;
  const value = await SecureStore.getItemAsync(key);
  if (!value) return null;
  const saved: Partial<SavedSession> | null = JSON.parse(value);
  if (!saved || saved.provider !== provider || typeof saved.account !== 'string' ||
    typeof saved.accessToken !== 'string' || typeof saved.refreshToken !== 'string' ||
    typeof saved.expiresAt !== 'number' || !Number.isFinite(saved.expiresAt)) return null;
  return sessionFor({
    provider, work: saved.work === true, account: saved.account, accessToken: saved.accessToken,
    refreshToken: saved.refreshToken, expiresAt: saved.expiresAt,
  });
}

export async function saveCognitoSession(account: string, tokens: Tokens, work: boolean) {
  const saved = { ...tokens, account, provider, work };
  await SecureStore.setItemAsync(key, JSON.stringify(saved));
  return sessionFor(saved);
}

export type CognitoSession = ReturnType<typeof sessionFor>;
