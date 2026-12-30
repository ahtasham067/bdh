import {
  authFetch,
  clearSession,
  getAccessToken,
  logOut,
  readSession,
  safeRedirectPath,
  saveSession,
  sessionAccount,
  SESSION_CHANGED_EVENT,
  subscribeSession,
} from '../auth-session';

class MemoryStorage {
  private items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

/** An unsigned JWT with the given claims (the helper only reads exp and iat). */
function jwt(claims: Record<string, number>): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'ES256' })}.${encode(claims)}.signature`;
}

const events: string[] = [];
let fetchMock: jest.Mock;
const now = () => Math.floor(Date.now() / 1000);

beforeEach(() => {
  events.length = 0;
  const target = new EventTarget();
  target.addEventListener(SESSION_CHANGED_EVENT, () => events.push(SESSION_CHANGED_EVENT));
  (globalThis as any).window = Object.assign(target, { localStorage: new MemoryStorage() });
  fetchMock = jest.fn();
  (globalThis as any).fetch = fetchMock;
});

describe('sessions without refresh data', () => {
  test('are stored exactly as the pages stored them and used as they are', async () => {
    saveSession('customer', { id: 1, email: 'ali@example.com', token: 'stored-jwt' });
    expect(JSON.parse((window as any).localStorage.getItem('userAuth'))).toEqual({ id: 1, email: 'ali@example.com', token: 'stored-jwt' });
    expect(await getAccessToken('customer')).toBe('stored-jwt');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(events).toEqual([SESSION_CHANGED_EVENT]);
  });

  test('logged out, or unreadable storage, means no token', async () => {
    expect(await getAccessToken('admin')).toBeNull();
    (window as any).localStorage.setItem('adminAuth', '{not json');
    expect(readSession('admin')).toBeNull();
    expect(await getAccessToken('admin')).toBeNull();
  });
});

describe('Supabase sessions', () => {
  const token = jwt({ iat: 1000, exp: 4600 });

  test("expiry is measured on this device's clock from the token lifetime", () => {
    saveSession('admin', { id: 2, username: 'superadmin', role: 'admin', token, refreshToken: 'r1', expiresAt: 4600 });
    const stored = readSession('admin');
    expect(stored?.expiresAt).toBeGreaterThanOrEqual(now() + 3599);
    expect(stored?.expiresAt).toBeLessThanOrEqual(now() + 3601);
    expect(stored).toMatchObject({ id: 2, username: 'superadmin', role: 'admin', refreshToken: 'r1' });
  });

  test('a token far from expiry is used without refreshing', async () => {
    saveSession('admin', { token, refreshToken: 'r1' });
    expect(await getAccessToken('admin')).toBe(token);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('a token about to expire is refreshed once, even for concurrent callers', async () => {
    const fresh = jwt({ iat: 5000, exp: 8600 });
    (window as any).localStorage.setItem('userAuth', JSON.stringify({ id: 1, token, refreshToken: 'r1', expiresAt: now() + 30 }));
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ token: fresh, refreshToken: 'r2', expiresAt: 8600 }), { status: 200 }));

    const [first, second] = await Promise.all([getAccessToken('customer'), getAccessToken('customer')]);
    expect(first).toBe(fresh);
    expect(second).toBe(fresh);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/refresh', expect.objectContaining({ body: JSON.stringify({ refreshToken: 'r1' }) }));
    expect(readSession('customer')).toMatchObject({ id: 1, token: fresh, refreshToken: 'r2' });
  });

  test('a refresh answered 401 ends the session', async () => {
    (window as any).localStorage.setItem('adminAuth', JSON.stringify({ token, refreshToken: 'r1', expiresAt: now() - 10 }));
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }));
    expect(await getAccessToken('admin')).toBeNull();
    expect(readSession('admin')).toBeNull();
    expect(events).toEqual([SESSION_CHANGED_EVENT]);
  });

  test('server errors and network failures keep the session', async () => {
    (window as any).localStorage.setItem('adminAuth', JSON.stringify({ token, refreshToken: 'r1', expiresAt: now() - 10 }));
    fetchMock.mockResolvedValueOnce(new Response('', { status: 503 })).mockRejectedValueOnce(new TypeError('offline'));
    expect(await getAccessToken('admin')).toBe(token);
    expect(await getAccessToken('admin')).toBe(token);
    expect(readSession('admin')?.refreshToken).toBe('r1');
  });

  test('clearSession logs out and announces it', () => {
    saveSession('customer', { token, refreshToken: 'r1' });
    clearSession('customer');
    expect(readSession('customer')).toBeNull();
    expect(events).toEqual([SESSION_CHANGED_EVENT, SESSION_CHANGED_EVENT]);
  });

  test('logOut asks the server to end the session, then forgets it', () => {
    fetchMock.mockResolvedValue(new Response('{}'));
    saveSession('admin', { token: 'admin-jwt', refreshToken: 'r1' });
    logOut('admin');
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: 'Bearer admin-jwt' },
      keepalive: true,
    });
    expect(readSession('admin')).toBeNull();
  });

  test('logOut without a session sends nothing', () => {
    logOut('customer');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('authFetch', () => {
  let assigned: string[];

  beforeEach(() => {
    assigned = [];
    Object.assign(window as any, {
      location: { pathname: '/checkout', search: '?step=2', assign: (url: string) => assigned.push(url) },
    });
  });

  const sentAuthorization = (call = 0) => new Headers(fetchMock.mock.calls[call][1].headers).get('Authorization');

  test('adds the Bearer token and keeps the caller headers and options', async () => {
    saveSession('customer', { id: 1, token: 'stored-jwt' });
    fetchMock.mockResolvedValue(new Response('{}', { status: 201 }));
    const response = await authFetch('customer', '/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(response.status).toBe(201);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/orders');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{}');
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
    expect(sentAuthorization()).toBe('Bearer stored-jwt');
  });

  test('keeps an Authorization header set by the caller', async () => {
    saveSession('admin', { id: 2, token: 'stored' });
    fetchMock.mockResolvedValue(new Response('{}'));
    await authFetch('admin', '/api/categories', { headers: { Authorization: 'Bearer explicit' } });
    expect(sentAuthorization()).toBe('Bearer explicit');
  });

  test('a 401 to an authenticated request logs out and returns to the login page', async () => {
    saveSession('customer', { id: 1, token: 'stale' });
    fetchMock.mockResolvedValue(new Response('{"error":"Unauthorized"}', { status: 401 }));
    const response = await authFetch('customer', '/api/orders');
    expect(response.status).toBe(401);
    expect(readSession('customer')).toBeNull();
    expect(assigned).toEqual(['/login?redirect=%2Fcheckout%3Fstep%3D2']);
  });

  test('admins go to the admin login page', async () => {
    saveSession('admin', { id: 2, token: 'stale' });
    fetchMock.mockResolvedValue(new Response('', { status: 401 }));
    await authFetch('admin', '/api/orders');
    expect(readSession('admin')).toBeNull();
    expect(assigned).toEqual(['/admin/login']);
  });

  test('other failures, and 401s to requests without a token, leave the session alone', async () => {
    saveSession('admin', { id: 2, role: 'stock_manager', token: 't' });
    fetchMock.mockResolvedValue(new Response('', { status: 403 }));
    await authFetch('admin', '/api/categories/1', { method: 'DELETE' });
    expect(readSession('admin')).not.toBeNull();

    clearSession('customer');
    fetchMock.mockResolvedValue(new Response('', { status: 401 }));
    await authFetch('customer', '/api/orders');
    expect(sentAuthorization(1)).toBeNull();
    expect(assigned).toEqual([]);
  });
});

test('after logging in, only paths on this site are followed', () => {
  expect(safeRedirectPath('/checkout')).toBe('/checkout');
  expect(safeRedirectPath('/orders?page=2')).toBe('/orders?page=2');
  for (const value of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '', null]) {
    expect(safeRedirectPath(value)).toBeNull();
  }
});

describe('sessionAccount', () => {
  it('is the email, else the phone, else empty', () => {
    expect(sessionAccount({ token: 't', email: 'ali@example.com', phone: '03001234567' })).toBe('ali@example.com');
    expect(sessionAccount({ token: 't', email: '  ', phone: '03001234567' })).toBe('03001234567');
    expect(sessionAccount({ token: 't' })).toBe('');
    expect(sessionAccount(null)).toBe('');
  });
});

describe('subscribeSession', () => {
  it('hears saves and clears, in this tab and others, until unsubscribed', () => {
    const heard = jest.fn();
    const unsubscribe = subscribeSession(heard);
    saveSession('customer', { token: 't', email: 'ali@example.com' });
    window.dispatchEvent(new Event('storage'));
    clearSession('customer');
    expect(heard).toHaveBeenCalledTimes(3);
    unsubscribe();
    saveSession('customer', { token: 't' });
    window.dispatchEvent(new Event('storage'));
    expect(heard).toHaveBeenCalledTimes(3);
  });
});
