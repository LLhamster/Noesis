import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { isTauriAppPlatform } from '@/services/environment';

const SESSION_KEY = 'readest-reading-assistant-session';
const REFRESH_LEAD_MS = 12 * 60 * 60 * 1000;

export const DEFAULT_READING_ASSISTANT_SERVER_URL = 'http://121.40.70.158:8090';
export const READING_ASSISTANT_SESSION_EVENT = 'reading-assistant-session-changed';

export type ReadingAssistantRole = 'ADMIN' | 'USER';

export interface ReadingAssistantSession {
  serverUrl: string;
  token: string;
  refreshToken?: string;
  refreshExpiresAt?: string;
  userId: number;
  username: string;
  role?: ReadingAssistantRole;
  expiresAt: string;
}

export const parseReadingAssistantRole = (value: unknown): ReadingAssistantRole =>
  typeof value === 'string' && value.trim().toUpperCase() === 'ADMIN' ? 'ADMIN' : 'USER';

export const getDefaultReadingAssistantServerUrl = (): string => {
  const envUrl = process.env['NEXT_PUBLIC_READING_ASSISTANT_URL']?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  return DEFAULT_READING_ASSISTANT_SERVER_URL;
};

interface ApiEnvelope {
  code: number;
  message: string;
  data: unknown;
}

export class ReadingAssistantError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ReadingAssistantError';
  }
}

const getFetch = (): typeof globalThis.fetch =>
  (isTauriAppPlatform()
    ? tauriFetch
    : globalThis.fetch.bind(globalThis)) as typeof globalThis.fetch;

export const normalizeReadingAssistantUrl = (value: string): string => {
  const normalized = value.trim().replace(/\/+$/, '');
  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    throw new ReadingAssistantError('Server URL must start with http:// or https://');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ReadingAssistantError('Server URL must start with http:// or https://');
  }
  return normalized;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const parseEnvelope = (value: unknown): ApiEnvelope => {
  if (
    !isRecord(value) ||
    typeof value['code'] !== 'number' ||
    typeof value['message'] !== 'string' ||
    !('data' in value)
  ) {
    throw new ReadingAssistantError('The server returned an invalid response');
  }
  return { code: value['code'], message: value['message'], data: value['data'] };
};

const readEnvelope = async (response: Response): Promise<ApiEnvelope> => {
  let envelope: ApiEnvelope;
  try {
    envelope = parseEnvelope(await response.json());
  } catch (error) {
    if (error instanceof ReadingAssistantError) throw error;
    throw new ReadingAssistantError('The server returned an invalid response', response.status);
  }
  if (!response.ok || envelope.code !== 0) {
    throw new ReadingAssistantError(envelope.message || 'Request failed', response.status);
  }
  return envelope;
};

const isSession = (value: unknown): value is ReadingAssistantSession =>
  isRecord(value) &&
  typeof value['serverUrl'] === 'string' &&
  typeof value['token'] === 'string' &&
  typeof value['userId'] === 'number' &&
  typeof value['username'] === 'string' &&
  typeof value['expiresAt'] === 'string';

const hasValidRefreshToken = (session: ReadingAssistantSession): boolean => {
  if (!session.refreshToken) return false;
  if (!session.refreshExpiresAt) return true;
  const parsed = Date.parse(session.refreshExpiresAt);
  return !Number.isNaN(parsed) && parsed > Date.now();
};

const notifySessionChanged = (session: ReadingAssistantSession | null): void => {
  if (typeof globalThis.window === 'undefined') return;
  try {
    globalThis.window.dispatchEvent(
      new CustomEvent<ReadingAssistantSession | null>(READING_ASSISTANT_SESSION_EVENT, {
        detail: session,
      }),
    );
  } catch {
    // Ignore event dispatch failures in non-DOM test runtimes.
  }
};

