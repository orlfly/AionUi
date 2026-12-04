/**
 * Kaneo identity client for the renderer.
 *
 * AionCore is the only Kaneo HTTP client. The renderer authenticates against
 * AionCore with a short-lived-in-practice session token kept in memory plus
 * localStorage (desktop has no cookie jar for the backend origin). The token is
 * never a Kaneo credential: it only opens AionCore routes, which proxy Kaneo.
 */

import { getBaseUrl, setAuthToken } from '@/common/adapter/httpBridge';

export type KaneoIdentity = {
  userId: string;
  username: string;
  email: string;
  baseUrl: string;
  kaneoUserId: string;
  systemRole?: 'admin' | 'user';
  /** Compatibility with backends that serialized snake_case. */
  system_role?: 'admin' | 'user';
};

export type KaneoSessionState = {
  authenticated: boolean;
  identity?: KaneoIdentity;
};

export type KaneoInstanceStatus = {
  reachable: boolean;
  hasUsers: boolean;
  baseUrl: string;
};

const DEFAULT_BASE_URL = 'http://127.0.0.1:1337';

function authHeaders(): Record<string, string> {
  const token = typeof localStorage === 'undefined' ? null : localStorage.getItem('aionui-kaneo-token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json()) as {
    data?: T;
    error?: string | { message?: string };
    message?: string;
    code?: string;
  };
  if (!response.ok) {
    const error = typeof body.error === 'string' ? body.error : body.error?.message;
    throw new Error(error || body.message || body.code || `HTTP ${response.status}`);
  }
  return (body.data ?? body) as T;
}

export async function fetchKaneoInstance(baseUrl: string): Promise<KaneoInstanceStatus> {
  const url = `${getBaseUrl()}/api/auth/kaneo/instance?baseUrl=${encodeURIComponent(baseUrl || DEFAULT_BASE_URL)}`;
  const response = await fetch(url);
  return readJson<KaneoInstanceStatus>(response);
}

export async function fetchKaneoSession(): Promise<KaneoSessionState> {
  const response = await fetch(`${getBaseUrl()}/api/auth/kaneo/session`, {
    headers: authHeaders(),
  });
  if (response.status === 401) {
    return { authenticated: false };
  }
  return readJson<KaneoSessionState>(response);
}

export type LoginInput = {
  baseUrl: string;
  identifier: string;
  password: string;
};

export async function loginKaneo(input: LoginInput): Promise<KaneoSessionState> {
  const response = await fetch(`${getBaseUrl()}/api/auth/kaneo/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ token: string; identity: KaneoIdentity }>(response);
  setAuthToken(data.token);
  return { authenticated: true, identity: data.identity };
}

export type RegisterInput = {
  baseUrl: string;
  username: string;
  email: string;
  password: string;
};

export async function registerKaneo(input: RegisterInput): Promise<KaneoSessionState> {
  const response = await fetch(`${getBaseUrl()}/api/auth/kaneo/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ token: string; identity: KaneoIdentity }>(response);
  setAuthToken(data.token);
  return { authenticated: true, identity: data.identity };
}

export async function logoutKaneo(): Promise<void> {
  try {
    await fetch(`${getBaseUrl()}/api/auth/kaneo/logout`, {
      method: 'POST',
      headers: authHeaders(),
    });
  } finally {
    setAuthToken(null);
  }
}

export { DEFAULT_BASE_URL };
