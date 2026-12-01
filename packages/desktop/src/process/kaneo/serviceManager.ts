/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { type ChildProcess, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { KaneoServiceStatus } from '@/common/types/kaneoService';
import { getSystemDir } from '@process/utils/initStorage';

const DEFAULT_API_URL = 'http://127.0.0.1:1337';
const DEFAULT_CHECKOUT = '/opt/workspace/kaneo';
const LOG_FILE = 'kaneo-service.log';
const MAX_LOG_BYTES = 5 * 1024 * 1024;
const MAX_TAIL_LINES = 120;
const START_TIMEOUT_MS = 90_000;
const HEALTH_INTERVAL_MS = 1_000;
const STOP_TIMEOUT_MS = 5_000;

const REDACTION_RULES: { pattern: RegExp; replacement: string }[] = [
  { pattern: /(postgres(?:ql)?:\/\/)[^@\s]+@/gi, replacement: '$1***@' },
  { pattern: /(DATABASE_URL|AUTH_SECRET|KANEO_ADMIN_PASSWORD|KANEO_ADMIN_USERNAME)=([^\s]+)/gi, replacement: '$1=***' },
  { pattern: /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, replacement: '$1***' },
  { pattern: /(x-api-key["':=\s]+)[A-Za-z0-9._~+/=-]+/gi, replacement: '$1***' },
];

export const redactKaneoLog = (line: string): string =>
  REDACTION_RULES.reduce((result, rule) => result.replace(rule.pattern, rule.replacement), line);

class KaneoServiceManager {
  private child: ChildProcess | null = null;
  private state: KaneoServiceStatus['state'] = 'stopped';
  private adopted = false;
  private lastError: string | null = null;
  private tail: string[] = [];
  private logPath: string | null = null;
  private startPromise: Promise<KaneoServiceStatus> | null = null;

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

    const override = process.env.KANEO_DEV_COMMAND?.trim();
    const parts = override ? override.split(/\s+/).filter(Boolean) : [];
    const command = parts[0] ?? (process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm');
    const args = parts.length > 1 ? parts.slice(1) : override ? [] : ['--filter', '@kaneo/api', 'dev'];
    this.appendLog(`[manager] starting: ${command} ${args.join(' ')} (cwd=${checkout})`);

    let child: ChildProcess;
    try {
      child = spawn(command, args, {
        cwd: checkout,
        env: {
          ...process.env,
          KANEO_API_URL: this.baseUrl(),
          PORT: new URL(this.baseUrl()).port || '1337',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        windowsHide: true,
        // Fixed argument list: shell mode is only needed so Windows can run
        // pnpm.cmd. No user input is interpolated into the command line.
        shell: process.platform === 'win32' && !override,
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
      } else if (this.state !== 'failed') {
        this.fail('process_exited', `Kaneo exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`);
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
    return (process.env.KANEO_API_URL || process.env.KANEO_BASE_URL || DEFAULT_API_URL).replace(/\/$/, '');
  }

  private checkout(): string {
    return process.env.KANEO_DEV_CHECKOUT || DEFAULT_CHECKOUT;
  }
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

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

export const kaneoServiceManager = new KaneoServiceManager();
