/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type {
  KaneoDiagnosticCheck,
  KaneoRuntimeInfo,
  KaneoServiceDiagnostics,
  KaneoServiceStatus,
} from '@/common/types/kaneoService';
import { getSystemDir } from '@process/utils/initStorage';
import { getKaneoServiceConfig, getKaneoServiceSecrets } from './configStore';
import type { KaneoServiceProvider } from './provider';

const LOG_FILE = 'kaneo-service.log';
const MAX_LOG_BYTES = 5 * 1024 * 1024;
const MAX_TAIL_LINES = 120;
const START_TIMEOUT_MS = 90_000;
const HEALTH_INTERVAL_MS = 1_000;
const STOP_TIMEOUT_MS = 5_000;
const MAX_CRASH_RESTARTS = 3;
const RESTART_BACKOFF_MS = 2_000;

const REDACTION_RULES: { pattern: RegExp; replacement: string }[] = [
  { pattern: /(postgres(?:ql)?:\/\/)[^@\s]+@/gi, replacement: '$1***@' },
  { pattern: /(DATABASE_URL|AUTH_SECRET|KANEO_ADMIN_PASSWORD|KANEO_ADMIN_USERNAME)=([^\s]+)/gi, replacement: '$1=***' },
  { pattern: /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, replacement: '$1***' },
  { pattern: /(x-api-key["':=\s]+)[A-Za-z0-9._~+/=-]+/gi, replacement: '$1***' },
];

export const redactKaneoLog = (line: string): string =>
  REDACTION_RULES.reduce((result, rule) => result.replace(rule.pattern, rule.replacement), line);

/** Extract `host` and `port` from a postgres or http URL without a URL parser. */
export const parseNetworkTarget = (
  value: string | undefined,
  defaultPort: number
): { host: string; port: number } | null => {
  const raw = value?.trim();
  if (!raw) return null;
  const authority = raw.includes('://') ? raw.split('://', 2)[1] : raw;
  const hostAndPort = authority.split('@').pop()?.split('/')[0];
  if (!hostAndPort) return null;
  const [host, portText] = hostAndPort.startsWith('[')
    ? [hostAndPort.slice(1, hostAndPort.indexOf(']')), hostAndPort.split(']:')[1]]
    : hostAndPort.split(':');
  if (!host) return null;
  const port = Number(portText || defaultPort);
  return Number.isFinite(port) && port > 0 ? { host, port } : null;
};

export type KaneoSpawnCommand = {
  command: string;
  args: string[];
  shell: boolean;
};

export type KaneoRuntimeManifest = {
  version: string;
  platform: string;
  arch: string;
  node: { executable: string };
  api: { dir: string; entry: string };
  postgres: { binDir: string; libDir: string };
  mcp?: { dir: string; entry: string };
  hashes?: { node?: string; api?: string; mcp?: string };
};

/** Resolve the staged runtime directory, or null when it was not packaged. */
export const resolveKaneoRuntimeDir = (params: {
  isPackaged: boolean;
  resourcesPath?: string;
  cwd: string;
  platform: string;
  arch: string;
  env?: NodeJS.ProcessEnv;
}): string | null => {
  const override = params.env?.AIONUI_KANEO_RUNTIME_DIR?.trim();
  const key = `${params.platform}-${params.arch}`;
  const packagedBase = params.resourcesPath ? join(params.resourcesPath, 'kaneo-runtime') : null;
  const devBase = join(params.cwd, 'resources', 'kaneo-runtime');
  // Prefer the declared location, then probe the other one: `IS_PACKAGED` can
  // lag behind Electron's own readiness during startup.
  const candidates = [
    ...(params.isPackaged && packagedBase ? [packagedBase] : []),
    devBase,
    ...(packagedBase ? [packagedBase] : []),
  ];
  const base = override || candidates.find((candidate) => existsSync(join(candidate, key, 'manifest.json'))) || devBase;
  const dir = join(base, key);
  return existsSync(join(dir, 'manifest.json')) ? dir : null;
};

export const readKaneoRuntimeManifest = (dir: string): KaneoRuntimeManifest => {
  const parsed = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as KaneoRuntimeManifest;
  if (!parsed.node?.executable || !parsed.api?.entry || !parsed.postgres?.binDir) {
    throw new Error(`Invalid Kaneo runtime manifest at ${dir}`);
  }
  return parsed;
};

/**
 * Resolve the executable and argument array for the managed Kaneo checkout.
 *
 * `override` is a dev-only escape hatch (`KANEO_DEV_COMMAND` or the service
 * configuration). It is split on whitespace and never passed through a shell
 * on POSIX; Windows needs shell mode only for `pnpm.cmd`.
 */
export const resolveSpawnCommand = (override: string | undefined, platform: NodeJS.Platform): KaneoSpawnCommand => {
  const trimmed = override?.trim();
  const parts = trimmed ? trimmed.split(/\s+/).filter(Boolean) : [];
  const command = parts[0] ?? (platform === 'win32' ? 'pnpm.cmd' : 'pnpm');
  const args = parts.length > 1 ? parts.slice(1) : trimmed ? [] : ['--filter', '@kaneo/api', 'dev'];
  return { command, args, shell: platform === 'win32' && !trimmed };
};

/** Assemble the environment for the managed Kaneo child process. */
export const buildKaneoEnv = (params: {
  baseEnv: NodeJS.ProcessEnv;
  baseUrl: string;
  authSecret: string;
  adminUsername: string;
  databaseUrl?: string;
  adminPassword?: string;
  agentTokenSecret?: string;
}): NodeJS.ProcessEnv => ({
  ...params.baseEnv,
  KANEO_API_URL: params.baseUrl,
  PORT: new URL(params.baseUrl).port || '1337',
  AUTH_SECRET: params.authSecret,
  KANEO_ADMIN_USERNAME: params.adminUsername,
  ...(params.databaseUrl ? { DATABASE_URL: params.databaseUrl } : {}),
  ...(params.adminPassword ? { KANEO_ADMIN_PASSWORD: params.adminPassword } : {}),
  ...(params.agentTokenSecret ? { KANEO_AGENT_TOKEN_SECRET: params.agentTokenSecret } : {}),
});

/** Assemble the environment for the bundled managed Kaneo runtime. */
export const buildBundledKaneoEnv = (params: {
  baseEnv: NodeJS.ProcessEnv;
  baseUrl: string;
  apiPort: number;
  pgPort: number;
  authSecret: string;
  agentTokenSecret: string;
}): NodeJS.ProcessEnv => ({
  ...params.baseEnv,
  NODE_ENV: 'production',
  PORT: String(params.apiPort),
  DATABASE_URL: `postgres://kaneo@127.0.0.1:${params.pgPort}/postgres`,
  AUTH_SECRET: params.authSecret,
  KANEO_AGENT_TOKEN_SECRET: params.agentTokenSecret,
  KANEO_CLIENT_URL: params.baseUrl,
  // The managed Kaneo runtime serves one local desktop user, and enterprise
  // GitLab/Gitea instances commonly live on a private LAN. External Kaneo
  // deployments keep Kaneo's default SSRF protection.
  KANEO_ALLOW_PRIVATE_WEBHOOK_DESTINATIONS: 'true',
});

export class KaneoServiceManager implements KaneoServiceProvider {
  private child: ChildProcess | null = null;
  private postgresDataDir: string | null = null;
  private postgresBinDir: string | null = null;
  private postgresLibDir: string | null = null;
  private state: KaneoServiceStatus['state'] = 'stopped';
  private adopted = false;
  private lastError: string | null = null;
  private tail: string[] = [];
  private logPath: string | null = null;
  private startPromise: Promise<KaneoServiceStatus> | null = null;
  private crashRestarts = 0;

  getStatus(): KaneoServiceStatus {
    return {
      packaged: process.env.IS_PACKAGED === 'true',
      state: this.state,
      baseUrl: this.baseUrl(),
      checkout: this.checkout(),
      adopted: this.adopted,
      pid: this.child?.pid ?? null,
      lastError: this.lastError,
      logTail: [...this.tail],
    };
  }

  runtimeInfo(): KaneoRuntimeInfo {
    const runtimeDir = this.runtimeDir();
    if (!runtimeDir) return { available: false, nodeBinary: null, mcpEntry: null };
    try {
      const manifest = readKaneoRuntimeManifest(runtimeDir);
      const mcpEntry = manifest.mcp ? join(runtimeDir, manifest.mcp.entry) : null;
      const mcpAvailable = Boolean(mcpEntry && existsSync(mcpEntry));
      return {
        available: mcpAvailable,
        nodeBinary: mcpAvailable ? join(runtimeDir, manifest.node.executable) : null,
        mcpEntry: mcpAvailable ? mcpEntry : null,
      };
    } catch {
      return { available: false, nodeBinary: null, mcpEntry: null };
    }
  }

  async start(): Promise<KaneoServiceStatus> {
    if (this.state === 'running') return this.getStatus();
    if (this.startPromise) return this.startPromise;
    this.crashRestarts = 0;

    this.startPromise = this.startInternal().finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  async stop(): Promise<KaneoServiceStatus> {
    if ((this.state === 'stopped' && !this.postgresDataDir) || this.state === 'stopping') return this.getStatus();
    if (this.adopted) {
      this.state = 'stopped';
      this.adopted = false;
      this.lastError = null;
      return this.getStatus();
    }
    const child = this.child;
    this.state = 'stopping';
    if (child) await this.terminate(child);
    this.child = null;
    this.stopBundledPostgres();
    this.state = 'stopped';
    return this.getStatus();
  }

  async restart(): Promise<KaneoServiceStatus> {
    await this.stop();
    return this.start();
  }

  /**
   * Delete the managed local Kaneo database and start a fresh instance.
   *
   * Refuses to touch an adopted external server: only data created by this
   * installation is removed. The caller must confirm with the user first.
   */
  async resetLocalData(): Promise<KaneoServiceStatus> {
    if (!this.runtimeDir()) {
      throw new Error('A bundled local Kaneo runtime is required to reset local data');
    }
    if (this.adopted) {
      throw new Error('Refusing to reset an external Kaneo instance');
    }
    await this.stop();
    rmSync(join(getSystemDir().workDir, 'kaneo-runtime'), { recursive: true, force: true });
    this.lastError = null;
    this.crashRestarts = 0;
    return this.start();
  }

  async diagnostics(): Promise<KaneoServiceDiagnostics> {
    const checks: KaneoDiagnosticCheck[] = [];
    const runtimeDir = this.runtimeDir();
    checks.push({
      id: 'runtime',
      status: runtimeDir ? 'ok' : 'warn',
      detail: runtimeDir ?? 'No bundled runtime; falling back to a development checkout',
    });
    const checkout = this.checkout();
    checks.push({
      id: 'checkout',
      status: existsSync(join(checkout, 'package.json')) ? 'ok' : 'fail',
      detail: checkout,
    });

    const override = getKaneoServiceConfig().devCommand?.trim();
    const packageManager = override?.split(/\s+/)[0] || (process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm');
    const packageManagerCheck = spawnSync(packageManager, ['--version'], {
      timeout: 1_500,
      windowsHide: true,
      encoding: 'utf8',
    });
    checks.push({
      id: 'packageManager',
      status: packageManagerCheck.status === 0 ? 'ok' : 'fail',
      detail: packageManager,
    });

    const database = parseNetworkTarget((await getKaneoServiceSecrets()).databaseUrl, 5432);
    if (!database) {
      checks.push({
        id: 'database',
        status: 'warn',
        detail: 'DATABASE_URL is not set; Kaneo may fall back to its own .env',
      });
    } else {
      const reachable = await canConnect(database.host, database.port);
      checks.push({
        id: 'database',
        status: reachable ? 'ok' : 'fail',
        detail: `${database.host}:${database.port}`,
      });
    }

    const api = parseNetworkTarget(this.baseUrl(), 1337);
    if (!api) {
      checks.push({ id: 'port', status: 'fail', detail: this.baseUrl() });
    } else if (await this.isHealthy()) {
      checks.push({ id: 'port', status: 'ok', detail: `${api.host}:${api.port} responded as Kaneo` });
    } else if (await canConnect(api.host, api.port)) {
      checks.push({
        id: 'port',
        status: 'warn',
        detail: `${api.host}:${api.port} is in use but did not respond like Kaneo`,
      });
    } else {
      checks.push({ id: 'port', status: 'warn', detail: `${api.host}:${api.port} is free; Kaneo is not running` });
    }

    return { checks };
  }

  async dispose(): Promise<void> {
    if (this.child || this.postgresDataDir) {
      await this.stop();
    }
  }

  /**
   * Ensure a stable HS256 secret is shared by AionCore and a bundled Kaneo API.
   * Must run before AionCore is spawned so the child inherits it.
   */
  ensureAgentTokenSecret(): string {
    const fromEnv = process.env.KANEO_AGENT_TOKEN_SECRET?.trim();
    if (fromEnv) return fromEnv;
    const path = join(getSystemDir().workDir, 'kaneo-agent-token-secret');
    try {
      if (existsSync(path)) {
        const stored = readFileSync(path, 'utf8').trim();
        if (stored.length >= 32) {
          process.env.KANEO_AGENT_TOKEN_SECRET = stored;
          return stored;
        }
      }
      const secret = randomBytes(32).toString('hex');
      mkdirSync(getSystemDir().workDir, { recursive: true });
      writeFileSync(path, `${secret}\n`, { encoding: 'utf8', mode: 0o600 });
      chmodSync(path, 0o600);
      process.env.KANEO_AGENT_TOKEN_SECRET = secret;
      return secret;
    } catch {
      const ephemeral = randomBytes(32).toString('hex');
      process.env.KANEO_AGENT_TOKEN_SECRET = ephemeral;
      return ephemeral;
    }
  }

  private async startInternal(): Promise<KaneoServiceStatus> {
    this.lastError = null;
    this.state = 'starting';
    this.appendLog('[manager] checking for an existing Kaneo instance...');

    if (await this.isHealthy()) {
      this.state = 'running';
      this.adopted = true;
      this.appendLog('[manager] adopted an already-running Kaneo instance');
      return this.getStatus();
    }

    const runtimeDir = this.runtimeDir();
    if (runtimeDir) {
      return this.startBundled(runtimeDir);
    }

    const checkout = this.checkout();
    if (!existsSync(join(checkout, 'package.json'))) {
      return this.fail('checkout_missing', `Kaneo checkout not found at ${checkout}. Set KANEO_DEV_CHECKOUT.`);
    }

    const secrets = await getKaneoServiceSecrets();
    const override = getKaneoServiceConfig().devCommand;
    const { command, args, shell } = resolveSpawnCommand(override, process.platform);
    this.appendLog(`[manager] starting: ${command} ${args.join(' ')} (cwd=${checkout})`);

    let child: ChildProcess;
    try {
      child = spawn(command, args, {
        cwd: checkout,
        env: buildKaneoEnv({
          baseEnv: process.env,
          baseUrl: this.baseUrl(),
          authSecret: this.authSecret(),
          adminUsername: getKaneoServiceConfig().adminUsername,
          databaseUrl: secrets.databaseUrl,
          adminPassword: secrets.adminPassword,
          agentTokenSecret: process.env.KANEO_AGENT_TOKEN_SECRET,
        }),
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        windowsHide: true,
        // Fixed argument list: shell mode is only needed so Windows can run
        // pnpm.cmd. No user input is interpolated into the command line.
        shell,
      });
    } catch (error) {
      return this.fail('spawn_failed', `Failed to spawn Kaneo: ${String(error)}`);
    }

    this.child = child;
    child.stdout?.on('data', (data: Buffer) => this.capture(data.toString()));
    child.stderr?.on('data', (data: Buffer) => this.capture(data.toString()));
    child.on('exit', (code, signal) => {
      if (this.child !== child) return;
      this.child = null;
      if (this.state === 'stopping') {
        this.state = 'stopped';
      } else if (this.state === 'running') {
        const reason = `Kaneo exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`;
        if (this.crashRestarts < MAX_CRASH_RESTARTS) {
          this.crashRestarts += 1;
          this.state = 'starting';
          this.lastError = `process_exited: ${reason}`;
          this.appendLog(
            `[manager] ${reason}; restart ${this.crashRestarts}/${MAX_CRASH_RESTARTS} in ${RESTART_BACKOFF_MS}ms`
          );
          setTimeout(() => {
            if (this.state !== 'starting' || this.child) return;
            void this.startInternal().catch((error) => {
              this.fail('restart_failed', `Kaneo restart failed: ${String(error)}`);
            });
          }, RESTART_BACKOFF_MS);
        } else {
          this.fail('process_exited', reason);
        }
      } else if (this.state !== 'failed') {
        this.fail('process_exited', `Kaneo exited during startup (code=${code ?? 'null'}, signal=${signal ?? 'null'})`);
      }
    });
    child.on('error', (error) => {
      if (this.child === child) this.child = null;
      this.fail('spawn_failed', `Kaneo process error: ${error.message}`);
    });

    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const state = this.state as KaneoServiceStatus['state'];
      if (state === 'failed' || state === 'stopping' || state === 'stopped') return this.getStatus();
      if (await this.isHealthy()) {
        this.state = 'running';
        this.appendLog('[manager] Kaneo is ready');
        return this.getStatus();
      }
      await delay(HEALTH_INTERVAL_MS);
    }

    await this.terminate(child);
    this.child = null;
    if ((this.state as KaneoServiceStatus['state']) === 'stopping') {
      this.state = 'stopped';
      return this.getStatus();
    }
    return this.fail('start_timeout', `Kaneo did not become ready within ${START_TIMEOUT_MS / 1000}s`);
  }

  private async startBundled(runtimeDir: string): Promise<KaneoServiceStatus> {
    let pgPort: number;
    try {
      const manifest = readKaneoRuntimeManifest(runtimeDir);
      pgPort = await this.startBundledPostgres(runtimeDir, manifest);
    } catch (error) {
      this.stopBundledPostgres();
      return this.fail('runtime_start_failed', `Bundled Kaneo runtime failed to start: ${String(error)}`);
    }

    const api = parseNetworkTarget(this.baseUrl(), 1337);
    const apiPort = api?.port ?? 1337;
    if (await canConnect('127.0.0.1', apiPort)) {
      this.stopBundledPostgres();
      return this.fail('port_in_use', `Port ${apiPort} is already in use`);
    }

    const manifest = readKaneoRuntimeManifest(runtimeDir);
    const apiDir = join(runtimeDir, manifest.api.dir);
    const nodeBinary = join(runtimeDir, manifest.node.executable);
    const agentTokenSecret = this.ensureAgentTokenSecret();
    const env = buildBundledKaneoEnv({
      baseEnv: process.env,
      baseUrl: this.baseUrl(),
      apiPort,
      pgPort,
      authSecret: this.authSecret(),
      agentTokenSecret,
    });
    this.appendLog(`[manager] starting bundled Kaneo API on ${this.baseUrl()} (postgres=${pgPort})`);

    let child: ChildProcess;
    try {
      child = spawn(nodeBinary, [join(runtimeDir, manifest.api.entry)], {
        cwd: apiDir,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        windowsHide: true,
      });
    } catch (error) {
      this.stopBundledPostgres();
      return this.fail('spawn_failed', `Failed to spawn bundled Kaneo: ${String(error)}`);
    }
    this.child = child;
    this.attachChild(child);

    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const state = this.state as KaneoServiceStatus['state'];
      if (state === 'failed' || state === 'stopping' || state === 'stopped') {
        this.stopBundledPostgres();
        return this.getStatus();
      }
      if (await this.isHealthy()) {
        this.state = 'running';
        this.appendLog('[manager] bundled Kaneo is ready');
        return this.getStatus();
      }
      await delay(HEALTH_INTERVAL_MS);
    }

    await this.terminate(child);
    this.child = null;
    this.stopBundledPostgres();
    return this.fail('start_timeout', `Kaneo did not become ready within ${START_TIMEOUT_MS / 1000}s`);
  }

  private attachChild(child: ChildProcess): void {
    child.stdout?.on('data', (data: Buffer) => this.capture(data.toString()));
    child.stderr?.on('data', (data: Buffer) => this.capture(data.toString()));
    child.on('exit', (code, signal) => {
      if (this.child !== child) return;
      this.child = null;
      if (this.state === 'stopping') {
        this.state = 'stopped';
      } else if (this.state === 'running') {
        const reason = `Kaneo exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`;
        if (this.crashRestarts < MAX_CRASH_RESTARTS) {
          this.crashRestarts += 1;
          this.state = 'starting';
          this.lastError = `process_exited: ${reason}`;
          this.appendLog(
            `[manager] ${reason}; restart ${this.crashRestarts}/${MAX_CRASH_RESTARTS} in ${RESTART_BACKOFF_MS}ms`
          );
          setTimeout(() => {
            if (this.state !== 'starting' || this.child) return;
            void this.startInternal().catch((error) => {
              this.fail('restart_failed', `Kaneo restart failed: ${String(error)}`);
            });
          }, RESTART_BACKOFF_MS);
        } else {
          this.stopBundledPostgres();
          this.fail('process_exited', reason);
        }
      } else if (this.state !== 'failed') {
        this.fail('process_exited', `Kaneo exited during startup (code=${code ?? 'null'}, signal=${signal ?? 'null'})`);
      }
    });
    child.on('error', (error) => {
      if (this.child === child) this.child = null;
      this.fail('spawn_failed', `Kaneo process error: ${error.message}`);
    });
  }

  private async startBundledPostgres(runtimeDir: string, manifest: KaneoRuntimeManifest): Promise<number> {
    const dataRoot = join(getSystemDir().workDir, 'kaneo-runtime');
    const pgData = join(dataRoot, 'postgres');
    const pgLog = join(dataRoot, 'postgres.log');
    const portFile = join(dataRoot, 'postgres.port');
    const binDir = join(runtimeDir, manifest.postgres.binDir);
    const libDir = join(runtimeDir, manifest.postgres.libDir);
    const pgEnv = {
      ...process.env,
      LD_LIBRARY_PATH: [libDir, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':'),
    };
    mkdirSync(dataRoot, { recursive: true, mode: 0o700 });
    this.postgresDataDir = pgData;
    this.postgresBinDir = binDir;
    this.postgresLibDir = libDir;

    if (existsSync(join(pgData, 'PG_VERSION')) && existsSync(portFile)) {
      const previousPort = Number(readFileSync(portFile, 'utf8').trim());
      if (Number.isFinite(previousPort) && (await canConnect('127.0.0.1', previousPort))) {
        this.appendLog(`[manager] reusing bundled PostgreSQL on ${previousPort}`);
        return previousPort;
      }
    }

    if (!existsSync(join(pgData, 'PG_VERSION'))) {
      const init = spawnSync(join(binDir, 'initdb'), ['-D', pgData, '-U', 'kaneo', '--auth=trust', '--encoding=UTF8'], {
        env: pgEnv,
        encoding: 'utf8',
        windowsHide: true,
      });
      if (init.status !== 0) {
        throw new Error(`initdb failed: ${(init.stderr || init.stdout || '').trim()}`);
      }
    }

    const port = await findFreePort(55_432, 55_532);
    const start = spawnSync(
      join(binDir, 'pg_ctl'),
      ['-D', pgData, '-o', `-p ${port} -h 127.0.0.1`, '-l', pgLog, '-w', '-t', '15', 'start'],
      { env: pgEnv, encoding: 'utf8', windowsHide: true }
    );
    if (start.status !== 0) {
      throw new Error(`pg_ctl start failed: ${(start.stderr || start.stdout || '').trim()}`);
    }
    writeFileSync(portFile, `${port}\n`, { encoding: 'utf8', mode: 0o600 });
    this.appendLog(`[manager] bundled PostgreSQL started on 127.0.0.1:${port}`);
    return port;
  }

  private stopBundledPostgres(): void {
    const dataDir = this.postgresDataDir;
    const binDir = this.postgresBinDir;
    const libDir = this.postgresLibDir;
    this.postgresDataDir = null;
    this.postgresBinDir = null;
    this.postgresLibDir = null;
    if (!dataDir || !binDir) return;
    const portFile = join(dataDir, '..', 'postgres.port');
    try {
      spawnSync(join(binDir, 'pg_ctl'), ['-D', dataDir, '-m', 'fast', '-w', '-t', '10', 'stop'], {
        env: {
          ...process.env,
          LD_LIBRARY_PATH: [libDir, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':'),
        },
        encoding: 'utf8',
        windowsHide: true,
      });
      rmSync(portFile, { force: true });
    } catch {
      // Shutdown is best-effort; the next start detects a live server.
    }
  }

  private runtimeDir(): string | null {
    return resolveKaneoRuntimeDir({
      isPackaged: process.env.IS_PACKAGED === 'true',
      resourcesPath: (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath,
      cwd: process.cwd(),
      platform: process.platform,
      arch: process.arch,
      env: process.env,
    });
  }

  private async isHealthy(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl()}/api/instance/status`, {
        signal: AbortSignal.timeout(1_500),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  private async terminate(child: ChildProcess): Promise<void> {
    if (!child.pid) return;
    if (process.platform === 'win32') {
      await new Promise<void>((resolve) => {
        const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
        killer.on('exit', () => resolve());
        killer.on('error', () => resolve());
      });
      return;
    }
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
    const exited = await waitForExit(child, STOP_TIMEOUT_MS);
    if (!exited) {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }
  }

  private fail(code: string, message: string): KaneoServiceStatus {
    this.state = 'failed';
    this.lastError = `${code}: ${message}`;
    this.appendLog(`[manager] ${this.lastError}`);
    return this.getStatus();
  }

  private capture(chunk: string): void {
    for (const rawLine of chunk.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      this.appendLog(line);
    }
  }

  private appendLog(line: string): void {
    const redacted = redactKaneoLog(line);
    this.tail.push(redacted);
    if (this.tail.length > MAX_TAIL_LINES) this.tail.splice(0, this.tail.length - MAX_TAIL_LINES);
    try {
      const path = this.ensureLogPath();
      if (!path) return;
      appendFileSync(path, `${new Date().toISOString()} ${redacted}\n`, 'utf8');
    } catch {
      // Logging must never break service control.
    }
  }

  private ensureLogPath(): string | null {
    if (this.logPath) {
      this.rotateIfNeeded(this.logPath);
      return this.logPath;
    }
    try {
      const logDir = getSystemDir().logDir;
      mkdirSync(logDir, { recursive: true });
      this.logPath = join(logDir, LOG_FILE);
      return this.logPath;
    } catch {
      return null;
    }
  }

  private rotateIfNeeded(path: string): void {
    try {
      if (!existsSync(path)) return;
      if (statSync(path).size < MAX_LOG_BYTES) return;
      renameSync(path, `${path}.1`);
    } catch {
      // ignore rotation failures
    }
  }

  private baseUrl(): string {
    return getKaneoServiceConfig().baseUrl.replace(/\/$/, '');
  }

  /** Stable AUTH_SECRET for the managed Kaneo instance. */
  private authSecret(): string {
    const fromEnv = process.env.AUTH_SECRET?.trim();
    if (fromEnv) return fromEnv;
    const path = join(getSystemDir().workDir, 'kaneo-auth-secret');
    try {
      if (existsSync(path)) {
        const stored = readFileSync(path, 'utf8').trim();
        if (stored.length >= 32) return stored;
      }
      const secret = randomBytes(32).toString('hex');
      writeFileSync(path, `${secret}\n`, { encoding: 'utf8', mode: 0o600 });
      chmodSync(path, 0o600);
      return secret;
    } catch {
      // An ephemeral secret still boots Kaneo; only sessions are lost on restart.
      return randomBytes(32).toString('hex');
    }
  }

  private checkout(): string {
    return getKaneoServiceConfig().checkout;
  }
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const findFreePort = async (start: number, end: number): Promise<number> => {
  for (let port = start; port <= end; port += 1) {
    if (!(await canConnect('127.0.0.1', port))) return port;
  }
  throw new Error(`No free loopback port in ${start}-${end}`);
};

const canConnect = async (host: string, port: number): Promise<boolean> => {
  try {
    const socket = await Promise.race([
      import('node:net').then(
        ({ Socket }) =>
          new Promise<boolean>((resolve) => {
            const client = new Socket();
            const done = (value: boolean) => {
              client.destroy();
              resolve(value);
            };
            client.setTimeout(800, () => done(false));
            client.once('connect', () => done(true));
            client.once('error', () => done(false));
            client.connect(port, host);
          })
      ),
      delay(1_000).then(() => false),
    ]);
    return socket;
  } catch {
    return false;
  }
};

const waitForExit = (child: ChildProcess, timeoutMs: number): Promise<boolean> =>
  new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve(true);
      return;
    }
    const timer = setTimeout(() => {
      child.off('exit', onExit);
      resolve(false);
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    child.once('exit', onExit);
  });

// The login screen owns local-service startup, so packaged builds use the same
// managed provider as development. When no checkout/runtime assets are present
// `start()` fails with a readable `checkout_missing` status instead of silently
// reporting the service as external-only.
export const kaneoServiceManager: KaneoServiceProvider = new KaneoServiceManager();