export const clearReadingAssistantSession = (): void => {
  try {
    globalThis.localStorage?.removeItem(SESSION_KEY);
    globalThis.localStorage?.removeItem('token');
    globalThis.localStorage?.removeItem('refresh_token');
    globalThis.localStorage?.removeItem('user');
  } catch {
    // Storage can be unavailable in privacy-restricted web views.
  }
  notifySessionChanged(null);
};

const saveSession = (session: ReadingAssistantSession): void => {
  try {
    globalThis.localStorage?.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    throw new ReadingAssistantError('Could not save the session on this device');
  }
  notifySessionChanged(session);
};

const readStoredSessionRaw = (): ReadingAssistantSession | null => {
  try {
    const raw = globalThis.localStorage?.getItem(SESSION_KEY);
    if (!raw) return null;
    const session: unknown = JSON.parse(raw);
    if (!isSession(session)) {
      clearReadingAssistantSession();
      return null;
    }
    return session;
  } catch {
    clearReadingAssistantSession();
    return null;
  }
};

export const getReadingAssistantSession = (): ReadingAssistantSession | null => {
  const session = readStoredSessionRaw();
  if (!session) return null;
  const accessValid = Date.parse(session.expiresAt) > Date.now();
  if (!accessValid && !hasValidRefreshToken(session)) {
    clearReadingAssistantSession();
    return null;
  }
  return session;
};

const parseSessionFromAuthData = (
  serverUrl: string,
  data: unknown,
  fallbackRefreshToken?: string,
  fallbackRefreshExpiresAt?: string,
): ReadingAssistantSession => {
  if (
    !isRecord(data) ||
    typeof data['token'] !== 'string' ||
    typeof data['id'] !== 'number' ||
    typeof data['username'] !== 'string' ||
    typeof data['expiresAt'] !== 'string' ||
    Number.isNaN(Date.parse(data['expiresAt']))
  ) {
    throw new ReadingAssistantError('The server returned an invalid login session');
  }
  const refreshToken =
    typeof data['refreshToken'] === 'string' && data['refreshToken'].trim()
      ? data['refreshToken'].trim()
      : fallbackRefreshToken;
  const refreshExpiresAt =
    typeof data['refreshExpiresAt'] === 'string' && !Number.isNaN(Date.parse(data['refreshExpiresAt']))
      ? data['refreshExpiresAt']
      : fallbackRefreshExpiresAt;
  return {
    serverUrl,
    token: data['token'],
    ...(refreshToken ? { refreshToken } : {}),
    ...(refreshExpiresAt ? { refreshExpiresAt } : {}),
    userId: data['id'],
    username: data['username'],
    role: parseReadingAssistantRole(data['role']),
    expiresAt: data['expiresAt'],
  };
};

