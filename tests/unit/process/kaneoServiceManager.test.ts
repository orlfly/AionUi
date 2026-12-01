import { describe, expect, it, vi } from 'vitest';

vi.mock('@process/utils/initStorage', () => ({
  getSystemDir: () => ({ logDir: '/tmp/aionui-kaneo-test-logs' }),
}));

import { kaneoServiceManager, redactKaneoLog } from '@process/kaneo/serviceManager';

describe('Kaneo service manager', () => {
  it('starts stopped and reports the default base URL', () => {
    const status = kaneoServiceManager.getStatus();
    expect(status.state).toBe('stopped');
    expect(status.baseUrl).toMatch(/^https?:\/\//);
    expect(status.logTail).toEqual([]);
  });

  it('redacts database credentials', () => {
    expect(redactKaneoLog('DATABASE_URL=postgres://kaneo:secret@localhost/kaneo')).toBe(
      'DATABASE_URL=***'
    );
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
});
