import type { WorkFeed } from './work-inbox';
import type { ShiftReport } from './shift-report';
import { Platform } from 'react-native';
import { reportHaloError, type HaloSentryFlow } from './sentry';

import type { components } from './api-schema';

type Schema = components['schemas'];
export type Me = Schema['Me'] & { avatar?: string };
export type CircleMember = Schema['Member'] & { avatar?: string };
export type Circle = Omit<Schema['Circle'], 'members'> & { kind?: 'group' | 'direct'; members: CircleMember[] };
export type ConnectRequestItem = {
  id: string;
  user_id: number;
  name: string;
  avatar?: string;
  context_label?: string;
  created_at: string;
};
export type ConnectProfile = {
  short_code: string;
  token: string;
  link_url: string;
  paused: boolean;
  updated_at: string;
  pending_requests: ConnectRequestItem[];
};
export type ConnectPreview = {
  is_self: boolean;
  user_id: number;
  name: string;
  avatar?: string;
  context_label?: string;
  already_connected?: boolean;
  circle_id?: string | null;
  pending_direction?: 'incoming' | 'outgoing' | null;
  request_id?: string | null;
};
export function isDirectCircle(circle: Circle | undefined): boolean {
  return circle?.kind === 'direct';
}
export function getDirectPeer(circle: Circle, myUserId?: number): CircleMember | undefined {
  return circle.members.find(m => m.user_id !== myUserId) ?? circle.members[0];
}
export function circleDisplayName(circle: Circle, myUserId?: number): string {
  if (circle.kind === 'direct') {
    return getDirectPeer(circle, myUserId)?.name || circle.name;
  }
  return circle.name;
}
export type InviteOutput = Schema['InviteOutput'];
export type PendingCircleInvite = Schema['PendingCircleInvite'];
export type InvitePreview = Schema['InvitePreview'];
export type TravelPostcardPayload = {
  moment?: string;
  area?: string;
  local_time?: string;
  note?: string;
  photo_data_url?: string;
};
export type ChatMedia = {
  kind: 'photo' | 'voice';
  data_url: string;
  duration_ms?: number;
};
export type PostcardReaction = 'heart' | 'safe_travels' | 'call_soon';
export type EmojiReaction = '❤️' | '👍' | '😂' | '😮' | '🙏' | '😢';
export type MessageReaction = PostcardReaction | EmojiReaction;
export type MessageReceipt = 'sending' | 'sent' | 'delivered' | 'read' | 'failed';
export type MessageReplyPreview = {
  id: number;
  sender_name: string;
  body: string;
  media_kind?: string | null;
};
export type CircleMessage = Schema['CircleMessage'] & {
  postcard?: TravelPostcardPayload | null;
  media?: ChatMedia | null;
  transcript?: string;
  transcript_status?: '' | 'pending' | 'completed' | 'no_speech' | 'failed';
  can_transcribe?: boolean;
  media_omitted?: boolean;
  postcard_omitted?: boolean;
  reactions?: Record<string, string>;
  reply_to?: MessageReplyPreview | null;
  receipt?: MessageReceipt | null;
};
export type SavedTrip = Schema['SavedTrip'];
export type Place = Schema['Place'];
export type JourneySummary = Schema['JourneySummary'] & { is_checkin?: boolean; note?: string };
export type JourneyHistory = Schema['JourneyHistory'];
export type Journey = Schema['JourneyDetail'] & { is_checkin?: boolean; note?: string };
export type InboxItem = Schema['Inbox'];
export type FollowUp = Schema['FollowUp'];
export type ItemKind = Schema['Event']['kind'];
export type EmergencyContact = Schema['EmergencyContact'];
export type SOSResponderStatus = 'seen' | 'calling' | 'on_my_way';
export type SOSResponderUpdate = {
  user_id: number;
  name: string;
  avatar?: string;
  status: SOSResponderStatus;
  updated_at: string;
};
export type SOSIncident = Schema['SOSIncident'] & {
  sender_avatar?: string;
  responses?: SOSResponderUpdate[];
};
export type WorkIncident = {
  nearby?: {name:string; thread:string; metres:number; captured_at:string}[];
  incident: SOSIncident; name: string; shift: string; thread: string; journey: string | null;
  updates: {kind: 'ack'|'note'; body: string; created_at: string}[];
};
export type SOSLocation = Schema['SOSLocation'];
export type SOSAlert = Schema['SOSAlert'] & { sender_avatar?: string };

