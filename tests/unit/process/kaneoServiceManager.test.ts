import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@process/utils/initStorage', () => ({
  getSystemDir: () => ({ logDir: '/tmp/aionui-kaneo-test-logs', workDir: '/tmp/aionui-kaneo-test-work' }),
}));

import {
  buildBundledKaneoEnv,
  buildKaneoEnv,
  kaneoServiceManager,
  parseNetworkTarget,
  readKaneoRuntimeManifest,
  redactKaneoLog,
  resolveKaneoRuntimeDir,
  resolveSpawnCommand,
} from '@process/kaneo/serviceManager';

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

  it('resolves the managed spawn command without a shell', () => {
    expect(resolveSpawnCommand(undefined, 'linux')).toEqual({
      command: 'pnpm',
      args: ['--filter', '@kaneo/api', 'dev'],
      shell: false,
    });
    expect(resolveSpawnCommand(undefined, 'win32')).toEqual({
      command: 'pnpm.cmd',
      args: ['--filter', '@kaneo/api', 'dev'],
      shell: true,
    });
  });

  it('honours a dev command override without interpolating user input', () => {
    expect(resolveSpawnCommand('  bun run dev -- --port 1337  ', 'linux')).toEqual({
      command: 'bun',
      args: ['run', 'dev', '--', '--port', '1337'],
      shell: false,
    });
    expect(resolveSpawnCommand('node', 'win32')).toEqual({ command: 'node', args: [], shell: false });
  });

  it('assembles the child environment with conditional secrets', () => {
    const base = buildKaneoEnv({
      baseEnv: { PATH: '/usr/bin' },
      baseUrl: 'http://127.0.0.1:1337',
      authSecret: 'secret',
      adminUsername: 'admin',
    });
    expect(base).toMatchObject({
      PATH: '/usr/bin',
      KANEO_API_URL: 'http://127.0.0.1:1337',
      PORT: '1337',
      AUTH_SECRET: 'secret',
      KANEO_ADMIN_USERNAME: 'admin',
    });
    expect(base).not.toHaveProperty('DATABASE_URL');
    expect(base).not.toHaveProperty('KANEO_ADMIN_PASSWORD');

    const withSecrets = buildKaneoEnv({
      baseEnv: {},
      baseUrl: 'http://127.0.0.1:4321',
      authSecret: 'secret',
      adminUsername: 'admin',
      databaseUrl: 'postgres://db/kaneo',
      adminPassword: 'password',
    });
    expect(withSecrets.PORT).toBe('4321');
    expect(withSecrets.DATABASE_URL).toBe('postgres://db/kaneo');
    expect(withSecrets.KANEO_ADMIN_PASSWORD).toBe('password');
  });

  it('allows private-network integration destinations for the bundled runtime', () => {
    const env = buildBundledKaneoEnv({
      baseEnv: { PATH: '/usr/bin' },
      baseUrl: 'http://localhost:1337',
      apiPort: 1337,
      pgPort: 55432,
      authSecret: 'secret',
      agentTokenSecret: 'agent-secret',
    });

    expect(env).toMatchObject({
      PATH: '/usr/bin',
      NODE_ENV: 'production',
      PORT: '1337',
      DATABASE_URL: 'postgres://kaneo@127.0.0.1:55432/postgres',
      AUTH_SECRET: 'secret',
      KANEO_AGENT_TOKEN_SECRET: 'agent-secret',
      KANEO_CLIENT_URL: 'http://localhost:1337',
      KANEO_ALLOW_PRIVATE_WEBHOOK_DESTINATIONS: 'true',
    });
  });

  it('prefers a packaged runtime and reads its manifest', () => {
    const root = mkdtempSync(join(tmpdir(), 'kaneo-runtime-'));
    const runtime = join(root, 'kaneo-runtime', 'linux-x64');
    mkdirSync(runtime, { recursive: true });
    writeFileSync(
      join(runtime, 'manifest.json'),
      JSON.stringify({
        version: '2.27.0',
        platform: 'linux',
        arch: 'x64',
        node: { executable: 'node/bin/node' },
        api: { dir: 'api', entry: 'api/dist/index.js' },
        mcp: { dir: 'mcp', entry: 'mcp/dist/index.js' },
        postgres: { binDir: 'postgres/bin', libDir: 'postgres/lib' },
      })
    );

    const resolved = resolveKaneoRuntimeDir({
      isPackaged: true,
      resourcesPath: root,
      cwd: '/unused',
      platform: 'linux',
      arch: 'x64',
    });
    expect(resolved).toBe(runtime);
    expect(readKaneoRuntimeManifest(runtime!).api.entry).toBe('api/dist/index.js');
    expect(readKaneoRuntimeManifest(runtime!).mcp?.entry).toBe('mcp/dist/index.js');
  });

  it('returns null when no runtime was staged', () => {
    expect(
      resolveKaneoRuntimeDir({
        isPackaged: true,
        resourcesPath: join(tmpdir(), 'missing-kaneo-runtime'),
        cwd: '/unused',
        platform: 'linux',
        arch: 'x64',
      })
    ).toBeNull();
  });

  it('deletes only the bundled runtime data directory before restarting', async () => {
    const root = mkdtempSync(join(tmpdir(), 'kaneo-reset-runtime-'));
    const runtime = join(root, 'linux-x64');
    mkdirSync(runtime, { recursive: true });
    writeFileSync(
      join(runtime, 'manifest.json'),
      JSON.stringify({
        version: '2.27.0',
        platform: 'linux',
        arch: 'x64',
        node: { executable: 'node/bin/node' },
        api: { dir: 'api', entry: 'api/dist/index.js' },
        postgres: { binDir: 'postgres/bin', libDir: 'postgres/lib' },
      })
    );
    process.env.AIONUI_KANEO_RUNTIME_DIR = root;
    const dataRoot = join('/tmp/aionui-kaneo-test-work', 'kaneo-runtime');
    mkdirSync(dataRoot, { recursive: true });
    writeFileSync(join(dataRoot, 'postgres.port'), '55432\n');

    const status = kaneoServiceManager.getStatus();
    const stop = vi.spyOn(kaneoServiceManager, 'stop').mockResolvedValue({ ...status, state: 'stopped' });
    const start = vi.spyOn(kaneoServiceManager, 'start').mockResolvedValue({ ...status, state: 'running' });

    try {
      await expect(kaneoServiceManager.resetLocalData()).resolves.toMatchObject({ state: 'running' });
      expect(stop).toHaveBeenCalled();
      expect(start).toHaveBeenCalled();
      expect(existsSync(dataRoot)).toBe(false);
    } finally {
      delete process.env.AIONUI_KANEO_RUNTIME_DIR;
      stop.mockRestore();
      start.mockRestore();
    }
  });

  it('refuses to reset an external instance or when no runtime is bundled', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'kaneo-no-runtime-'));
    process.env.AIONUI_KANEO_RUNTIME_DIR = empty;
    try {
      await expect(kaneoServiceManager.resetLocalData()).rejects.toThrow(/bundled local Kaneo runtime/);
      delete process.env.AIONUI_KANEO_RUNTIME_DIR;

      const manager = kaneoServiceManager as unknown as { adopted: boolean };
      manager.adopted = true;
      try {
        await expect(kaneoServiceManager.resetLocalData()).rejects.toThrow(/external Kaneo instance/);
      } finally {
        manager.adopted = false;
      }
    } finally {
      delete process.env.AIONUI_KANEO_RUNTIME_DIR;
    }
  });

  it('probes resourcesPath even when the packaged flag is stale', () => {
    const root = mkdtempSync(join(tmpdir(), 'kaneo-runtime-flag-'));
    const runtime = join(root, 'kaneo-runtime', 'linux-x64');
    mkdirSync(runtime, { recursive: true });
    writeFileSync(
      join(runtime, 'manifest.json'),
      JSON.stringify({
        version: '2.27.0',
        platform: 'linux',
        arch: 'x64',
        node: { executable: 'node/bin/node' },
        api: { dir: 'api', entry: 'api/dist/index.js' },
        postgres: { binDir: 'postgres/bin', libDir: 'postgres/lib' },
      })
    );

    expect(
      resolveKaneoRuntimeDir({
        isPackaged: false,
        resourcesPath: root,
        cwd: '/unused',
        platform: 'linux',
        arch: 'x64',
      })
    ).toBe(runtime);
  });
});
