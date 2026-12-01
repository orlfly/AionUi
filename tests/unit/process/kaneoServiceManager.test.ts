import { describe, expect, it, vi } from 'vitest';

vi.mock('@process/utils/initStorage', () => ({
  getSystemDir: () => ({ logDir: '/tmp/aionui-kaneo-test-logs' }),
}));

import { kaneoServiceManager, parseNetworkTarget, redactKaneoLog } from '@process/kaneo/serviceManager';

describe('Kaneo service manager', () => {
  it('starts stopped and reports the default base URL', () => {
    const status = kaneoServiceManager.getStatus();
    expect(status.state).toBe('stopped');
    expect(status.baseUrl).toMatch(/^https?:\/\//);
    expect(status.logTail).toEqual([]);
  });

  it('redacts database credentials', () => {
    expect(redactKaneoLog('DATABASE_URL=postgres://kaneo:secret@localhost/kaneo')).toBe('DATABASE_URL=***');
    expect(redactKaneoLog('connecting to postgres://kaneo:secret@db:5432/kaneo')).toBe(
      'connecting to postgres://***@db:5432/kaneo'
    );
  });

  it('redacts secrets in environment-style log lines', () => {
    expect(redactKaneoLog('KANEO_ADMIN_PASSWORD=Kingsware@123')).toBe('KANEO_ADMIN_PASSWORD=***');
    expect(redactKaneoLog('AUTH_SECRET=abc123')).toBe('AUTH_SECRET=***');
  });

  it('redacts bearer tokens and api keys', () => {
    expect(redactKaneoLog('Authorization: Bearer abc.def.ghi')).toContain('Bearer ***');
    expect(redactKaneoLog('x-api-key: super-secret-key')).toBe('x-api-key: ***');
  });

  it('parses database and API targets', () => {
    expect(parseNetworkTarget('postgres://user:secret@localhost:5433/kaneo', 5432)).toEqual({
      host: 'localhost',
      port: 5433,
    });
    expect(parseNetworkTarget('postgres://user:secret@db/kaneo', 5432)).toEqual({ host: 'db', port: 5432 });
    expect(parseNetworkTarget('http://127.0.0.1:1337', 1337)).toEqual({ host: '127.0.0.1', port: 1337 });
    expect(parseNetworkTarget('postgres://user@[::1]:5432/kaneo', 5432)).toEqual({ host: '::1', port: 5432 });
    expect(parseNetworkTarget(undefined, 5432)).toBeNull();
    expect(parseNetworkTarget('://', 5432)).toBeNull();
  });
});