export type TravelTripStopRecord = {
  id: string;
  title: string;
  address?: string;
  latitude?: number | null;
  longitude?: number | null;
  eta_minutes?: number;
  arrived_at?: string | null;
};

export type TravelTripContactRecord = {
  id: string;
  name: string;
  phone?: string;
  halo_user_id?: number | null;
};

export type TravelTripScope = 'city' | 'abroad';
export type TravelTripTransportMode = 'road' | 'train' | 'bus' | 'flight';
export type TravelTripPhase = 'transit' | 'arrived';

export type TravelSafePlaceRecord = {
  id: string;
  label: string;
  kind: 'stay' | 'relative' | 'work' | 'other';
  address?: string;
  local_note?: string;
  phone?: string;
  latitude?: number | null;
  longitude?: number | null;
};

export type TravelPocketCheckItemRecord = {
  id: string;
  label: string;
  group: 'departure' | 'stepping_out';
  checked: boolean;
};

export type TravelTripRecord = {
  id: string;
  title: string;
  scope: TravelTripScope;
  transport_mode: TravelTripTransportMode;
  phase: TravelTripPhase;
  country_code: string;
  home_timezone: string;
  destination_timezone: string;
  origin_label: string;
  origin_place: Place | null;
  destination_label: string;
  destination_place: Place | null;
  leaving_at: string;
  returning_at: string;
  arrived_at: string | null;
  stay_name: string;
  stay_place: Place | null;
  safe_places: TravelSafePlaceRecord[];
  pocket_checklist: TravelPocketCheckItemRecord[];
  stops: TravelTripStopRecord[];
  active_stop_index: number;
  audience_circle_ids: string[];
  audience_contacts: TravelTripContactRecord[];
  offline_saved: boolean;
  status: 'active' | 'completed' | 'expired';
  created_at: string;
  updated_at: string;
};

export type TravelTripInput = {
  title?: string;
  scope?: TravelTripScope;
  transport_mode?: TravelTripTransportMode;
  phase?: TravelTripPhase;
  country_code?: string;
  home_timezone?: string;
  destination_timezone?: string;
  origin_label: string;
  origin_place?: Place | null;
  destination_label: string;
  destination_place?: Place | null;
  leaving_at: string;
  returning_at: string;
  arrived_at?: string | null;
  stay_name?: string;
  stay_place?: Place | null;
  safe_places?: TravelSafePlaceRecord[];
  pocket_checklist?: TravelPocketCheckItemRecord[];
  stops?: TravelTripStopRecord[];
  active_stop_index?: number;
  audience_circle_ids?: string[];
  audience_contacts?: TravelTripContactRecord[];
  offline_saved?: boolean;
};

export type NearbyTravelPlace = {
  id: string;
  name: string;
  category: 'fuel' | 'food' | 'rest' | 'medical' | 'police' | 'hospital' | 'public_place';
  address: string;
  phone: string;
  latitude: number;
  longitude: number;
  distance_km: number;
  distance_label: string;
  detour_label: string;
  subtitle: string;
};

export type TripUpdateKind =
  | 'departed'
  | 'arrived_stop'
  | 'arrived_city'
  | 'eta_update'
  | 'im_ok'
  | 'postcard'
  | 'completed';

export const apiBase = (
  process.env.EXPO_PUBLIC_HALO_API_URL ??
  (Platform.OS === 'android' ? 'http://10.0.2.2:8000/api/v1' : 'http://127.0.0.1:8000/api/v1')
).replace(/\/+$/, '');

