import { chmodSync, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = { dir: '' };

vi.mock('@process/utils/initStorage', () => ({
  getSystemDir: () => ({ workDir: state.dir }),
}));

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(`enc:${value}`),
    decryptString: (buffer: Buffer) => buffer.toString().replace(/^enc:/, ''),
  },
}));

import { getKaneoServiceConfig, getKaneoServiceSecrets, saveKaneoServiceConfig } from '@process/kaneo/configStore';

const configFile = (): string => join(state.dir, 'kaneo-service-config.json');

describe('Kaneo service config store', () => {
  beforeEach(() => {
    state.dir = mkdtempSync(join(tmpdir(), 'aionui-kaneo-config-'));
  });

  afterEach(() => {
    delete process.env.KANEO_API_URL;
    delete process.env.KANEO_DEV_CHECKOUT;
    delete process.env.KANEO_ADMIN_USERNAME;
    delete process.env.KANEO_ADMIN_PASSWORD;
    delete process.env.DATABASE_URL;
  });

  it('falls back to environment and defaults when nothing is stored', () => {
    process.env.KANEO_API_URL = 'http://kaneo.test:1337';
    process.env.KANEO_DEV_CHECKOUT = '/srv/kaneo';
    const config = getKaneoServiceConfig();
    expect(config.baseUrl).toBe('http://kaneo.test:1337');
    expect(config.checkout).toBe('/srv/kaneo');
    expect(config.adminUsername).toBe('admin');
    expect(config.hasAdminPassword).toBe(false);
    expect(config.secretsEncrypted).toBe(Boolean(process.versions.electron));
    expect(config.updatedAt).toBeNull();
  });

  it('defaults to the vendored checkout when it exists', () => {
    const vendored = join(process.cwd(), 'vendor', 'kaneo');
    const expected = existsSync(join(vendored, 'package.json')) ? vendored : '/opt/workspace/kaneo';
    expect(getKaneoServiceConfig().checkout).toBe(expected);
  });

  it('saves public fields and writes the file with owner-only permissions', async () => {
    const config = await saveKaneoServiceConfig({
      baseUrl: 'http://127.0.0.1:1440/',
      checkout: '/opt/kaneo',
      adminUsername: 'operator',
      devCommand: '  pnpm dev  ',
    });
    expect(config.baseUrl).toBe('http://127.0.0.1:1440');
    expect(config.checkout).toBe('/opt/kaneo');
    expect(config.adminUsername).toBe('operator');
    expect(config.devCommand).toBe('pnpm dev');
    expect(config.updatedAt).not.toBeNull();
    expect(statSync(configFile()).mode & 0o777).toBe(0o600);
  });

  it('encrypts secrets and never returns them over the public config', async () => {
    await saveKaneoServiceConfig({
      databaseUrl: 'postgres://kaneo:secret@localhost/kaneo',
      adminPassword: 'Kingsware@123',
    });
    const raw = readFileSync(configFile(), 'utf8');
    expect(raw).not.toContain('Kingsware@123');
    expect(raw).not.toContain('secret@localhost');

    const config = getKaneoServiceConfig();
    expect(config.hasDatabaseUrl).toBe(true);
    expect(config.hasAdminPassword).toBe(true);
    expect(config).not.toHaveProperty('databaseUrl');
    expect(config).not.toHaveProperty('adminPassword');

    const secrets = await getKaneoServiceSecrets();
    expect(secrets.databaseUrl).toBe('postgres://kaneo:secret@localhost/kaneo');
    expect(secrets.adminPassword).toBe('Kingsware@123');
  });

  it('clears stored secrets when null is supplied', async () => {
    await saveKaneoServiceConfig({ adminPassword: 'secret', databaseUrl: 'postgres://db/kaneo' });
    const config = await saveKaneoServiceConfig({ adminPassword: null, databaseUrl: null });
    expect(config.hasAdminPassword).toBe(false);
    expect(config.hasDatabaseUrl).toBe(false);
    await expect(getKaneoServiceSecrets()).resolves.toEqual({ databaseUrl: undefined, adminPassword: undefined });
  });

  it('rejects invalid values without touching the stored file', async () => {
    await expect(saveKaneoServiceConfig({ baseUrl: 'ftp://kaneo' })).rejects.toThrow('invalid_base_url');
    await expect(saveKaneoServiceConfig({ adminUsername: '   ' })).rejects.toThrow('invalid_admin_username');
    await expect(saveKaneoServiceConfig({ checkout: '' })).rejects.toThrow('invalid_checkout');
  });

  it('ignores a corrupted config file', () => {
    writeFileSync(configFile(), '{not json', 'utf8');
    chmodSync(configFile(), 0o600);
    expect(getKaneoServiceConfig().baseUrl).toBe('http://127.0.0.1:1337');
  });
});
