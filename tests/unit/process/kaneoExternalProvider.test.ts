/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@process/kaneo/configStore', () => ({
  getKaneoServiceConfig: () => ({
    baseUrl: 'http://kaneo.test:1337',
    checkout: '/srv/kaneo',
    adminUsername: 'admin',
    hasDatabaseUrl: false,
    hasAdminPassword: false,
    secretsEncrypted: false,
    updatedAt: null,
  }),
  getKaneoServiceSecrets: async () => ({}),
}));

import { ExternalKaneoProvider } from '@process/kaneo/externalProvider';

const healthyFetch = () => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
const failingFetch = () => vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

describe('ExternalKaneoProvider', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports a packaged, stopped instance without a process', () => {
    const provider = new ExternalKaneoProvider();
    expect(provider.getStatus()).toMatchObject({
      packaged: true,
      state: 'stopped',
      baseUrl: 'http://kaneo.test:1337',
      adopted: false,
      pid: null,
    });
  });

  it('adopts an already-running Kaneo instance', async () => {
    healthyFetch();
    const provider = new ExternalKaneoProvider();
    const status = await provider.start();
    expect(status.state).toBe('running');
    expect(status.adopted).toBe(true);
    expect(status.pid).toBeNull();
  });

  it('fails with a remediation message when Kaneo is unreachable', async () => {
    failingFetch();
    const provider = new ExternalKaneoProvider();
    const status = await provider.start();
    expect(status.state).toBe('failed');
    expect(status.lastError).toContain('Start it externally');
  });

  it('detaches on stop and can restart against the external instance', async () => {
    healthyFetch();
    const provider = new ExternalKaneoProvider();
    await provider.start();
    expect((await provider.stop()).state).toBe('stopped');
    expect((await provider.restart()).state).toBe('running');
  });

  it('reports base URL and health diagnostics without a checkout check', async () => {
    healthyFetch();
    const provider = new ExternalKaneoProvider();
    const { checks } = await provider.diagnostics();
    expect(checks.find((check) => check.id === 'baseUrl')?.status).toBe('ok');
    expect(checks.find((check) => check.id === 'port')?.status).toBe('ok');
    expect(checks.find((check) => check.id === 'checkout')?.status).toBe('warn');
  });
});