export const loginReadingAssistant = async (
  serverUrl: string,
  username: string,
  password: string,
): Promise<ReadingAssistantSession> => {
  const normalizedUrl = normalizeReadingAssistantUrl(serverUrl);
  const response = await getFetch()(`${normalizedUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const { data } = await readEnvelope(response);
  const session = parseSessionFromAuthData(normalizedUrl, data);
  saveSession(session);
  return session;
};

export const registerReadingAssistant = async (
  serverUrl: string,
  username: string,
  password: string,
): Promise<ReadingAssistantSession> => {
  const normalizedUrl = normalizeReadingAssistantUrl(serverUrl);
  const response = await getFetch()(`${normalizedUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const { data } = await readEnvelope(response);
  if (!isRecord(data) || typeof data['id'] !== 'number' || typeof data['username'] !== 'string') {
    throw new ReadingAssistantError('The server returned an invalid registration response');
  }
  return loginReadingAssistant(normalizedUrl, username, password);
};

let refreshInFlight: Promise<ReadingAssistantSession | null> | null = null;

export const refreshReadingAssistantSession = async (): Promise<ReadingAssistantSession | null> => {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const current = readStoredSessionRaw();
    if (!current || !hasValidRefreshToken(current)) {
      clearReadingAssistantSession();
      return null;
    }
    const response = await getFetch()(`${current.serverUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ refreshToken: current.refreshToken }),
    });
    if (response.status === 401) {
      clearReadingAssistantSession();
      return null;
    }
    const { data } = await readEnvelope(response);
    const refreshed = parseSessionFromAuthData(
      current.serverUrl,
      data,
      current.refreshToken,
      current.refreshExpiresAt,
    );
    saveSession(refreshed);
    return refreshed;
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
};

export const ensureFreshReadingAssistantSession =
  async (): Promise<ReadingAssistantSession | null> => {
    const session = getReadingAssistantSession();
    if (!session) return null;
    const remainingMs = Date.parse(session.expiresAt) - Date.now();
    if (remainingMs > REFRESH_LEAD_MS) {
      return session;
    }
    if (!hasValidRefreshToken(session)) {
      return remainingMs > 0 ? session : null;
    }
    try {
      return await refreshReadingAssistantSession();
    } catch (error) {
      // Keep current session if access token is still valid and server is temporarily unreachable.
      if (remainingMs > 0) return session;
      throw error;
    }
  };

const mergeAuthHeaders = (
  headersInit: HeadersInit | undefined,
  token: string,
): Record<string, string> => {
  const merged: Record<string, string> = {};
  if (headersInit instanceof Headers) {
    headersInit.forEach((value, key) => {
      merged[key] = value;
    });
  } else if (Array.isArray(headersInit)) {
    for (const [key, value] of headersInit) {
      merged[key] = value;
    }
  } else if (headersInit) {
    Object.assign(merged, headersInit);
  }
  merged['Authorization'] = `Bearer ${token}`;
  return merged;
};

export const fetchWithReadingAssistantAuth = async (
  path: string,
  init: RequestInit = {},
): Promise<Response> => {
  const session = await ensureFreshReadingAssistantSession();
  if (!session) {
    throw new ReadingAssistantError('Please sign in again', 401);
  }
  const doFetch = (activeSession: ReadingAssistantSession) =>
    getFetch()(`${activeSession.serverUrl}${path}`, {
      ...init,
      headers: mergeAuthHeaders(init.headers, activeSession.token),
    });

  let response = await doFetch(session);
  if (response.status !== 401) {
    return response;
  }

  if (hasValidRefreshToken(session)) {
    const refreshed = await refreshReadingAssistantSession();
    if (refreshed) {
      response = await doFetch(refreshed);
      if (response.status !== 401) {
        return response;
      }
    }
  }

  clearReadingAssistantSession();
  throw new ReadingAssistantError('Please sign in again', 401);
};

export const logoutReadingAssistant = async (): Promise<void> => {
  const current = readStoredSessionRaw();
  clearReadingAssistantSession();
  if (!current?.refreshToken) return;
  try {
    await getFetch()(`${current.serverUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ refreshToken: current.refreshToken }),
    });
  } catch {
    // Local session is already cleared; ignore network failures on logout.
  }
};

export const validateReadingAssistantSession =
  async (): Promise<ReadingAssistantSession | null> => {
    const session = getReadingAssistantSession();
    if (!session) return null;
    try {
      const response = await fetchWithReadingAssistantAuth('/api/auth/session', {
        headers: { Accept: 'application/json' },
      });
      const { data } = await readEnvelope(response);
      if (!isRecord(data) || typeof data['id'] !== 'number' || typeof data['username'] !== 'string') {
        throw new ReadingAssistantError('The server returned an invalid session');
      }
      const latest = getReadingAssistantSession() ?? session;
      const refreshed: ReadingAssistantSession = {
        ...latest,
        userId: data['id'],
        username: data['username'],
        role: parseReadingAssistantRole(data['role'] ?? latest.role),
      };
      saveSession(refreshed);
      return refreshed;
    } catch (error) {
      if (error instanceof ReadingAssistantError && error.status === 401) {
        return null;
      }
      throw error;
    }
  };
