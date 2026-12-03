import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loginKaneo } from '@/renderer/services/kaneo/kaneoAuth';

const store = new Map<string, string>();

const localStorageMock = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => store.set(key, value),
  removeItem: (key: string) => store.delete(key),
  clear: () => store.clear(),
};

describe('kaneoAuth', () => {
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', localStorageMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('surfaces a nested backend error message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: { message: 'Invalid credentials' } }), { status: 401 }))
    );

    await expect(
      loginKaneo({ baseUrl: 'http://127.0.0.1:1337', identifier: 'admin', password: 'bad' })
    ).rejects.toThrow('Invalid credentials');
  });

  it('stores the session token after a successful login', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              success: true,
              data: {
                token: 'session-token',
                identity: {
                  userId: 'u1',
                  username: 'admin',
                  email: 'admin@kaneo.local',
                  baseUrl: 'http://127.0.0.1:1337',
                  kaneoUserId: 'k1',
                },
              },
            }),
            { status: 200 }
          )
      )
    );

    await loginKaneo({ baseUrl: 'http://127.0.0.1:1337', identifier: 'admin', password: 'secret' });
    expect(store.get('aionui-kaneo-token')).toBe('session-token');
  });
});