const localAccounts = [
  { name: 'Maya', token: process.env.EXPO_PUBLIC_HALO_MAYA_TOKEN },
  { name: 'Riya', token: process.env.EXPO_PUBLIC_HALO_RIYA_TOKEN },
  { name: 'Dev', token: process.env.EXPO_PUBLIC_HALO_DEV_TOKEN },
  { name: 'WorkMaya', token: process.env.EXPO_PUBLIC_HALO_WORK_MAYA_TOKEN },
  { name: 'Prathmesh', token: process.env.EXPO_PUBLIC_HALO_PRATHMESH_TOKEN },
];

export const betaAuthEnabled = process.env.EXPO_PUBLIC_HALO_BETA_AUTH === '1';
export const useSampleData = __DEV__ && !betaAuthEnabled;

export const demoAccounts = __DEV__
  ? localAccounts.filter((account): account is { name: string; token: string } => Boolean(account.token))
  : [];

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

function parseMessage(data: unknown): string | undefined {
  if (typeof data === 'string') return data;
  if (Array.isArray(data)) return data.map(parseMessage).filter(Boolean).join(' ');
  if (data && typeof data === 'object') return Object.values(data).map(parseMessage).filter(Boolean).join(' ');
}

function newKey() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}


export type BetaEmailAuthResponse = { token: string; is_new: boolean; email: string };

async function postBetaAuth(path: '/auth/login/' | '/auth/register/', body: Record<string, string>): Promise<BetaEmailAuthResponse> {
  const response = await fetch(`${apiBase}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(parseMessage(data) ?? 'Could not sign in right now.', response.status);
  return data as BetaEmailAuthResponse;
}

export function betaEmailLogin(email: string, password: string) {
  return postBetaAuth('/auth/login/', { email: email.trim().toLowerCase(), password });
}

export function betaEmailRegister(email: string, password: string, first_name = '') {
  return postBetaAuth('/auth/register/', { email: email.trim().toLowerCase(), password, first_name: first_name.trim() });
}

export async function demoPhoneSignIn(phone_number: string, code: string): Promise<Schema['DemoPhoneSignInOutput']> {
  const response = await fetch(`${apiBase}/demo/phone-signin/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone_number, code }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(parseMessage(data) || 'Halo couldn’t sign in with this number.', response.status);
  }
  return data;
}

function flowForPath(path: string): HaloSentryFlow | null {
  if (path.startsWith('/sos-incidents/')) return 'sos';
  if (path.startsWith('/journeys/')) return 'journey';
  if (path.startsWith('/auth/') || path.startsWith('/me/')) return 'auth';
  return null;
}

