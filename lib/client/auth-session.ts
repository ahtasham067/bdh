// Browser sessions of customers and admins, kept in localStorage under `userAuth` / `adminAuth` as
// the pages always did (the login response's user or admin fields plus `token`), with the refresh
// token logins also return: access tokens expire after an hour, so the token is refreshed shortly
// before that. A session stored without refresh data is used as it is until the server rejects it.

export type SessionKind = 'customer' | 'admin';

export interface StoredSession {
  token?: string;
  refreshToken?: string;
  /** Epoch seconds, on this device's clock, when the token expires. */
  expiresAt?: number;
  [field: string]: unknown;
}

const STORAGE_KEYS: Record<SessionKind, string> = { customer: 'userAuth', admin: 'adminAuth' };
const REFRESH_MARGIN_SECONDS = 60;

/** Fired on window whenever this tab saves or clears a session (the `storage` event only reaches other tabs). */
export const SESSION_CHANGED_EVENT = 'authSessionChanged';

function announce(): void {
  window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
}

export function readSession(kind: SessionKind): StoredSession | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS[kind]);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed !== null && typeof parsed === 'object' ? (parsed as StoredSession) : null;
  } catch {
    return null;
  }
}

/** The token's lifetime from its own claims, so a device clock that is off does not matter. */
function tokenLifetime(token: string | undefined): number | undefined {
  try {
    const payload = JSON.parse(atob((token ?? '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' && typeof payload.iat === 'number' ? payload.exp - payload.iat : undefined;
  } catch {
    return undefined;
  }
}

/** Stores a login (or refresh) response: the fields the pages read, plus the refresh data when present. */
export function saveSession(kind: SessionKind, session: StoredSession): void {
  const stored: StoredSession = { ...session };
  if (stored.refreshToken) {
    const lifetime = tokenLifetime(stored.token);
    if (lifetime !== undefined) stored.expiresAt = Math.floor(Date.now() / 1000) + lifetime;
  }
  window.localStorage.setItem(STORAGE_KEYS[kind], JSON.stringify(stored));
  announce();
}

/** Calls `onChange` whenever a session is saved or cleared, in this tab or another; returns the unsubscribe. */
export function subscribeSession(onChange: () => void): () => void {
  window.addEventListener(SESSION_CHANGED_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(SESSION_CHANGED_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/**
 * The account a customer session belongs to, as they log in with it: the email, else the phone ('' with
 * no session). Password forms without a login field carry it hidden, so the browser knows whose
 * password it is (`autoComplete="username"`).
 */
export function sessionAccount(session: StoredSession | null): string {
  for (const field of ['email', 'phone'] as const) {
    const value = session?.[field];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

export function clearSession(kind: SessionKind): void {
  window.localStorage.removeItem(STORAGE_KEYS[kind]);
  announce();
}

/**
 * Logs out: the server ends the session, so its refresh token stops working (POST /api/auth/logout),
 * and this browser forgets it at once. The request still goes out as the page navigates away.
 */
export function logOut(kind: SessionKind): void {
  const token = readSession(kind)?.token;
  if (token) {
    fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, keepalive: true }).catch(() => {});
  }
  clearSession(kind);
}

const refreshing: Partial<Record<SessionKind, Promise<string | null>>> = {};

/** The session's access token, refreshed first when it is about to expire; null when logged out. */
export async function getAccessToken(kind: SessionKind): Promise<string | null> {
  const session = readSession(kind);
  if (!session?.token) return null;
  if (!session.refreshToken || typeof session.expiresAt !== 'number') return session.token;
  if (session.expiresAt - Date.now() / 1000 > REFRESH_MARGIN_SECONDS) return session.token;
  // One refresh at a time: refresh tokens are single-use.
  refreshing[kind] ??= refresh(kind, session).finally(() => {
    delete refreshing[kind];
  });
  return refreshing[kind];
}

async function refresh(kind: SessionKind, session: StoredSession): Promise<string | null> {
  let response: Response;
  try {
    response = await fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: session.refreshToken }),
    });
  } catch {
    // Offline: keep the session and let the request itself fail.
    return session.token ?? null;
  }
  if (response.ok) {
    const data = (await response.json()) as { token: string; refreshToken: string; expiresAt?: number };
    const current = readSession(kind);
    if (!current) return null; // logged out meanwhile
    saveSession(kind, { ...current, token: data.token, refreshToken: data.refreshToken, expiresAt: data.expiresAt });
    return data.token;
  }
  // The session was ended (signed out, or the password changed on another device): log out here as well.
  if (response.status === 401) {
    clearSession(kind);
    return null;
  }
  return session.token ?? null;
}

const LOGIN_PATHS: Record<SessionKind, string> = { customer: '/login', admin: '/admin/login' };

/**
 * A `?redirect=` target to follow after logging in: a path on this site, or null. Anything else
 * ("https://…", "//host", or a backslash, which browsers read as "/") would send the user to another site.
 */
export function safeRedirectPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null;
  return value;
}

/**
 * `fetch` for requests made as the logged-in customer or admin. Adds the Bearer token unless the caller
 * set an Authorization header. A 401 to a request that carried a token means the session is no longer
 * valid (expired, or signed out elsewhere), so the session is cleared and the browser sent to the
 * login page. The response is still returned to the caller.
 * Not for endpoints that answer 401 for other reasons (logins, change-password's wrong current password).
 */
export async function authFetch(kind: SessionKind, input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has('Authorization')) {
    const token = await getAccessToken(kind);
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }
  const response = await fetch(input, { ...init, headers });
  if (response.status === 401 && headers.has('Authorization')) {
    clearSession(kind);
    const { pathname, search } = window.location;
    const login = LOGIN_PATHS[kind];
    if (pathname !== login) {
      window.location.assign(kind === 'customer' ? `${login}?redirect=${encodeURIComponent(pathname + search)}` : login);
    }
  }
  return response;
}
