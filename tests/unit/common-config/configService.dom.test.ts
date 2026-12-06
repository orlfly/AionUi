// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { configService } from '@/common/config/configService';

const AUTH_TOKEN = 'test-session-token';

function jsonResponse(body: unknown) {
  return {
    ok: true,
    headers: { get: () => 'application/json' },
    json: async () => body,
  } as unknown as Response;
}

describe('configService', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    configService.reset();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(jsonResponse({ data: { 'kaneo.contexts': [] } }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    configService.reset();
  });

  it('sends the AionCore session token when loading client settings', async () => {
    localStorage.setItem('aionui-kaneo-token', AUTH_TOKEN);

    await configService.initialize();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/settings/client'),
      expect.objectContaining({
        method: 'GET',
        credentials: 'include',
        headers: { Authorization: `Bearer ${AUTH_TOKEN}` },
      })
    );
  });

  it('sends the AionCore session token when writing client settings', async () => {
    localStorage.setItem('aionui-kaneo-token', AUTH_TOKEN);

    await configService.set('kaneo.activeContextId', 'kctx-1');

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/settings/client'),
      expect.objectContaining({
        method: 'PUT',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${AUTH_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ 'kaneo.activeContextId': 'kctx-1' }),
      })
    );
  });

  it('omits the Authorization header when there is no session token', async () => {
    await configService.initialize();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/settings/client'),
      expect.objectContaining({
        headers: {},
      })
    );
  });
});
