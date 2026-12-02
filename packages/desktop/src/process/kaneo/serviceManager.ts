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
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { KaneoDiagnosticCheck, KaneoServiceDiagnostics, KaneoServiceStatus } from '@/common/types/kaneoService';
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

export class KaneoServiceManager implements KaneoServiceProvider {
  private child: ChildProcess | null = null;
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
    if (this.state === 'stopped' || this.state === 'stopping') return this.getStatus();
    if (this.adopted) {
      this.state = 'stopped';
      this.adopted = false;
      this.lastError = null;
      return this.getStatus();
    }
    const child = this.child;
    if (!child) {
      this.state = 'stopped';
      return this.getStatus();
    }
    this.state = 'stopping';
    await this.terminate(child);
    this.child = null;
    this.state = 'stopped';
    return this.getStatus();
  }

  async restart(): Promise<KaneoServiceStatus> {
    await this.stop();
    return this.start();
  }

  async diagnostics(): Promise<KaneoServiceDiagnostics> {
    const checks: KaneoDiagnosticCheck[] = [];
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
    if (this.child) {
      await this.stop();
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