export function createApi(token: string | (() => Promise<string>), scheme: 'Token' | 'Bearer' = 'Token') {
  const pending = new Map<string, string>();

  async function request<T>(path: string, method = 'GET', body?: object, idempotent = false): Promise<T> {
    const credential = typeof token === 'string' ? token : await token();
    const json = body === undefined ? undefined : JSON.stringify(body);
    const action = `${path}:${json ?? ''}`;
    const key = idempotent ? pending.get(action) ?? newKey() : undefined;
    if (key) pending.set(action, key);
    const cleanPath = path.split('?')[0];
    const flow = flowForPath(cleanPath);

    let response: Response;
    try {
      response = await fetch(`${apiBase}${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          Authorization: `${scheme} ${credential}`,
          ...(json ? { 'Content-Type': 'application/json' } : {}),
          ...(key ? { 'Idempotency-Key': key } : {}),
        },
        body: json,
        signal: typeof globalThis.AbortSignal?.timeout === 'function' ? AbortSignal.timeout(12_000) : undefined,
      });
    } catch (err) {
      if (flow === 'sos' || flow === 'journey') {
        reportHaloError(flow, err, {
          critical: flow === 'sos',
          message: `Network or timeout error on ${method} ${cleanPath}`,
          extra: { method, path: cleanPath, kind: 'network_or_timeout' },
        });
      }
      throw new ApiError('Can’t reach Halo. Check your API connection and try again.');
    }

    if (response.status < 500) pending.delete(action);
    if (response.status === 204) return undefined as T;
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status >= 500) {
        reportHaloError(flow ?? 'journey', new ApiError(`HTTP ${response.status} on ${method} ${cleanPath}`, response.status), {
          critical: flow === 'sos',
          extra: { method, path: cleanPath, status: response.status },
        });
      }
      throw new ApiError(parseMessage(data) || 'Halo couldn’t complete this request. Try again.', response.status);
    }
    return data;
  }

  return {
    me: () => request<Me>('/me/'),
    logout: () => request<void>('/auth/logout/', 'POST'),
    resetDemoPhone: () => request<void>('/demo/phone-reset/', 'POST'),
    updateMe: (body: Schema['PatchedMe'] & { avatar?: string }) => request<Me>('/me/', 'PATCH', body),
    registerDevice: (id: string, pushToken: string, notificationSoundVersion: number) =>
      request<Schema['Device']>(`/devices/${id}/`, 'PUT', {
        push_token: pushToken, notification_sound_version: notificationSoundVersion,
      }),
    unregisterDevice: (id: string) => request<void>(`/devices/${id}/`, 'DELETE'),
    circles: () => request<Circle[]>('/circles/'),
    createCircle: (name: string) => request<Circle>('/circles/', 'POST', { name }),
    renameCircle: (circle: string, name: string) => request<Circle>(`/circles/${circle}/`, 'PATCH', { name }),
    deleteCircle: (circle: string) => request<void>(`/circles/${circle}/`, 'DELETE'),
    removeMember: (circle: string, userId: number) => request<void>(`/circles/${circle}/members/${userId}/`, 'DELETE'),
    leaveCircle: (circle: string) => request<void>(`/circles/${circle}/membership/`, 'DELETE'),
    circleInvites: (circle: string) => request<PendingCircleInvite[]>(`/circles/${circle}/invites/`),
    invite: (circle: string, email?: string) => request<InviteOutput>(`/circles/${circle}/invites/`, 'POST', email ? { email } : {}),
    revokeInvite: (circle: string, inviteId: number) => request<void>(`/circles/${circle}/invites/${inviteId}/`, 'DELETE'),
    pendingInvites: () => request<InvitePreview[]>('/invites/pending/'),
    previewInvite: (token: string) => request<InvitePreview>('/invites/preview/', 'POST', { token }),
    acceptInvite: (input: string | { token?: string; invite_id?: number }) =>
      request<Circle>('/invites/accept/', 'POST', typeof input === 'string' ? { token: input } : input),
    declineInvite: (inviteId: number) => request<void>(`/invites/${inviteId}/decline/`, 'POST'),
    messagePreviews: () => request<CircleMessage[]>('/messages/'),
    messageThread: (thread: string, skipBlobIds?: number[]) => {
      const skip = skipBlobIds && skipBlobIds.length
        ? `&skip_blob_ids=${skipBlobIds.join(',')}`
        : '';
      return request<CircleMessage[]>(`/messages/thread/?thread=${encodeURIComponent(thread)}${skip}`);
    },
    sendMessage: (thread: string, body: string, is_ping = false, media?: ChatMedia, reply_to_id?: number | null) =>
      request<CircleMessage>(
        '/messages/thread/',
        'POST',
        { thread, body, is_ping, media, ...(reply_to_id ? { reply_to_id } : {}) },
        true,
      ),
    reactToMessage: (messageId: number, reaction: MessageReaction | '') =>
      request<CircleMessage>(`/messages/${messageId}/react/`, 'POST', { reaction }),
    transcribeMessage: (messageId: number) =>
      request<CircleMessage>(`/messages/${messageId}/transcribe/`, 'POST'),
    sharePhone: (circle: string, enabled: boolean) =>
      request<Schema['Member']>(`/circles/${circle}/membership/`, 'PATCH', { share_phone: enabled }),
    savedTrips: () => request<SavedTrip[]>('/saved-trips/'),
    createTrip: (body: Omit<SavedTrip, 'id'>) => request<SavedTrip>('/saved-trips/', 'POST', body),
    updateTrip: (id: string, body: Schema['PatchedSavedTrip']) => request<SavedTrip>(`/saved-trips/${id}/`, 'PATCH', body),
    deleteTrip: (id: string) => request<void>(`/saved-trips/${id}/`, 'DELETE'),
    travelTrips: () => request<TravelTripRecord[]>('/trips/'),
    createTravelTrip: (body: TravelTripInput) => request<TravelTripRecord>('/trips/', 'POST', body),
    updateTravelTrip: (id: string, body: Partial<TravelTripInput>) =>
      request<TravelTripRecord>(`/trips/${id}/`, 'PATCH', body),
    deleteTravelTrip: (id: string) => request<void>(`/trips/${id}/`, 'DELETE'),
    postTravelTripUpdate: (
      id: string,
      body: {
        kind: TripUpdateKind;
        stop_index?: number;
        message?: string;
        postcard?: TravelPostcardPayload | null;
      },
    ) =>
      request<{ trip: TravelTripRecord; posted_threads: string[]; delivered_count: number }>(
        `/trips/${id}/update/`,
        'POST',
        body,
      ),
    searchPlaces: (query: string, near?: { latitude: number; longitude: number } | null) =>
      request<Place[]>('/places/search/', 'POST', near ? { query, latitude: near.latitude, longitude: near.longitude } : { query }),
    resolveSharedLink: (url: string) =>
      request<{ resolved_url: string; title: string | null; latitude: number | null; longitude: number | null }>(
        '/places/resolve-link/',
        'POST',
        { url },
      ),
    nearbyTravelPlaces: (body: {
      latitude: number;
      longitude: number;
      category?: 'all' | 'fuel' | 'food' | 'rest' | 'medical' | 'police' | 'hospital' | 'public_place' | 'help';
      radius_meters?: number;
    }) => request<NearbyTravelPlace[]>('/places/nearby/', 'POST', body),
    journeys: () => request<JourneySummary[]>('/journeys/?overview=true'),
    journeyHistory: (all = false) => request<JourneyHistory>(`/journeys/history/${all ? '?all=true' : ''}`),
    shareLive: (id: string, ids: number[]) => request<{ session: string }>(`/journeys/${id}/location/`, 'POST', { recipient_ids: ids }),
    shareLinkLive: (id: string) => request<{ session: string }>(`/journeys/${id}/location/`, 'POST', { recipient_ids: [], link_only: true }),
    createShareLink: (id: string, includeLocation = false) =>
      request<{ token: string; share_url: string; expires_at: string; include_location: boolean }>(
        `/journeys/${id}/share-link/`,
        'POST',
        { include_location: includeLocation },
      ),
    revokeShareLink: (id: string) => request<{ revoked: number }>(`/journeys/${id}/share-link/`, 'DELETE'),
    publishLive: (id: string, session: string, point: Schema['LivePoint']) => request<void>(`/journeys/${id}/location/`, 'PUT', { session, ...point }),
    stopLive: (id: string) => request<void>(`/journeys/${id}/location/`, 'DELETE'),
    workInbox: (shift: string, thread: string) =>
      request<WorkFeed[]>('/work/inbox/?open=' + encodeURIComponent(shift) + '&thread=' + encodeURIComponent(thread)),
    sendWorkMessage: (id: string, thread: string, body: string) =>
      request<void>('/work/shifts/' + id + '/messages/', 'POST', { thread, body }, true),
    reports: () => request<ShiftReport[]>('/work/reports/'),
    report: (id: string) => request<ShiftReport>('/work/reports/' + encodeURIComponent(id) + '/'),
    journey: (id: string) => request<Journey>(`/journeys/${id}/`),
    saveRecentJourney: (id: string) => request<SavedTrip>(`/journeys/${id}/save/`, 'POST'),
    start: (body: Schema['StartInput'] & { work_shift_id?: string; recipient_ids?: number[]; extra_recipient_ids?: number[] }) => request<Schema['JourneyState']>('/journeys/', 'POST', body, true),
    startCheckin: (body: { circle_id: string; expected_arrival_at: string; is_checkin: true; note: string; recipient_ids?: number[]; extra_recipient_ids?: number[] }) =>
      request<Schema['JourneyState']>('/journeys/', 'POST', body, true),
    eta: (id: string, expected_arrival_at: string) =>
      request<Schema['JourneyState']>(`/journeys/${id}/eta/`, 'POST', { expected_arrival_at }, true),
    arrive: (id: string) => request<Schema['JourneyState']>(`/journeys/${id}/arrive/`, 'POST', undefined, true),
    cancel: (id: string) => request<Schema['JourneyState']>(`/journeys/${id}/cancel/`, 'POST', undefined, true),
    contactAttempt: (id: string) => request<Schema['ContactAttempt']>(`/journeys/${id}/contact-attempts/`, 'POST', undefined, true),
    ask: (id: string, assignee_id: number) =>
      request<FollowUp>(`/journeys/${id}/follow-ups/`, 'POST', { assignee_id }, true),
    acceptFollowUp: (id: string) => request<FollowUp>(`/follow-ups/${id}/accept/`, 'POST', undefined, true),
    inbox: () => request<InboxItem[]>('/inbox/'),
    sosAlerts: () => request<SOSAlert[]>('/sos-alerts/'),
    workIncident: (id: string, nearby=false) => request<WorkIncident>(`/work/incidents/${id}/${nearby?"?nearby=1":""}`),
    respondToIncident: (id: string, kind: 'ack'|'note', body?: string) =>
      request<object>(`/work/incidents/${id}/`, 'POST', {kind, body}, true),
    sosIncident: (id: string) => request<SOSIncident>(`/sos-incidents/${id}/`),
    sosIncidents: () => request<SOSIncident[]>('/sos-incidents/'),
    startSOS: (journeyId?: string, shift?: string) => request<SOSIncident>('/sos-incidents/', 'POST',
      { notify_contacts: true, ...(shift ? {work_shift_id:shift} : {}), ...(journeyId ? { journey_id: journeyId } : {}) }, true),
    resolveSOS: (id: string) => request<SOSIncident>(`/sos-incidents/${id}/resolve/`, 'POST', {}, true),
    attachSOSLocation: (id: string, body: SOSLocation) =>
      request<SOSIncident>(`/sos-incidents/${id}/location/`, 'PUT', body),
    respondToSOS: (id: string, status: SOSResponderStatus) =>
      request<SOSIncident>(`/sos-incidents/${id}/respond/`, 'POST', { status }),
    emergencyContacts: () => request<EmergencyContact[]>('/emergency-contacts/'),
    saveEmergencyContact: (id: string | undefined, body: Omit<EmergencyContact, 'id'>) =>
      id ? request<EmergencyContact>(`/emergency-contacts/${id}/`, 'PATCH', body)
        : request<EmergencyContact>('/emergency-contacts/', 'POST', body),
    deleteEmergencyContact: (id: string) => request<void>(`/emergency-contacts/${id}/`, 'DELETE'),
    connectMe: () => request<ConnectProfile>('/connect/me/'),
    updateConnectSettings: (paused: boolean) => request<ConnectProfile>('/connect/me/', 'PATCH', { paused }),
    resetConnectCode: () => request<ConnectProfile>('/connect/me/reset/', 'POST', {}),
    previewConnect: (code: string) => request<ConnectPreview>('/connect/preview/', 'POST', { code }),
    sendConnectRequest: (code: string) =>
      request<{ status: 'connected'; circle: Circle } | { status: 'pending'; request_id: string; target_name: string }>(
        '/connect/request/',
        'POST',
        { code },
      ),
    connectRequests: () => request<ConnectRequestItem[]>('/connect/requests/'),
    acceptConnectionRequest: (requestId: string) => request<Circle>(`/connect/requests/${requestId}/accept/`, 'POST', {}),
    declineConnectionRequest: (requestId: string) => request<void>(`/connect/requests/${requestId}/decline/`, 'POST', {}),
  };
}

export type HaloApi = ReturnType<typeof createApi>;
